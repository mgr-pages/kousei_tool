'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
global.PC={};
Function(fs.readFileSync(require.resolve('../../src/js/lineverify.js'),'utf8')
  .replace('function inkMetric(', 'PC.inkMetric = function inkMetric('))();
const w=40,h=16,zone=new Uint8Array(w*h),render=new Uint8Array(w*h).fill(255),scan=render.slice();
function glyph(img,x,y,density) {
  for(let j=0;j<6;j++) for(let i=0;i<6;i++) img[(y+j)*w+x+i]=255-density;
}
glyph(render,2,3,200);
glyph(scan,2,3,100);
const measure=PC.inkMetric({w,h,zone,scan,render},[{box:[0,0,12,12],dx:0,dy:0,chars:[{}]}]);
const error=()=>measure([16,0,32,16],0,0);
assert.equal(error(),0);
glyph(render,20,4,200);
assert.equal(error(),1);
glyph(scan,21,5,100);
assert.equal(error(),0);
assert.equal(measure([20,4,26,10],0,0),0);
render.fill(255,0);
assert.equal(error(),1);
