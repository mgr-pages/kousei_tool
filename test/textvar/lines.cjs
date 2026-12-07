// 架空のPDF文字データで、短い行の読む順と送り幅のある語の切れ目を確認する。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
global.window = global;
global.document = { getElementById: () => ({ textContent: 'the\ncat\nwalks\n' }) };
const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
for (const name of ['util', 'content', 'layout', 'echeck']) {
  const file = path.join(root, 'src/js', name + '.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}

function short(order) {
  const text = 'URBAN ORBIT', items = [], chars = [];
  for (const i of order) {
    if (text[i] === ' ') continue;
    const x = 20 + 10 * i, box = [x, 30, x + 7, 42], it = items.length;
    items.push({ box, bl: 42, size: 12 });
    chars.push({ c: text[i], k: text[i], it, box });
  }
  return PC.readingOrder({ chars, items }).chars.map(c => c.c).join('');
}
const natural = short([...Array(11).keys()]);
const scrambled = short([3, 1, 8, 4, 6, 9, 0, 7, 2, 10]);

// 縦組みを横向きの1字ずつで描いたPDF。右の列を読み終えてから左の列へ進む。
const columnItems = [[34, 30], [34, 44], [20, 30], [20, 44]].map(([x, y]) => ({ box: [x, y, x + 7, y + 12], bl: y + 12, size: 12 }));
const columnChars = [...'春夏秋冬'].map((c, it) => ({ c, k: c, it, box: columnItems[it].box }));
const columns = PC.readingOrder({ chars: columnChars, items: columnItems }).chars.map(c => c.c).join('');

// 語 the の t と he は別々の文字列。字形の枠は離れているが、送り幅と基準線は続いている。
const items = [
  { box: [10, 10, 20, 22], bl: 22, size: 12 },
  { box: [20, 10, 33, 22], bl: 22, size: 12 },
  { box: [36, 10, 58, 22], bl: 22, size: 12 },
];
const chars = [
  { c: 't', k: 't', it: 0, box: [12, 10, 15, 22] },
  { c: 'h', k: 'h', it: 1, box: [20, 10, 26, 22] },
  { c: 'e', k: 'e', it: 1, box: [27, 12, 33, 22] },
  { c: 't', k: 't', it: 2, box: [36, 10, 43, 22], sp: true },
  { c: 'h', k: 'h', it: 2, box: [44, 10, 50, 22] },
  { c: 'e', k: 'e', it: 2, box: [51, 12, 58, 22] },
];
const B = { items, chars };
const words = PC.textLayout(B).toks.map(x => x.raw);
const repeated = PC.echeck([{ q: 0, B }], [new Set()]).filter(x => x.show === 'the the').length;
assert.deepEqual({ natural, scrambled, columns, words, repeated }, {
  natural: 'URBANORBIT',
  scrambled: 'URBANORBIT',
  columns: '春夏秋冬',
  words: ['the', 'the'],
  repeated: 1,
});
console.log('OK');
