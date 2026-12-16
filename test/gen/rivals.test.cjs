// 同じ書体の別サイズを縮小・拡大し、同サイズの見本があればそちらを使う。
const assert = require('node:assert/strict');
const fs = require('node:fs');
global.PC = {};
Function(fs.readFileSync(require.resolve('../../src/js/lineverify.js'),'utf8')
  .replace('function discriminate(', 'PC.discriminate = function discriminate('))();
function rival(size, font, exact) {
  const w=80,h=40,render=new Uint8Array(w*h).fill(255),scan=render.slice();
  function glyph(c,x,n,vertical,img=render) {
    for(let j=0;j<n;j++) for(let i=0;i<n;i++)
      if((vertical?i:j)<n/2) img[(j+4)*w+x+i]=0;
    return {c,box:[x,4,x+n,4+n],size:n,adv:n,font:'A',at:[0,0]};
  }
  const own=glyph('甲',4,12,false), other=glyph('乙',24,size,true);
  other.font=font;
  glyph('乙',4,12,true,scan);
  const chars=[own,other];
  if(exact) chars.push(glyph('乙',54,12,false));
  PC.discriminate({w,h,render,scan,zone:new Uint8Array(w*h)},[{chars}]);
  return own.rival;
}
for(const size of [6,24]) {
  assert.equal(rival(size,'A',false).c,'乙');
  assert.equal(rival(size,'B',false),null);
  assert.equal(rival(size,'A',true),null);
}
