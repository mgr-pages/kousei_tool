// PDF.js と OpenCV を Node で動かし、件数に加えて正解の位置を確かめる。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadPdfTools } = require('../node-pdf.cjs');

const dir = path.resolve(__dirname, '../../testdata/table-scan');
function files(name) {
  const file = name + '.pdf';
  return [{ name: file, buf: Uint8Array.from(fs.readFileSync(path.join(dir, file))).buffer }];
}

async function main() {
  await loadPdfTools();
  const names = process.argv.length > 2 ? process.argv.slice(2) : ['a4', 'a3', 'imposed'];
  for (const name of names) {
    const imposed = name === 'imposed';
    const newDoc = await PC.openPdfs(files(imposed ? 'imposed-revised' : 'revised'));
    const marks = await PC.markSource(files(name));
    window.__pcDebug = true;
    PC._pairDbg = [];
    const result = await PC.analyze({ marks, newDoc });
    const scan = PC._last[0];
    const findings = result.findings.filter(f => f.page === 1 && !['J', 'W'].includes(f.cat));
    const counts = {};
    for (const f of findings) counts[f.cat] = (counts[f.cat] || 0) + 1;
    console.log(name, JSON.stringify({ kind: scan.kind, ot: scan.ot.length, nt: scan.nt.length, ch: scan.ch.length, counts }));
    if (process.env.DEBUG) {
      console.log(JSON.stringify({
        findings: findings.map(f => [f.cat, f.show, f.box, f.nbox, f.noteBox]),
        changes: scan.ch.map(c => {
          const why = [];
          if (c.tag !== 'layout') scan.sp.verify(c, why);
          return [c.oi, c.nj, c.show, c.obox, c.nbox, why];
        }),
        warn: result.warn,
      }));
    }
    try {
      if (imposed) {
        assert.equal(scan.kind, 'none', name);
        assert.ok(result.warn.some(w => w.includes('面付け') && w.includes('照合していません')), name);
        assert.deepEqual(findings, [], name);
        continue;
      }
      assert.equal(scan.kind, 'scan', name);
      assert.equal(PC._pairDbg[0].margin, name === 'a3', name);
      assert.ok(scan.spatial, name);
      const at = (box, row, x0 = 0, x1 = 595) => {
        if (!box) return false;
        const [x, y] = PC.center(box).map(v => v / PC.S);
        return x >= x0 && x < x1 && Math.abs(y - (161 + row * 18)) < 8;
      };
      assert.ok(findings.some(f => f.cat === 'B' && at(f.nbox, 5)), '行トルの赤字');
      assert.ok(findings.some(f => f.cat === 'A' && at(f.nbox, 25, 250, 270) && f.show.includes('8')), '入数の訂正');
      assert.ok(findings.some(f => f.cat === 'C2' && at(f.nbox, 12, 350, 390)), '指示のない定価の変更');
      assert.ok(findings.some(f => f.cat === 'C2' && at(f.nbox, 12, 420, 460)), '指示のない税込価格の変更');
      assert.ok(findings.some(f => f.cat === 'A' && at(f.nbox, 21, 350, 390) && f.show.includes('4273') && f.noteBox), '追加行の価格と赤字');
      const extra = findings.filter(f => f.cat === 'C2' && !at(f.nbox, 12) && !at(f.nbox, 21));
      assert.ok(extra.length <= 5, `余分な C2 ${extra.length} 件`);
      assert.ok(findings.filter(f => f.nbox).every(f => f.nbox[3] - f.nbox[1] < 36 * PC.S), '複数行の誤結合');
    } catch (error) {
      console.error(findings.map(f => [f.cat, f.show, f.box, f.nbox, f.noteBox]));
      throw error;
    } finally {
      PC._last = null;
      for (const page of [...result.pages, ...result.oldPages].filter(Boolean)) {
        for (const key of ['left', 'right', 'base', 'url']) {
          const url = key === 'url' ? page.url : page[key]?.url;
          if (url) URL.revokeObjectURL(url);
        }
      }
      for (const doc of marks.docs) await doc.destroy();
      await newDoc.destroy();
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
