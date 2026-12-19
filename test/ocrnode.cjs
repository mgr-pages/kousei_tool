// Node の試験で、画面と同じく文字の読み取り（Tesseract）を使えるようにする（作業者を PC.ocrMakeWorker で渡す）
//   画面では HTML に埋め込んだ部品で作る。ここでは node_modules の tesseract.js と日本語の学習データを使う
//   環境変数 OCR=0 で使わない（読み取りなしの結果と比べるとき）
'use strict';
const path = require('node:path');
module.exports = nm => {
  if (process.env.OCR === '0') return;
  // tesseract.js は読み込むときに document の有無で画面か Node かを決める。試験の描画環境は document を持つので、読み込む間だけ隠す
  const doc = global.document;
  delete global.document;
  let T;
  try { T = require(path.join(nm, 'tesseract.js')); } finally { global.document = doc; }
  PC.ocrMakeWorker = async vert => {
    if (vert) return null;
    const w = await T.createWorker('jpn', 1, { langPath: path.join(nm, '@tesseract.js-data/jpn/4.0.0_best_int'), cacheMethod: 'none', gzip: true });
    await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    return { recognize: (canvas, opts, out) => w.recognize(canvas.toBuffer('image/png'), opts, out), terminate: () => w.terminate() };
  };
};
