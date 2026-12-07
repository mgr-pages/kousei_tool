// 同じ架空の小さい丸囲みを、字の大きさと画像の解像度を変えて調べる。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const repo = path.resolve(__dirname, '../..');
const root = process.env.SOURCE_ROOT || repo;
const modules = process.env.NODE_MODULES || path.join(repo, 'node_modules');
global.window = global;
global.document = {};

async function main() {
  const cvModule = require(path.join(modules, '@techstark/opencv-js'));
  await new Promise(resolve => cvModule.then(m => { global.cv = m; resolve(); }));
  for (const n of ['util', 'marks']) {
    const file = path.join(root, 'src/js', n + '.js');
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
  }
  const rings = (size, resolution, draw) => {
    const scale = size * resolution, W = 100 * scale, H = 70 * scale, mask = new Uint8Array(W * H);
    if (draw) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.hypot(x / scale - 50, y / scale - 34);
      if (d >= 7 && d <= 8.5) mask[y * W + x] = 255;
    }
    const box = [47, 30, 53, 38].map(n => n * scale);
    return PC.anchors(mask, W, H, [{ box, toks: [0] }], [{ box }], [], PC.S * resolution).an.filter(x => x.how === '囲み').length;
  };
  // 同じ細いくさびを、通常の行と見出しに相当する高い行の下で読む。
  const wedge = (lineHeight, resolution) => {
    const W = 160 * resolution, H = 100 * resolution, mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dy = y / resolution - 60, dx = Math.abs(x / resolution - 48);
      if (dy >= 0 && dy < 20 && Math.abs(dx - dy * 0.46) <= 1.5) mask[y * W + x] = 255;
    }
    const points = box => box.map(n => n * resolution);
    const line = { box: points([15, 60 - lineHeight, 140, 60]), toks: [0] };
    const toks = [{ box: points([50, 60 - lineHeight, 60, 60]) }];
    return PC.anchors(mask, W, H, [line], toks, [], PC.S * resolution).an.filter(x => x.kind === 'insert').length;
  };
  assert.deepEqual({
    smallRing: rings(1, 1, true),
    largeRing: rings(2, 1, true),
    highResolutionRing: rings(1, 2, true),
    noRing: rings(1, 1, false),
    normalLineWedge: wedge(28, 1),
    tallLineWedge: wedge(34, 1),
    highResolutionWedge: wedge(34, 2),
  }, {
    smallRing: 1,
    largeRing: 1,
    highResolutionRing: 1,
    noRing: 0,
    normalLineWedge: 1,
    tallLineWedge: 1,
    highResolutionWedge: 1,
  });
  console.log('OK');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
