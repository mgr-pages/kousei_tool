// DUMP=出力.jsonl node -r ./test/gen/observeink.cjs test/gen/check.cjs out/c3/a
// 製品経路での観測専用。字の小窓と原稿推定を判定・表示に渡さない。
'use strict';
const fs=require('fs'),vm=require('vm'),orig=vm.runInThisContext;
vm.runInThisContext=function(s,o){
 if(o?.filename?.endsWith('/lineverify.js')) {
   const hook='    const errors=reference';
   if(s.split(hook).length!==2) throw Error('小窓の観測位置が不明');
   return orig.call(this,s.replace("    const joined=PC.morph(ink", `
    for(const l of lines) for(const c of l.chars) if(c.diag) {
      const m=c.diag,[x,y,z,b]=shift(m.box,m.dx,m.dy);
      m.rule=0;
      for(let v=y;v<b;v++) for(let u=x;u<z;u++) m.rule+=!!rule[v*w+u];
    }
    const joined=PC.morph(ink`).replace("r.ok=!r.why;", "r.maxInk=Math.max(...top.inkSquares.map(squareFar)); r.ok=!r.why;").replace(hook,`
    // 字の各辺の半分を1/4ずつずらす。基準は参考行の全小窓で共通。
    PC.sq=squares.map(squareFar);
    const partErrors=new Map();
    for(const l of lines) for(const c of l.chars) {
      if(c.hidden) continue;
      const [x,y,z,b]=c.box, X=i=>x+Math.round(i*(z-x)/4), Y=i=>y+Math.round(i*(b-y)/4);
      const values=[];
      for(let i=0;i<3;i++) for(let j=0;j<3;j++)
        values.push(measure([X(i),Y(j),X(i+2),Y(j+2)],...(c.at||[l.dx,l.dy])));
      partErrors.set(c,values);
      const k=values.indexOf(Math.max(...values)), i=Math.floor(k/3), j=k%3;
      const box=[X(i),Y(j),X(i+2),Y(j+2)], [dx,dy]=c.at||[l.dx,l.dy];
      let red=0,ink=0,n=0;
      for(let v=box[1];v<box[3];v++) for(let u=box[0];u<box[2];u++) {
        red+=!!zone[(v+dy)*w+u+dx]; ink+=255-render[v*w+u]; n++;
      }
      c.diag={box,dx,dy,red,n,ink};
    }
    const partLevel=distribution(reference.flatMap(l=>l.chars.flatMap(c=>partErrors.get(c))));
    for(const [c,values] of partErrors)
      c.farPart=(Math.max(...values)-partLevel.mid)/Math.max(partLevel.mad,.001);
`+hook),o);
 }
 if(!o?.filename?.endsWith('/analyze.js'))return orig.apply(this,arguments);
 PC.save=v=>fs.appendFileSync(process.env.DUMP,JSON.stringify(v)+'\n');
 const hook='    return kept;';
 const start='  function verifiedChanges(ch, im, { lines, residual }, sp, nc) {';
 if([start,hook].some(key=>s.split(key).length!==2)) throw Error('決まり1の観測位置が不明');
 s=s.replace(start,start+`
    const estimates=synthChars(sp,nc);
    const prior=ch.map(c=>c.oi?tokChars(estimates,sp.ot,...c.oi).map(x=>x[0]).join(''):null);`);
 return orig.call(this,s.replace(hook,`
    PC.save({sq:PC.sq,residual,
      lines:lines.concat(columns).map(({box,status,causes,reads,chars})=>({
        box,status,causes,reads,
        chars:chars.map(({c,box,far,farPart,rival,hidden,diag})=>[c,box,far,farPart,rival?.c,hidden,diag])
      })),
      changes:ch.map((d,i)=>({
        n:d.nbox,o:d.obox,oi:d.oi,nj:d.nj,tag:d.tag,before:prior[i],kept:kept.includes(d),
        max:Math.max(...lines.flatMap(l=>l.chars.filter(c=>touches(d,c.box,paper(l,c)))
          .map(c=>c.farPart??-Infinity)))
      }))
    });
    return kept;`),o);
};
