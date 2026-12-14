const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadPdfTools } = require('../node-pdf.cjs');

async function main() {
  await loadPdfTools();
  window.__pcDebug = true;
  const [directory, ...options] = process.argv.slice(2);
  const check = options.includes('--assert');
  const selection = options.filter(option => option !== '--assert');
  const cases = JSON.parse(fs.readFileSync(path.join(directory, 'cases.json')));
  for (const name of selection.length ? selection : Object.keys(cases)) {
    const input = side => {
      const file = name + '-' + side + '.pdf';
      return [{ name: file, buf: Uint8Array.from(fs.readFileSync(path.join(directory, file))).buffer }];
    };
    const marks = await PC.markSource(input('scan'));
    const newDoc = await PC.openPdfs(input('revised'));
    const time = PC.estimateTime({
      marks: [{ name: name + '-scan.pdf', pages: 1, time: await PC.timePdf(marks.docs[0], true) }],
      nw: [{ name: name + '-revised.pdf', pages: 1, time: await PC.timePdf(newDoc, false) }],
      old: [],
    });
    const start = performance.now();
    const result = await PC.analyze({ marks, newDoc });
    const seconds = (performance.now() - start) / 1000;
    const page = PC._last[0];
    const findings = result.findings.filter(f => ['A', 'B', 'C2', 'F', 'F2'].includes(f.cat));
    const edit = cases[name].edit;
    const hits = findings.filter(f => {
      const box = f.nbox || f.box;
      if (!box) return false;
      const [x, y] = PC.center(box).map(value => value / PC.S);
      if (edit === 'number' || edit === 'word') {
        return f.cat === 'C2' && Math.abs(y - 311) < 9 && Math.abs(x - (edit === 'number' ? 354 : 135)) < 18;
      }
      return edit && ['C2', 'A'].includes(f.cat) && Math.abs(y - 311) < 19;
    });
    const swaps = findings.filter(f => f.rowSwap);
    const counts = {};
    for (const f of findings) counts[f.cat] = (counts[f.cat] || 0) + 1;
    console.log(JSON.stringify({
      name, kind: page.kind, ot: page.ot?.length, nt: page.nt?.length, ch: page.ch?.length,
      removed: page.sp?.removed?.length, anchors: page.an?.length, spatial: page.spatial,
      swaps: swaps.length,
      multiRow: findings.filter(f => f.cat === 'C2' && (f.nbox || f.box)[3] - (f.nbox || f.box)[1] > 20 * PC.S).length,
      uncertain: findings.filter(f => f.scanUncertain).length,
      counts, hit: hits.length, falseC2: findings.filter(f => f.cat === 'C2' && !hits.includes(f)).length,
      missing: Number(Boolean(edit) && !hits.length), seconds, upper: time.upper,
    }));
    if (check) {
      assert.equal(page.kind, 'scan', name);
      if (['number', 'word', 'wrap'].includes(name)) assert.ok(hits.length > 0, name + ' の正解箇所');
      if (name === 'control') assert.ok(counts.C2 <= 12, '変更のない表の C2');
      assert.equal(swaps.length, name === 'swap' ? 1 : 0, name + ' の入れ替え');
      if (name === 'swap') assert.ok(swaps[0].parts.length >= 2, '行内の候補を保持');
    }
    for (const entry of result.pages.filter(Boolean)) {
      for (const key of ['left', 'right', 'base']) if (entry[key]?.url) URL.revokeObjectURL(entry[key].url);
    }
    PC._last = null;
    for (const doc of marks.docs) await doc.destroy();
    await newDoc.destroy();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
