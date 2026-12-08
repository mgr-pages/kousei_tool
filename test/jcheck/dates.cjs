// 架空の紙面上の日付。年は同じ日付と明示的な範囲だけから取る。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

global.window = global;
const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
for (const name of ['util', 'content', 'layout', 'jcheck']) {
  const file = path.join(root, 'src/js', name + '.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}

const lines = [
  '開催日1月1日（土）',
  '履歴2024年、2024年、2024年',
  '2028年1月1日（月）',
  '2028年1月1日（土）〜2日（月）',
  '2028年1月1日（土）案内1月2日（月）',
  '2月29日（木）',
  '2100年2月29日（木）',
  '令和5年2月29日',
  '令和6年2月29日',
  '2月0日（木）',
  '13月1日（木）',
];
const pages = lines.map((line, q) => {
  const chars = [...line].map((c, x) => ({ c, k: c, it: 0, box: [20 + x * 10, 20, 30 + x * 10, 30] }));
  const items = [{ s: line, box: [20, 20, 20 + line.length * 10, 30], size: 10, bl: 30 }];
  return { q, B: { chars, items, w: 400, h: 200 } };
});
const findings = PC.jcheck(pages).filter(f => f.kind === 'date').map(({ q, show, want }) => ({ q, show: show.trim(), want }));
assert.deepEqual(findings, [
  { q: 2, show: '月', want: '土' },
  { q: 3, show: '月', want: '日' },
  { q: 6, show: '2100年2月29日（木）', want: '' },
  { q: 7, show: '令和5年2月29日', want: '' },
  { q: 9, show: '2月0日（木）', want: '' },
  { q: 10, show: '13月1日（木）', want: '' },
]);
console.log('OK');
