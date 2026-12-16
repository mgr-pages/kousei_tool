// FAR=結果.jsonl node -r ./test/gen/far.cjs test/gen/check.cjs 入力フォルダ
// 採点とは独立に、実際の紙の照合で得た字と、決まり1で消える変化を観測する。
'use strict';
const fs = require('node:fs'), vm = require('node:vm');
const run = vm.runInThisContext;
vm.runInThisContext = function(source, options) {
  if (!options?.filename?.endsWith('/analyze.js')) return run.apply(this, arguments);
  const hook = '    return kept;';
  if (source.split(hook).length !== 2) throw Error('verifiedChanges の観測位置を確認してください');
  PC.observeFar = observe;
  return run.call(this, source.replace(hook, `
    PC.observeFar(lines, ch.filter(c => c.nbox && !kept.includes(c)), touches, paper);
    return kept;`), options);
};
function observe(lines, dropped, touches, paper) {
  const chars = lines.flatMap(l => l.chars.map(c => ({l, c})));
  const values = chars.map(({c}) => [c.box, c.far, !!c.hidden, !!c.read]);
  const changes = dropped.map(d => chars.flatMap(({l, c}, i) =>
    touches(d, c.box, paper(l, c)) ? [i] : []));
  fs.appendFileSync(process.env.FAR, JSON.stringify({values, changes, boxes:dropped.map(c=>[c.nbox,c.obox])}) + '\n');
}
