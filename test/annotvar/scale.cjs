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
  const t0 = performance.now();
  const actual = [rings(1, 1, true), rings(2, 1, true), rings(1, 2, true), rings(1, 1, false)];
  console.log(actual, Math.round(performance.now() - t0) + 'ms');
  assert.deepEqual(actual, [1, 1, 1, 0]);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
