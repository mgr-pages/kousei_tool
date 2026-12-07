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
const prior = { lower: 60, upper: 150 };
assert.equal(PC.remainingTime(prior, 5, 0.09), 55);
assert.equal(PC.remainingTime(prior, 10, 0.2), 60);
assert.equal(PC.remainingTime(prior, 15, 0.5), 45);
console.log('時間の表示と残り時間 OK');
