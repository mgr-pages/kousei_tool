// 英語の辞書が使えないときも、辞書を使わない規則は働く。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
const line = 'The the envlope. February 29, 2100.';
const items = [{ s: line, box: [0, 0, line.length * 6, 10], bl: 10, size: 10 }];
const chars = [...line].flatMap((c, i) => c === ' ' ? [] : [{
  c, k: c, it: 0, sp: line[i - 1] === ' ', box: [i * 6, 0, (i + 1) * 6, 10],
}]);
function check(dictionary) {
  const context = vm.createContext({ document: { getElementById: () => dictionary ? { textContent: dictionary } : null } });
  context.window = context;
  for (const name of ['util', 'content', 'layout', 'echeck']) {
    const file = path.join(root, 'src/js', name + '.js');
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  return Array.from(context.PC.echeck([{ q: 0, B: { items, chars } }], [new Set()]), f => [f.kind, f.show]);
}
assert.deepEqual(check('the\nenvelope\nfebruary'), [
  ['spell', 'envlope'], ['dup', 'The the'], ['date', 'February 29, 2100'],
]);
assert.deepEqual(check(''), [['dup', 'The the'], ['date', 'February 29, 2100']]);
console.log('OK');
