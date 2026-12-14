const fs = require('node:fs');
const path = require('node:path');
const { loadPdfTools } = require('../node-pdf.cjs');

async function main() {
  await loadPdfTools();
  window.__pcDebug = true;
  const [directory, ...selection] = process.argv.slice(2);
  const cases = JSON.parse(fs.readFileSync(path.join(directory, 'cases.json')));
  for (const name of selection.length ? selection : Object.keys(cases)) {
    const input = side => {
      const file = name + '-' + side + '.pdf';
      return [{ name: file, buf: Uint8Array.from(fs.readFileSync(path.join(directory, file))).buffer }];
    };
    const marks = await PC.markSource(input('scan'));
    const newDoc = await PC.openPdfs(input('revised'));
    const start = performance.now();
    const result = await PC.analyze({ marks, newDoc });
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
    const counts = {};
    for (const f of findings) counts[f.cat] = (counts[f.cat] || 0) + 1;
    console.log(JSON.stringify({
      name, kind: page.kind, ot: page.ot?.length, nt: page.nt?.length, ch: page.ch?.length,
      counts, hit: hits.length, falseC2: findings.filter(f => f.cat === 'C2' && !hits.includes(f)).length,
      missing: Number(Boolean(edit) && !hits.length), seconds: (performance.now() - start) / 1000,
    }));
    for (const entry of result.pages.filter(Boolean)) {
      for (const key of ['left', 'right', 'base']) if (entry[key]?.url) URL.revokeObjectURL(entry[key].url);
    }
    PC._last = null;
    for (const doc of marks.docs) await doc.destroy();
    await newDoc.destroy();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
