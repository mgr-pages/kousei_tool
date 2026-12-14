// Execute the PDF, OpenCV and comparison paths in Node.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadPdfTools } = require('../node-pdf.cjs');
const repo = path.resolve(__dirname, '../..');

async function main() {
  await loadPdfTools();
  if (process.argv.length === 2) {
    const data = path.join(repo, 'testdata');
    const input = name => [{ name, buf: Uint8Array.from(fs.readFileSync(path.join(data, name))).buffer }];
    const revised = await PC.openPdfs(input('new.pdf'));
    try {
      for (const name of ['s2', 's4', 's5', 's6']) {
        const marks = await PC.markSource(input(name + '/T1_scan.pdf'));
        try {
          const pairs = await PC.pairPages(marks, revised);
          assert.deepEqual(pairs.map(({ q, same, margin }) => [q, same, margin]),
            Array.from({ length: marks.numPages }, (_, p) => [p, true, false]), name);
        } finally {
          for (const doc of marks.docs) await doc.destroy();
        }
      }
      console.log('同寸の紙スキャンのページ対応 s2・s4・s5・s6 OK');
    } finally {
      await revised.destroy();
    }
  }
  const dir = path.join(repo, 'testdata/wide-scan');
  const files = name => [{ name: name + '.pdf', buf: Uint8Array.from(fs.readFileSync(path.join(dir, name + '.pdf'))).buffer }];
  const names = ['a3', 'b4', 'a4-90', 'a3-rotated', 'a3-enlarged', 'partial', 'unmatched', 'a3-trim', 'a3-with-old'];
  for (const name of process.argv.length > 2 ? process.argv.slice(2) : names) {
    const withOld = name === 'a3-with-old', withTrim = name === 'a3-trim';
    const newDoc = await PC.openPdfs(files(withTrim ? 'revised-trim' : 'revised'));
    const newTime = await PC.timePdf(newDoc, false);
    const oldDoc = withOld ? await PC.openPdfs(files('initial')) : null;
    const marks = await PC.markSource(files(withOld || withTrim ? 'a3' : name));
    const markTime = await PC.timePdf(marks.page(0).doc, true);
    const estimate = PC.estimateTime({
      nw: [{ name: 'revised.pdf', pages: 1, time: newTime }],
      marks: [{ name: name + '.pdf', pages: 1, time: markTime }],
      old: oldDoc ? [{ name: 'initial.pdf', pages: 1, time: await PC.timePdf(oldDoc, false) }] : [],
    });
    window.__pcDebug = true;
    PC._pairDbg = [];
    const start = performance.now();
    const res = await PC.analyze({ marks, newDoc, oldDoc });
    const seconds = ((performance.now() - start) / 1000).toFixed(1);
    const page = res.pages[0], findings = res.findings.filter(f => !['J', 'W'].includes(f.cat));
    const counts = Object.fromEntries([...new Set(findings.map(f => f.cat))].sort().map(cat => [cat, findings.filter(f => f.cat === cat).length]));
    console.log(name, JSON.stringify({ seconds, estimate, kind: page.kind, matched: PC._last[0].matched, pairing: PC._pairDbg[0], counts }));
    const at = (f, y) => f.nbox && Math.abs(PC.center(f.nbox)[1] / PC.S - y) < 9;
    const count = (cat, y) => findings.filter(f => f.cat === cat && at(f, y)).length;
    try {
      assert.equal(markTime.mk, 'scan', name);
      if (name === 'partial' || name === 'unmatched') {
        assert.equal(page.kind, 'none', name);
        assert.ok(res.warn.some(w => w.includes('原稿の1ページ目') && w.includes('照合していません')), name);
        if (name === 'partial') assert.ok(PC._pairDbg.some(p => p.vis >= 40 && !p.same), name);
        assert.deepEqual(counts, {}, name);
      } else {
        assert.equal(page.kind, withOld ? 'scan3' : 'scan', name);
        assert.ok(PC._pairDbg[0]?.margin && PC._last[0].matched >= 40, name);
        assert.ok(page.left.w > page.right.w && page.left.h > page.right.h, name);
        assert.equal(!!page.crop, withTrim, name);
        assert.ok(findings.some(f => f.cat === 'F' && f.margin && !f.nbox), name);
        assert.ok(count('A', 185) && count('A', 425), name);
        assert.ok(count('C2', 760) && count('C2', 788), name);
        assert.ok(!res.warn.some(w => w.includes('位置がうまく合いません') || w.includes('照合していません')), name);
        assert.ok(!findings.some(f => f.nbox && PC.center(f.nbox)[1] / PC.S < 20), name);
        if (!withOld) {
          assert.equal(counts.A, 2, name);
          assert.equal(counts.F, 1, name);
          assert.equal(counts.F2, 1, name);
          const leader = findings.find(f => f.cat === 'A' && at(f, 185));
          assert.ok(leader.noteBox && leader.noteBox[0] < -page.flip.M[2], name);
          assert.equal(findings.find(f => f.cat === 'A' && at(f, 425)).noteBox, undefined, name);
          assert.ok(findings.filter(f => f.cat === 'C2').every(f => f.nbox), name);
          if (name === 'a3') assert.deepEqual(counts, { A: 2, C2: 2, F: 1, F2: 1 });
        }
      }
    } catch (error) {
      console.error(findings.map(f => [f.cat, f.show, f.nbox, f.noteBox]), res.warn);
      throw error;
    } finally {
      PC._last = null;
      for (const page of [...res.pages, ...res.oldPages].filter(Boolean)) {
        for (const key of ['left', 'right', 'base', 'url']) {
          const url = key === 'url' ? page.url : page[key]?.url;
          if (url) URL.revokeObjectURL(url);
        }
      }
      for (const doc of marks.docs) await doc.destroy();
      if (oldDoc) await oldDoc.destroy();
      await newDoc.destroy();
    }
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
