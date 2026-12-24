// 赤字の種類名・札・見出しで、直し忘れを確認済みと誤解させない。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, 'src/js', name), 'utf8');
const ui = read('ui.js'), analyze = read('analyze.js');
function extract(source, from, until) {
  const start = source.indexOf(from), end = source.indexOf(until, start);
  assert.ok(start >= 0 && end > start, from + ' の処理が見つかりません');
  return source.slice(start, end);
}

const { CAT, groupOf, short, verdictOf, changed, checkOf, markOf } = vm.runInThisContext(`(() => {
  const PC = {};
  ${extract(analyze, '  PC.CAT =', '  const KEEP =')}
  ${extract(ui, '  const isLeak =', '  const OPT_ALL =')}
  ${extract(ui, '  const short =', '\n')}
  ${extract(ui, '  function verdictOf(', '  const CUT =')}
  ${extract(ui, '  const checkOf =', '\n')}
  const esc = s => s;
  ${extract(ui, '  const markOf =', '  const geta =')}
  const changed = OPTS.flatMap(([, items]) => items).find(([key]) => key === 'changed');
  return { CAT: PC.CAT, groupOf, short, verdictOf, changed, checkOf, markOf };
})()`);

for (const cat of ['A', 'A_IMG']) {
  const f = { cat, check: '' };
  const group = groupOf(f);
  assert.equal(group.key, 'A');
  assert.ok(changed[2](f));
  for (const name of [group.label, CAT[cat], changed[1]]) {
    assert.match(name, /要確認/);
    assert.match(short(name), /要確認/);
  }
  const [title, description] = verdictOf(f);
  assert.match(title, /要確認/);
  assert.match(description, /直し忘れ/);
  for (const text of [group.label, short(group.label), CAT[cat], changed[1], title, description]) {
    assert.doesNotMatch(text, /赤字どおり変わった/);
  }

  const ok = { ...f, auto: 'ok' };
  assert.equal(groupOf(ok).key, 'OK');
  assert.equal(groupOf(ok).label, '自動で確認済み（指示どおり）');
  assert.equal(verdictOf(ok)[0], '指示どおり');
}
// 指示の文字は見つかっても、自動で確認済みにしなかった項目には、確認済みの印を出さない(画面の指示の行・CSV)。
const held = { cat: 'A', note: '9', check: '指示文が修正後にある（自動確認OK）' };
assert.match(checkOf(held), /要確認/); assert.doesNotMatch(checkOf(held), /OK/);
assert.match(markOf(held), /要確認/); assert.doesNotMatch(markOf(held), /✔|okc/);
assert.match(markOf({ ...held, auto: 'ok' }), /✔ 成果物にある/);
assert.match(ui, /f\.note, checkOf\(f\), V\[/);
// 詳細や出力など、上で呼び出していない箇所への旧文言の再混入も検出する。
for (const source of [ui, analyze]) assert.ok(!source.split('\n').some(line => line.split('//')[0].includes('赤字どおり変わった')), '旧文言が残っています');
console.log('OK');
