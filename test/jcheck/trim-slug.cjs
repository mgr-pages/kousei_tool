// ページをまたぐ反復と、印刷用の情報を示す同じ行の手掛かりを区別する。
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

const pages = [123, 456].map((num, q) => {
  const items = [
    { s: `REF ${num}`, box: [35, 146, 70, 155] },
    { s: '受付 10:30', box: [125, 146, 185, 155] },
    { s: '2028/01/01 10:30:00', box: [185, 174, 277, 183] },
    { s: '2028/01/01', box: [185, 198, 240, 207] },
    { s: '10:30:00', box: [252, 198, 295, 207] },
    { s: 'proof.indd', box: [35, 174, 86, 183] },
    { s: String(q + 1), box: [90, 174, 95, 183] },
  ];
  return { q, B: { chars: [], items, w: 300, h: 220, trim: [20, 20, 280, 140] } };
});
const findings = PC.jcheck(pages).filter(f => f.kind === 'edge').map(({ q, show }) => ({ q, show }));
assert.deepEqual(findings, [
  { q: 0, show: 'REF 123' }, { q: 0, show: '受付 10:30' },
  { q: 1, show: 'REF 456' }, { q: 1, show: '受付 10:30' },
]);
console.log('OK');
