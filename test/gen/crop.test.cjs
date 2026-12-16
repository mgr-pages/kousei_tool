// node test/gen/crop.test.cjs out/gen
'use strict';
const assert = require('node:assert/strict');
const run = require('./lineverify.cjs');

run((seed, data) => {
  const {w, h, page} = data, x = 32, y = 24;
  function cut(src) {
    const dst = new src.constructor((w-x)*(h-y));
    for (let j=y; j<h; j++) dst.set(src.subarray(j*w+x, (j+1)*w), (j-y)*(w-x));
    return dst;
  }
  // 余白の切り抜きだけでは検出できない中心の境界と、元の it の保持も確認。
  const sample = {items:[{box:[0,0,2,2],bl:null}, {box:[9,9,21,21],bl:18}],
    chars:[{it:0,box:[0,0,2,2]}, {it:1,box:[9,9,11,11]}, {it:1,box:[19,19,21,21]}]};
  const shifted = PC.lineVerify.cropPage(sample, [10,10,20,20]);
  assert.deepEqual(shifted.chars, [{it:1,box:[-1,-1,1,1]}]);
  assert.deepEqual(shifted.items[1], {box:[-1,-1,11,11],bl:8});
  assert.equal(shifted.items[0].bl, null);
  const crop = [x,y,w,h].map(v => v/PC.S);
  const cropped = {...data, w:w-x, h:h-y, page:PC.lineVerify.cropPage(page, crop),
    scan:cut(data.scan), render:cut(data.render), core:cut(data.core)};
  function counts(input) {
    const result = {same:0, different:0, unknown:0};
    for (const l of PC.lineVerify.verify(input).lines) result[l.status]++;
    return result;
  }
  const original = counts(data);
  assert.deepEqual(counts(cropped), original, '種'+seed);
  console.log(seed, original);
}, '1-3').catch(e => { console.error(e); process.exitCode = 1; });
