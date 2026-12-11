// PDFから得た文字データと同じ形式で、年の明記された日付と年のない日付を比べる。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

global.window = global;
const RealDate = Date;
global.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : ['2026-06-01T12:00:00Z'])); }
};
global.document = { getElementById: () => ({ textContent: 'meeting' }) };
const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
for (const name of ['util', 'content', 'layout', 'echeck']) {
  const file = path.join(root, 'src/js', name + '.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}

const lines = [
  'Meeting: Saturday, January 1',
  'Archive 2024 2024 2024',
  'Meeting: Monday, January 1, 2028',
  'Meeting: Saturday, January 1, 2028',
  'February 29, 2100',
  'February 29, 2000',
  '29 February 2100',
  'Friday, February 29',
  'Friday, February 30',
  'April 0',
  'October 1 (Wed) to October 31 (Fri)',
  'Year 2028. October 1 (Thu) to October 31 (Tue)',
  'December 31 (Thu) to January 1 (Fri)',
];
const pages = lines.map((line, q) => {
  const chars = [...line].flatMap((c, x) => c === ' ' ? [] : [{
    c, k: c, it: 0, sp: line[x - 1] === ' ', box: [x * 6, 0, (x + 1) * 6, 10],
  }]);
  return { q, B: { chars, items: [{ s: line, box: [0, 0, line.length * 6, 10], bl: 10, size: 10 }] } };
});
// 独立した欄の曜日と日付。同じ欄の連続行へ移した場合だけ、曜日を検証する。
for (const [weekdayX, dateY] of [[250, 30], [0, 12]]) {
  const q = pages.length;
  const parts = [['Monday', weekdayX, 0], ['January 1, 2028', 0, dateY]];
  const items = parts.map(([s, x, y]) => ({ s, box: [x, y, x + s.length * 6, y + 10], bl: y + 10, size: 10 }));
  const chars = parts.flatMap(([s, x, y], it) => [...s].flatMap((c, k) => c === ' ' ? [] : [{
    c, k: c, it, sp: s[k - 1] === ' ', box: [x + k * 6, y, x + (k + 1) * 6, y + 10],
  }]));
  pages.push({ q, B: { chars, items } });
}
const findings = PC.echeck(pages, pages.map(() => new Set()))
  .filter(f => f.kind === 'date').map(({ q, show, want }) => ({ q, show, want }));
assert.deepEqual(findings, [
  { q: 0, show: 'Saturday', want: 'Thursday' },
  { q: 2, show: 'Monday', want: 'Saturday' },
  { q: 4, show: 'February 29, 2100', want: '' },
  { q: 6, show: '29 February 2100', want: '' },
  { q: 7, show: 'Friday, February 29', want: '' },
  { q: 8, show: 'Friday, February 30', want: '' },
  { q: 9, show: 'April 0', want: '' },
  { q: 10, show: 'Wed', want: 'Thu' },
  { q: 10, show: 'Fri', want: 'Sat' },
  { q: 11, show: 'Thu', want: 'Sun' },
  { q: 12, show: 'Fri', want: 'Thu' },
  { q: 14, show: 'Monday', want: 'Saturday' },
]);
const onlyDates = ps => PC.echeck(ps, ps.map(() => new Set())).filter(f => f.kind === 'date');
assert.match(onlyDates([pages[10]])[0].msg, /年の書いていない日付は2026年として計算/);
assert.match(onlyDates([pages[12]])[0].msg, /翌年の2027年なら記載の曜日と一致/);
assert.match(onlyDates([pages[10], pages[11]])[0].msg, /^2028年/);
console.log('OK');
