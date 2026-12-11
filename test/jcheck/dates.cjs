// 架空の紙面上の日付。明記年・範囲・今年の仮定を確認する。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

global.window = global;
const RealDate = Date;
global.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : ['2026-06-01T12:00:00Z'])); }
};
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
  '受付10月1日（水）〜10月31日（金）',
  '開催2028年 10月1日（木）〜10月31日（火）',
  '12月31日（木）〜1月1日（金）',
  '受付5/10(月)〜5/14(金)',
  '先行受付2027年6月1日（火）',
];
const pages = lines.map((line, q) => {
  const chars = [...line].map((c, x) => ({ c, k: c, it: 0, box: [20 + x * 10, 20, 30 + x * 10, 30] }));
  const items = [{ s: line, box: [20, 20, 20 + line.length * 10, 30], size: 10, bl: 30 }];
  return { q, B: { chars, items, w: 400, h: 200 } };
});
const findings = PC.jcheck(pages).filter(f => f.kind === 'date').map(({ q, show, want }) => ({ q, show: show.trim(), want }));
assert.deepEqual(findings, [
  { q: 0, show: '土', want: '木' },
  { q: 2, show: '月', want: '土' },
  { q: 3, show: '月', want: '日' },
  { q: 4, show: '月', want: '日' },
  { q: 5, show: '2月29日（木）', want: '' },
  { q: 6, show: '2100年2月29日（木）', want: '' },
  { q: 7, show: '令和5年2月29日', want: '' },
  { q: 9, show: '2月0日（木）', want: '' },
  { q: 10, show: '13月1日（木）', want: '' },
  { q: 11, show: '水', want: '木' },
  { q: 11, show: '金', want: '土' },
  { q: 12, show: '木', want: '日' },
  { q: 13, show: '金', want: '木' },
  { q: 14, show: '月', want: '日' },
  { q: 14, show: '金', want: '木' },
]);
const onlyDates = ps => PC.jcheck(ps).filter(f => f.kind === 'date');
assert.match(onlyDates([pages[11]])[0].msg, /年の書いていない日付は2026年として計算/);
assert.match(onlyDates([pages[13]])[0].msg, /翌年の2027年なら記載の曜日と一致/);
assert.match(onlyDates([pages[11], pages[12]])[0].msg, /^2028年/);
// 別のまとまりにある年は、同じページでも文書全体の候補として扱う。
const samePage = { q: 14, B: { ...pages[14].B,
  items: [...pages[14].B.items, ...pages[15].B.items.map(it => ({ ...it, box: [it.box[0], 70, it.box[2], 80], bl: 80 }))],
  chars: [...pages[14].B.chars, ...pages[15].B.chars.map(ch => ({ ...ch, it: 1, box: [ch.box[0], 70, ch.box[2], 80] }))],
} };
assert.deepEqual(onlyDates([samePage]), []);
const ambiguous = onlyDates([samePage, pages[12]]).filter(f => f.q === samePage.q);
assert.equal(ambiguous.length, 2);
assert.match(ambiguous[0].msg, /年の書いていない日付は2026年として計算/);
// 一つの見出しの下に左端をそろえた欄では、その欄に明記された年を使う。
const heading = { s: '春の展示会', box: [20, 0, 100, 16], size: 16, bl: 16 };
const column = { ...samePage, B: { ...samePage.B, items: [heading, ...samePage.B.items],
  chars: [...[...heading.s].map((c, i) => ({ c, k: c, it: 0, box: [20 + i * 16, 0, 36 + i * 16, 16] })),
    ...samePage.B.chars.map(ch => ({ ...ch, it: ch.it + 1 }))],
} };
assert.deepEqual(onlyDates([column, pages[12]]).filter(f => f.q === column.q), []);
console.log('OK');
