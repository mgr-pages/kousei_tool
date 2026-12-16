'use strict';
const assert = require('node:assert/strict');
global.window = global;
require('../../src/js/util.js');
require('../../src/js/content.js');
require('../../src/js/lineverify.js');
const items = [{size: 10, font: 'ABCDEF+a', bl: 10}, {size: 10, font: 'a', vert: true}, {size: 10, font: 'ZYXWVU+a', bl: 15}];
const char = (x,y,it=0) => ({c:'字', it, box:[x,y,x+10,y+10]});
const page = {items, chars:[char(0,0),char(2.5,5,2),char(0,21),char(20,0,1)]};
// 縦の列のまとめ方（照合は回した帯で横の行と同じに行う。ここでは列の分け方だけを確かめる）。
const {horizontal, vertical} = PC.lineVerify.directions(page);
assert.deepEqual(vertical.map(l => [l.status,l.chars.length]), [['vertical',3],['vertical',1]]);
assert.equal(horizontal.length, 0);

// 見本帳に渡す横組みの字にも同じ接頭辞の規則を使う。
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../../src/js/lineverify.js'), 'utf8');
Function(source.replace('function group(', 'PC.group = function group('))();
const fonts = ['ABCDEF+a', 'ZYXWVU+a', 'AbCDEF+a', 'ABCDE+a', 'ABCDEFG+a'];
const lines = PC.group({page: {
  items: fonts.map((font,i) => ({size: 10, font, bl: 10*i})),
  chars: fonts.map((_,i) => char(0,10*i,i))
}});
assert.deepEqual(lines.map(l=>l.chars[0].font), ['a','a',...fonts.slice(2)]);

// 縦の列を左へ90°回した帯：画素・枠・ずれの行き来が互いに逆で、紙と成果物を同じに回す。
{
  const w=60, h=80, S=PC.S;
  const its=[{size:10, font:'a', vert:true}];
  const col=[0,1,2].map(k=>({c:'字', it:0, box:[30/S,(10+12*k)/S,42/S,(22+12*k)/S]}));
  const {vertical}=PC.lineVerify.directions({items:its, chars:col});
  const scan=new Uint8Array(w*h).fill(255), render=new Uint8Array(w*h).fill(255), core=new Uint8Array(w*h);
  render[15*w+35]=0; scan[17*w+38]=0;
  const t=PC.lineVerify.turnColumns({w,h,scan,render,core,page:{items:its,chars:[]}},vertical);
  for(const b of [[30,10,42,22],[5,7,9,70]]) assert.deepEqual(t.back(t.to(b)),b);
  const at=(img,[x,y])=>{const [X,Y]=t.to([x,y,x+1,y+1]); return img[Y*t.d.w+X];};
  assert.equal(at(t.d.render,[35,15]),0);
  assert.equal(at(t.d.scan,[38,17]),0);
  // 紙が成果物より右へ3・下へ2ずれているとき、帯の上のずれを戻すと同じになる。
  const [X0,Y0]=t.to([35,15,36,16]), [X1,Y1]=t.to([38,17,39,18]);
  assert.deepEqual(t.backShift([X1-X0,Y1-Y0]),[3,2]);
}
