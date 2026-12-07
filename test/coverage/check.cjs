// 架空のPDFと読み取り済みのOCR候補で、未確認になる範囲を調べる。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const repo = path.resolve(__dirname, '../..');
const src = process.env.SOURCE_ROOT || repo;
const modules = process.env.NODE_MODULES || path.join(repo, 'node_modules');
const { DOMMatrix, ImageData, Path2D } = require(path.join(modules, '@napi-rs/canvas'));
Object.assign(global, { DOMMatrix, ImageData, Path2D, window: global, document: { getElementById: () => ({}) }, Tesseract: {} });

function pdf(trim) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /TrimBox ' + trim + ' >>',
    '[10 10 190 90]',
  ];
  let buf = '%PDF-1.5\n';
  const off = objects.map((body, i) => { const start = buf.length; buf += (i + 1) + ' 0 obj\n' + body + '\nendobj\n'; return start; });
  const xref = buf.length;
  buf += 'xref\n0 5\n0000000000 65535 f \n' + off.map(x => String(x).padStart(10, '0') + ' 00000 n \n').join('');
  return Uint8Array.from(Buffer.from(buf + 'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n')).buffer;
}

async function main() {
  global.pdfjsLib = await import(pathToFileURL(path.join(modules, 'pdfjs-dist/legacy/build/pdf.mjs')));
  for (const name of ['util', 'pdfio', 'content', 'layout', 'ocr']) {
    const file = path.join(src, 'src/js', name + '.js');
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
  }
  const start = performance.now();
  const outcomes = [];
  for (const trim of ['[10 10 190 90]', '4 0 R']) {
    const doc = await PC.openPdf(pdf(trim));
    try { outcomes.push((await PC.pageText(doc, 0)).trim); }
    finally { await doc.destroy(); }
  }
  console.log('架空PDF 2ページの準備・枠の取得', Math.round(performance.now() - start) + 'ms', outcomes);
  const candidates = Array.from({ length: 31 }, (_, i) => ({ box: [0, i * 12, 20, i * 12 + 8], ink: 31 - i }));
  const last = candidates.at(-1);
  const read = { s: 'NOVA', box: last.box, chars: [...'NOVA'].map(c => ({ c, box: last.box })) };
  const page = () => ({ chars: [], items: [], ocrCand: candidates, ocrRead: new Map(candidates.slice(0, 30).map(r => [r, []])), ocrAdded: new Set() });
  const capped = page();
  const full = page();
  // 31番目を既に読み取っている対照例。新しい認識は発生させない。
  full.ocrRead.set(last, [read]);
  await PC.ocrAugment(null, 0, capped, null, [{ text: 'NOVA' }]);
  assert.equal(await PC.ocrAugment(null, 0, full, null, [{ box: last.box, text: 'NOVA' }]), 4);
  assert.deepEqual(outcomes, [[10, 10, 190, 90], [10, 10, 190, 90]]);
  assert.deepEqual(capped.ocrIssues?.filter(x => x.reason.includes('上限')).map(x => x.box), [last.box]);
  assert.equal(full.ocrIssues?.some(x => x.box === last.box), false);
  console.log('直接配列・間接参照・OCR候補の上限 OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
