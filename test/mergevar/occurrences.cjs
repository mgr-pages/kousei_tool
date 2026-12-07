// 架空の差し込み・商品・英文を、PDFの文字読み取り直後の形で照合する。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
global.window = global;
global.document = { getElementById: () => ({ textContent: 'send\nthe\nenvelope\nnow' }) };
for (const name of ['util', 'myers', 'content', 'layout', 'merge', 'records', 'echeck']) {
  const file = path.join(root, 'src/js', name + '.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}

function page(q, lines) {
  const chars = [], items = [];
  for (const [text, x, y] of lines) {
    const it = items.length;
    items.push({ s: text, box: [x, y, x + 6 * text.length, y + 12], bl: y + 10, size: 12 });
    let sp = false;
    [...text].forEach((c, i) => {
      if (c === ' ') { sp = true; return; }
      chars.push({ c, k: PC.fold(c), sp, it, box: [x + i * 6, y, x + (i + 1) * 6, y + 12] });
      sp = false;
    });
  }
  return { q, B: { w: 360, h: 240, items, chars } };
}

function sheet(cols, cells) {
  return { name: '架空の表', cols, rows: cells.map((cells, i) => ({ cells, rn: i + 1 })) };
}

const rs = [
  ['Cora Finn', 'QT231', 'Harbor Amber', 'Seaglass', '1'],
  ['Dara Moss', 'QT338', 'Harbor Cedar', 'Dovetail', '2'],
  ['Gina Wren', 'QT445', 'Harbor Dusk', 'Sunbeam', '3'],
];
const form = sheet(['A', 'B', 'C', 'D', 'E'], [['Name', 'Ticket', 'Station', 'Desk', 'Class'], ...rs]);
const cards = bad => rs.map((r, q) => page(q, [...r.slice(0, 3), 'Desk ' + (bad ? 'SAMPLE' : r[3]), r[4]].map((t, j) => [t, 20, 24 + 25 * j])));
const wrong = PC.matchMerge([form], cards(true)), right = PC.matchMerge([form], cards(false));
const placeholder = wrong?.placeholders?.find(c => c.label === 'Desk');
const skipped = wrong?.cols?.find(c => c.label === 'Class');

const price = sheet(['A', 'B'], [['Code', 'Price'], ['AZ001', '15'], ['BZ002', '25'], ['CZ003', '35']]);
const product = (bad) => PC.matchRecords(price, [page(0, [
  ['AZ001', 25, 22], ['15', 110, 22], ['BZ002', 25, 44], ['25', 110, 44],
  ['CZ003', 25, 66], ['35', 110, 66], ['AZ001', 25, 88], ['AZ001', 25, 110], [bad ? '99' : '15', 110, 110],
])]);
const diffs = product(true)?.records?.[0]?.diffs.map(x => x.got?.t);
const normal = product(false)?.records?.[0]?.diffs.length;
const spell = n => {
  const rows = Array.from({ length: n }, (_, q) => page(q, [['Send the envlope now', 25, 40]]));
  return PC.echeck(rows, rows.map(() => new Set())).filter(x => x.kind === 'spell' && x.want === 'envelope').length;
};
assert.deepEqual({
  placeholderHits: placeholder?.hits.length,
  correctPlaceholders: right?.placeholders?.length,
  skippedClassReason: skipped?.reason,
  incorrectPrices: diffs,
  correctPriceDifferences: normal,
  singleMisspelling: spell(1),
  repeatedMisspellings: spell(3),
}, {
  placeholderHits: 3,
  correctPlaceholders: 0,
  skippedClassReason: '候補外',
  incorrectPrices: ['99'],
  correctPriceDifferences: 0,
  singleMisspelling: 1,
  repeatedMisspellings: 3,
});
console.log('OK');
