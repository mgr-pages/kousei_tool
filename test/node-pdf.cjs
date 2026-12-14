// Execute the PDF, OpenCV and comparison paths in Node.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const repo = path.resolve(__dirname, '..');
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

async function loadPdfTools() {
  const cvModule = require(path.join(nm, '@techstark/opencv-js'));
  await new Promise(resolve => cvModule.then(m => { global.cv = m; resolve(); }));
  global.pdfjsLib = await import(pathToFileURL(path.join(nm, 'pdfjs-dist/legacy/build/pdf.mjs')));
  for (const n of 'util myers docsrc pdfio vision marks scan content layout ocr jcheck jgram echeck records merge pairing timeest analyze'.split(' ')) {
    const f = path.join(root, 'src/js', n + '.js');
    vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f });
  }
}

module.exports = { loadPdfTools };
