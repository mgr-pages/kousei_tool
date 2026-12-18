// 行の証拠から変化を作る部分を、描画や赤字の検出とは独立に確かめる。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
global.window = global;
require('../../src/js/util.js');
require('../../src/js/myers.js');
const source = fs.readFileSync(require.resolve('../../src/js/analyze.js'), 'utf8');
Function(source.replace('function distributePaperHits(', 'PC.distributePaperHits = function distributePaperHits(').replace('function verifiedChanges(', 'PC.verifiedChanges = function verifiedChanges('))();
const box = [0, 0, 10, 10], right = [10, 0, 20, 10], both = [0, 0, 20, 10];
const line = { box: both, found: both, status: 'different', dx: 0, dy: 0,
  chars: [{box, far: 0}, {box: right, far: 0}], ranges: [[0, 1]], extra: [], causes: [],
  reads: [{ok: true, text: '旧', same: '新'}] };
const change = (b = box) => ({obox: b, nbox: b, oi: [0, 1], nj: [0, 1]});
function check(ch, lines = [line], residual = [], im = []) {
  const tokens = [{box, line: 0}], rows = [{box: [0, 0, 20, 30], blk: [0, 0, 20, 30]}];
  return PC.verifiedChanges(ch, im, {lines, residual, verticalBoxes: []},
    {ot: tokens, nt: tokens, ol: rows, nl: rows}, [['新', box]]);
}
const [read] = check([change(right)]);
assert.equal(read.before, '旧');
assert.equal(read.after, '新');
assert.equal(read.paperCat, 'C2');
const [wide] = check([change(both)]);
assert.equal(wide.before, '');
assert.equal(wide.after, '新');
assert.equal(wide.show, '（原稿は画像で確認）→ 新');
const [context] = check([change()], [{...line, reads: [{ok: true, text: '前旧後', same: '前新後'}]}]);
assert.equal(context.after, '新');
assert.deepEqual(context.diff.segs, [['=', '前'], ['-', '旧'], ['+', '新'], ['=', '後']]);
const [doubt] = check([change(right)], [{...line, doubt: true, causes: ['margin', 'drift']}]);
assert.equal(doubt.paperCat, 'C2');
assert.equal(doubt.why, '行の照合では確かめられない（字が見分けにくい、位置が周りと合わない）');
const uncertain = {...line, status: 'unknown', causes: ['taken'], ranges: [], reads: []};
const below = [0, 12, 20, 22];
const group = check([], [uncertain, {...uncertain, box: below, found: below}]);
assert.equal(group.length, 1);
assert.equal(group[0].paperCat, 'I');
// 確かめられない理由が字ごとのもの（赤で隠れた字）だけの行は、字ごとに確かめる。隠れた字に触れる候補だけを、その字の枠で示す。
const covered = {...uncertain, causes: ['hidden'], chars: [{box, far: 0, hidden: true}, {box: right, far: 0}]};
const [hidden] = check([change()], [covered]);
assert.deepEqual(hidden.nbox, box);
assert.equal(check([change(right)], [covered]).length, 0);
// 確かめられない1行に触れる候補が2つあっても、その行の1件にする。
assert.equal(check([change(), change(right)], [uncertain]).length, 1);
assert.equal(hidden.paperCat, 'C2');
assert.equal(hidden.before, '');
assert.equal(hidden.paperImage, true);
assert.equal(hidden.why, '行の照合では確かめられない（赤で隠れている）');
assert.deepEqual(group[0].nbox, [0, 0, 20, 22]);
assert.equal(check([], [{...uncertain, causes: ['hidden']}]).length, 0);
assert.equal(check([{...change(), nbox: null}], []).length, 0);
assert.equal(check([], [], [box])[0].paperCat, 'C2');
assert.equal(check([change()], [uncertain], [box])[0].paperCat, 'C2');
assert.equal(check([], [{...line, reads: [{ok: true, text: '□', same: '新'}]}])[0].before, '');
const im = [{kind: 'changed', obox: box, nbox: box}];
check([], [{...line, status: 'same'}], [], im);
assert.deepEqual(im, [{kind: 'changed', obox: box, nbox: box}]);
const hw = {...change(), hw: true, nbox: null};
assert.deepEqual(check([hw], []), [hw]);
const [vertical] = check([change()], [{...line, status: 'vertical'}]);
assert.equal(vertical.paperCat, undefined);
assert.equal(vertical.before, '');
assert.equal(vertical.after, '新');
assert.equal(vertical.paperImage, true);
// 縦の列に帰属したインクは独立した横組みの差分にしない。
const column = {...line, status: 'vertical', extra: [box]};
assert.deepEqual(check([], [column], [box]), []);
assert.equal(check([], [column], [box, right]).length, 1);

// read は margin が負のときだけ入る。遠い字でも、触れていなければ妨げない。
const same = x => ({...line, status: 'same', ranges: [], reads: [],
  chars: [{box, far: 9, ...x}, {box: right, far: 10}]});
assert.equal(check([change()], [same({})]).length, 0);
for (const x of [{far: 9.01}, {hidden: true}, {read: '別'}, {far: undefined}])
  assert.equal(check([change()], [same(x)])[0].paperCat, 'C2');
assert.equal(check([{...change(), obox: right}], [same({})]).length, 1);

// 複数行の変化では、強い同一行を除き、読みと未確認の部分を混ぜない。
const lower = {...uncertain, box: below, found: below, chars: [{box: below}]};
const last = [0, 24, 20, 34];
const lastSame = {...lower, status: 'same', box: last, found: last, chars: [{box: last, far: 1}]};
const outside = [1, 36, 9, 39];
const [parent] = check([change([0, 0, 20, 40])], [line, lower, lastSame], [outside]);
assert.deepEqual(parent.parts.map(p => [p.obox, p.before]), [[box, '旧'], [below, ''], [outside, '']]);
parent.status = 'A';
const mark = {box: [1, 13, 4, 15], hit: [parent]}, near = {box: [2, 34, 5, 35], hit: [parent]};
const page = {ch: [parent], an: [mark, near]};
PC.distributePaperHits(page);
assert.deepEqual(page.ch.map(p => p.status), [null, 'A', 'A']);
assert.equal(mark.hit[0], page.ch[1]);
assert.equal(near.hit[0], page.ch[2]);
assert.equal(check([change([0, 0, 20, 34])], [{...line, status: 'same'}, lastSame]).length, 0);
