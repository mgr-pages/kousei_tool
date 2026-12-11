// 画像を個別に描く命令と、PDF.js がまとめた命令から同じ位置を取り出す。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
global.window = global;
global.pdfjsLib = { OPS: Object.fromEntries([
  'save', 'restore', 'transform', 'paintFormXObjectBegin', 'paintFormXObjectEnd',
  'paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject',
  'paintImageXObjectRepeat', 'paintInlineImageXObjectGroup', 'paintImageMaskXObjectRepeat',
  'paintImageMaskXObjectGroup', 'paintSolidColorImageMask',
].map((name, i) => [name, i + 1])) };
for (const name of ['util', 'content']) {
  const file = path.join(root, 'src/js', name + '.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}

const { OPS } = pdfjsLib;
async function boxes(commands, stats) {
  const ops = [['paintFormXObjectBegin', [[1, 0, 0, 1, -3, 8]]], ...commands, ['paintFormXObjectEnd', []]];
  const page = {
    getViewport: () => ({ width: 400, height: 400, convertToViewportPoint: (x, y) => [x, 400 - y] }),
    getOperatorList: async () => ({ fnArray: ops.map(([name]) => OPS[name]), argsArray: ops.map(([, args]) => args) }),
    cleanup() {},
  };
  const doc = { getPage: async () => page };
  if (stats) await PC.imageBoxes(doc, 0);   // 診断を有効にする前に枠を取得した場合も数える。
  return PC.imageBoxes(doc, 0, stats);
}
const individual = (name, transforms) => transforms.flatMap(t => [
  ['save', []], ['transform', t], [name, ['tile']], ['restore', []],
]);

async function main() {
  for (const count of [180, 370]) {
    const positions = new Float32Array(count * 2);
    const transforms = Array.from({ length: count }, (_, i) => {
      const x = (i % 20) * 15, y = Math.floor(i / 20) * 12;
      positions.set([x, y], 2 * i);
      return [15, 0, 0, 12, x, y];
    });
    const expected = await boxes(individual('paintImageXObject', transforms));
    assert.equal(expected.length, count);
    const grouped = transforms.map(transform => ({ transform }));
    const results = {
      xobjectRepeat: await boxes([['paintImageXObjectRepeat', ['tile', 15, 12, positions]]]),
      inlineGroup: await boxes([['paintInlineImageXObjectGroup', [{}, grouped]]]),
      maskGroup: await boxes([['paintImageMaskXObjectGroup', [grouped]]]),
      solidMask: await boxes(individual('paintSolidColorImageMask', transforms)),
    };
    for (const [kind, actual] of Object.entries(results)) {
      assert.equal(actual.length, count, kind);
      assert.deepEqual(actual, expected, kind);
    }
    const stats = {};
    assert.deepEqual(await boxes([
      ...individual('paintImageXObject', transforms.slice(0, 1)),
      ['paintImageXObjectRepeat', ['tile', 15, 12, positions]],
    ], stats), [expected[0], ...expected]);
    assert.deepEqual(stats, { operators: 2, batched: 1, small: 0, outside: 0, degenerate: 0, boxes: count + 1 });
    const skewed = transforms.map(([a, , , d, x, y]) => [a, 2, 2, d, x, y]);
    assert.deepEqual(await boxes([['paintImageMaskXObjectRepeat', [{}, 15, 2, 2, 12, positions]]]),
      await boxes(individual('paintImageMaskXObject', skewed)));
  }
  const stats = {};
  const retained = await boxes(individual('paintImageXObject', [
    ...Array.from({ length: 214 }, () => [15, 0, 0, 12, 15, 30]),
    ...Array.from({ length: 152 }, () => [4, 0, 0, 12, 15, 30]),
    [15, 0, 0, 12, 500, 30],
    [15, 0, 0, 0, 15, 30],
  ]), stats);
  assert.equal(retained.length, 214);
  assert.deepEqual(stats, { operators: 368, batched: 0, small: 152, outside: 1, degenerate: 1, boxes: 214 });
  console.log('OK');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
