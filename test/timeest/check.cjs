'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PC = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/js/timeest.js'), 'utf8'), { PC });
assert.equal(PC.timeLabel({ lower: 59, upper: 141 }), '約1分〜2分30秒');
assert.equal(PC.timeLabel({ lower: 28.5, upper: 29 }), '約29秒');
assert.equal(PC.timeLabel({ lower: 20, upper: 25 }), '約25秒');
assert.equal(PC.timeLabel({ lower: 20, upper: 25.1 }), '約20秒〜26秒');
assert.equal(PC.timeLabel(61), '約1分5秒');
assert.equal(PC.timeLabel(0), 'まもなく終わります');
assert.equal(PC.timeLabel({ lower: 0, upper: 0 }), 'まもなく終わります');
const prior = { lower: 60, upper: 150 };
const early = PC.remainingTime(prior, 5, 0.09);
assert.deepEqual({ ...early }, { lower: 55, upper: 145 });
assert.equal(PC.timeLabel(early), '約55秒〜2分30秒');
const pastLower = PC.remainingTime(prior, 70, 0.09);
assert.deepEqual({ ...pastLower }, { lower: 0, upper: 80 });
assert.equal(PC.timeLabel(pastLower), '0秒〜約1分20秒');
for (const elapsed of [150, 151]) {
  const remaining = PC.remainingTime(prior, elapsed, 0.09);
  assert.deepEqual({ ...remaining }, { lower: 0, upper: 0 });
  assert.equal(PC.timeLabel(remaining), 'まもなく終わります');
}
assert.equal(PC.remainingTime(prior, 10, 0.1), 135);
assert.equal(PC.remainingTime(prior, 10, 0.2), 60);
assert.equal(PC.remainingTime(prior, 15, 0.5), 45);
console.log('時間の表示と残り時間 OK');
