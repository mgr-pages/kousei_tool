// boundaries.py で boundaries-data に生成した架空PDFを実際の照合に通す。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const repo = path.resolve(__dirname, '../..');
const root = process.env.SOURCE_ROOT || repo;
const nm = process.env.NODE_MODULES || path.join(repo, 'node_modules');
const { createCanvas, DOMMatrix, ImageData, Path2D } = require(path.join(nm, '@napi-rs/canvas'));
Object.assign(global, { DOMMatrix, ImageData, Path2D, window: global, document: { createElement: () => createCanvas(1, 1), getElementById: () => null }, requestAnimationFrame: setImmediate });
global.createImageBitmap = async (src, opts = {}) => {
  const original = createCanvas(src.width, src.height);
  original.getContext('2d').putImageData(src, 0, 0);
  const resized = createCanvas(opts.resizeWidth || src.width, opts.resizeHeight || src.height);
  resized.getContext('2d').drawImage(original, 0, 0, resized.width, resized.height);
  resized.close = () => {};
  return resized;
};
createCanvas(1, 1).constructor.prototype.toBlob = function (cb) { cb(new Blob([this.toBuffer('image/jpeg')])); };
global.PC = { ASSETS: {} };
for (const [k, dir] of [['cmaps', 'cmaps'], ['fonts', 'standard_fonts']]) {
  const d = path.join(nm, 'pdfjs-dist', dir);
  PC.ASSETS[k] = Object.fromEntries(fs.readdirSync(d).filter(n => !n.startsWith('LICENSE')).map(n => [n, fs.readFileSync(path.join(d, n)).toString('base64')]));
}

async function main() {
  const dir = path.join(__dirname, 'boundaries-data');
  const cvModule = require(path.join(nm, '@techstark/opencv-js'));
  await new Promise(resolve => cvModule.then(m => { global.cv = m; resolve(); }));
  global.pdfjsLib = await import(pathToFileURL(path.join(nm, 'pdfjs-dist/legacy/build/pdf.mjs')));
  for (const n of 'util myers docsrc pdfio vision marks scan content layout ocr jcheck jgram echeck records merge pairing analyze'.split(' ')) {
    const f = path.join(root, 'src/js', n + '.js');
    vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f });
  }
  const files = name => name ? [{ name: name + '.pdf', buf: Uint8Array.from(fs.readFileSync(path.join(dir, name + '.pdf'))).buffer }] : [];
  const run = async (src, nw, old) => {
    const marks = await PC.markSource(files(src)), newDoc = await PC.openPdfs(files(nw)), oldDoc = old && await PC.openPdfs(files(old));
    try { return (await PC.analyze({ marks, newDoc, oldDoc })).findings; }
    finally { await newDoc.destroy(); if (oldDoc) await oldDoc.destroy(); }
  };
  const appearance = {};
  for (const name of ['same', 'color', 'size']) {
    appearance[name] = (await run(null, 'square-' + name, 'square-original'))
      .filter(f => f.fromOld === 'annot').map(f => f.how);
  }
  const trim = (await run(null, 'trim-new', 'trim-old')).filter(x => x.cat === 'C2' && x.nbox);
  const outside = (await run(null, 'outside-new', 'outside-old')).filter(x => x.cat === 'C2' && x.nbox);
  const overlapping = await run('sticky-overlap', 'sticky-plain');
  const separate = await run('sticky-apart', 'sticky-plain');
  const imageNotes = {};
  for (const name of ['same', 'wider']) {
    imageNotes[name] = (await run('picture-original', 'picture-' + name)).map(f => [f.cat, f.note]);
  }
  const sticky = f => f.note?.includes('Independent instruction');
  assert.deepEqual({
    trim: trim.map(x => !!x.outTrim),
    outside: outside.map(x => !!x.outTrim),
    overlapping: overlapping.filter(sticky).length,
    apart: separate.filter(sticky).length,
    appearance,
    imageNotes,
  }, {
    trim: [false],
    outside: [true],
    overlapping: 1,
    apart: 1,
    imageNotes: { same: [['B', 'Check the event guide']], wider: [['B', 'Check the event guide']] },
    appearance: {
      same: [],
      color: ['注釈（四角）の変更（色）'],
      size: ['注釈（四角）の変更（形・位置）'],
    },
  });
  PC.DEBUG_COLORONLY = true;
  const resampled = await run('color-raster-old', 'color-raster-resampled');
  assert.deepEqual(resampled.map(({ cat, note }) => [cat, note]), [['B', 'Independent instruction']]);
  const raster = (await run('color-raster-old', 'color-raster-recolored')).filter(f => f.color);
  assert.equal(raster.length, 1);
  assert.equal(raster[0].cat, 'C3');
  assert.equal(raster[0].debugColorOnly.pdfFill.oldChars, 0);
  assert.equal(raster[0].debugColorOnly.pdfFill.newChars, 0);
  assert.equal(raster[0].debugColorOnly.raster.changed, true);
  const recolored = (await run('color-text-old', 'color-text-recolored')).filter(f => f.color);
  assert.equal(recolored.length, 1);
  assert.equal(recolored[0].cat, 'C3');
  assert.equal(recolored[0].debugColorOnly.paint.result, 1);
  assert.equal(recolored[0].debugColorOnly.raster, null);
  console.log('OK');
}

main().catch(e => { console.error(e); process.exitCode = 1; });
