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

function pdf(trim, pad = 0) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100]' + (pad ? ' /SyntheticLabel (' + 'x'.repeat(pad) + ')' : '') + (trim ? ' /TrimBox ' + trim : '') + ' >>',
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
  const outcomes = {};
  for (const [name, trim] of Object.entries({
    direct: '[10 10 190 90]', indirect: '4 0 R', longDictionary: '4 0 R', unspecified: '', invalid: '9 0 R',
  })) {
    const doc = await PC.openPdf(pdf(trim, name === 'longDictionary' ? 5000 : 0));
    try {
      const page = await PC.pageText(doc, 0);
      outcomes[name] = { trim: page.trim, unreadable: page.trimUnreadable };
    } finally {
      await doc.destroy();
    }
  }
  const candidates = Array.from({ length: 31 }, (_, i) => ({ box: [0, i * 12, 20, i * 12 + 8], ink: 31 - i }));
  const last = candidates.at(-1);
  const read = { s: 'NOVA', box: last.box, chars: [...'NOVA'].map(c => ({ c, box: last.box })) };
  const page = () => ({ chars: [], items: [], ocrCand: candidates, ocrRead: new Map(candidates.slice(0, 30).map(r => [r, []])), ocrAdded: new Set() });
  const capped = page();
  const full = page();
  // 31番目を既に読み取っている対照例。新しい認識は発生させない。
  full.ocrRead.set(last, [read]);
  const cappedAdded = await PC.ocrAugment(null, 0, capped, null, [{ text: 'NOVA' }]);
  const fullAdded = await PC.ocrAugment(null, 0, full, null, [{ box: last.box, text: 'NOVA' }]);
  assert.deepEqual({
    ...outcomes,
    cappedAdded,
    fullAdded,
    skippedBoxes: capped.ocrIssues?.filter(x => x.reason.includes('上限')).map(x => x.box),
    positionedCandidateIssue: full.ocrIssues?.some(x => x.box === last.box) ?? false,
  }, {
    direct: { trim: [10, 10, 190, 90], unreadable: false },
    indirect: { trim: [10, 10, 190, 90], unreadable: false },
    longDictionary: { trim: [10, 10, 190, 90], unreadable: false },
    unspecified: { trim: null, unreadable: false },
    invalid: { trim: null, unreadable: true },
    cappedAdded: 0,
    fullAdded: 4,
    skippedBoxes: [last.box],
    positionedCandidateIssue: false,
  });
  console.log('OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
