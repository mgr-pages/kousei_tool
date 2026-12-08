// 保存結果を開く処理で、同じ所にまとめた指摘が全件復元されるかを調べる。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'src/js/ui.js'), 'utf8');
const start = source.indexOf('  const num =');
const end = source.indexOf('  async function openResult', start);
assert.ok(start >= 0 && end > start, '保存結果を読み戻す処理が見つかりません');
const cleanRes = vm.runInThisContext(`(() => {
  const MODES = { marks: {} };
  ${source.slice(start, end)}
  return cleanRes;
})()`);

const parts = Array.from({ length: 321 }, (_, i) => ({
  cat: 'C2', show: `Synthetic edit ${i + 1}`, box: [i, 0, i + 1, 1], parts: [{ show: 'Nested item' }],
}));
for (const count of [1, parts.length]) {
  const input = JSON.parse(JSON.stringify({
    pages: [{}], mode: 'marks', findings: [{ cat: 'C2', parts: parts.slice(0, count) }],
  }));
  const result = cleanRes(input, []).findings[0].parts;
  assert.equal(result.length, count);
  assert.deepEqual(result.map(p => [p.show, p.box]), parts.slice(0, count).map(p => [p.show, p.box]));
  assert.ok(result.every(p => p.parts === undefined));
}
console.log('OK');
