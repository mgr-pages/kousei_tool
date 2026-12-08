// まとめた指摘の各位置を、左右の表示用の枠に残す。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'src/js/ui.js'), 'utf8');
const start = source.indexOf('  const marks = (f, side)');
const end = source.indexOf('  function cropBox', start);
assert.ok(start >= 0 && end > start);
const marks = vm.runInThisContext(`(() => {
  const MAXG = 4;
  ${source.slice(start, end)}
  return marks;
})()`);

const boxes = Array.from({ length: 61 }, (_, i) => [i * 4, 10, i * 4 + 2, 12]);
for (const count of [1, 5, 61]) {
  const frames = boxes.slice(0, count);
  const text = { pboxes: frames, pnboxes: frames };
  for (const side of ['L', 'R']) assert.deepEqual(marks(text, side), frames, side);
  assert.deepEqual(marks({ ...text, fromOld: 'look' }, 'R'), frames);
}
assert.deepEqual(marks({ onNew: true, pboxes: boxes }, 'L'), []);
assert.deepEqual(marks({ same: true, pnboxes: boxes, nbox: boxes[0] }, 'R'), [boxes[0]]);
console.log('OK');
