'use strict';
const fs = require('node:fs'), assert = require('node:assert/strict');
global.window = global;
require('../../src/js/util.js');
Function(fs.readFileSync(require.resolve('../../src/js/lineverify.js'),'utf8')
  .replace('function reader(', 'PC.reader = function reader('))();
Function(fs.readFileSync(require.resolve('../../src/js/analyze.js'),'utf8')
  .replace('function confirmPaper(', 'PC.confirmPaper = function confirmPaper('))();
const w=160,h=60,render=new Uint8Array(w*h).fill(255),scan=render.slice();
function glyph(c,x,size=10,font='A',page=render) {
  for(let j=0;j<size;j++) for(let i=0;i<size;i++)
    if((c==='甲'?i:j)<size/2) page[(20+j)*w+x+i]=0;
  return {c,box:[x,20,x+size,20+size],size,adv:size/PC.S,font};
}
const line={chars:Array.from({length:4},(_,i)=>glyph('甲',30+10*i)),dx:0,dy:0};
for(let i=0;i<4;i++) glyph('乙',30+10*i,10,'A',scan);
const r=PC.reader({w,h,scan,render,zone:new Uint8Array(w*h)},
  [line,{chars:[glyph('乙',110,20),glyph('丙',140,10,'B')]}]);
const list=r.hypotheses(line,0,4,['乙乙乙乙','丙','未知','□','〓']);
assert.equal(list.length,2);
assert.equal(list[0].to,'乙乙乙乙');
assert.equal(list[0].items[0].width,10);
assert.ok(list[0].score>.95);
// 幅72、高さ10の読み窓。半辺ずつ送って完全に収まる13窓を採点する。
assert.equal(list[0].squares.length,13);
assert.ok(list[0].squares.slice(3,9).every(x=>x===0));
assert.equal(list[0].squares[0],1); // 無地では既存の相関が0
assert.equal(list[1].squares,undefined);
assert.ok(r.hypotheses(line,0,1,['乙']).some(x=>x.kind==='削除'));
const calls=[];
function page(guess,after='甲') {
  const c={};
  return {ch:[c],verification:{trials:[{c,line,a:0,b:1,guess,after}],
    assess(l,a,b,s) {
      calls.push([...s]);
      return {ok:s.has('乙'),kind:'外の仮説',to:'乙'};
    }}};
}
const pages=[page('□'),page('乙'),page('〓','別'),page('甲')];
PC.confirmPaper(pages);
assert.deepEqual(calls,[['乙'],['乙'],['乙']]);
assert.equal(pages[0].ch[0].confirmed.before,'乙');
assert.equal(pages[2].ch[0].confirmed,undefined);
assert.equal(pages[0].ch[0].before,undefined);
