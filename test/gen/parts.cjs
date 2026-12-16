// node test/gen/parts.cjs >out/parts.jsonl （1並列、リポジトリ直下で実行）
'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict');
const setup=require('./lineverify.cjs');
const file=name=>[{name,buf:Uint8Array.from(fs.readFileSync(name)).buffer}];

// 製品の字位置探索と far の式を測定プロセス内で再利用。行位置は200dpiで固定。
function methods() {
  const src=fs.readFileSync('src/js/lineverify.js','utf8');
  function between(a,b) {
    const i=src.indexOf(a,src.indexOf('function verify(')), j=src.indexOf(b,i);
    assert(i>=0 && j>i);
    return src.slice(i,j);
  }
  const body=between('    for(const l of lines) {\n      const radius','    discriminate(e,lines);')
    +between('    const reference=','    // 見本帳での勝ち負け');
  Function(src.replace('PC.lineVerify={locate,verify,cropPage};',`
    PC.measure={directions,locate,soften,distribution,correlation,
      compare(e,lines,level,scale) {
        const {w,h,zone}=e, render=e.raw;
        ${body.replace('const radius=Math.max(0,Math.min(2,Math.round(2*l.score)));',
          'const radius=Math.round(scale*Math.max(0,Math.min(2,Math.round(2*l.score))));')}
        for(const l of lines) for(const c of l.chars) if(!c.hidden) c.far=farness(c);
        return reference;
      }};`))();
  return PC.measure;
}

function parts(e,lines,ref,m) {
  const errors=[], squares=[];
  for(const l of lines) {
    const reliable=ref.has(l);
    for(const c of l.chars) {
      if(c.hidden) continue;
      const [x,y,z,b]=c.box, X=i=>x+Math.round(i*(z-x)/4), Y=i=>y+Math.round(i*(b-y)/4);
      c.parts=[];
      for(let i=0;i<3;i++) for(let j=0;j<3;j++)
        c.parts.push(1-m.correlation(e,[X(i),Y(j),X(i+2),Y(j+2)],...(c.at||[l.dx,l.dy])));
      if(reliable) errors.push(...c.parts);
    }
  }
  const normalize=values=>{
    const {mid,mad}=m.distribution(values);
    return x=>(x-mid)/Math.max(mad,.001);
  };
  const part=normalize(errors);
  for(const l of lines) for(const c of l.chars) if(c.parts) c.part=part(Math.max(...c.parts));
  return {normalize,squares};
}

function compare(d,base,k,m) {
  const scale=x=>Math.round(x*k);
  const lines=base.map(l=>({...l,box:l.box.map(scale),dx:scale(l.dx),dy:scale(l.dy),
    chars:l.chars.map(c=>({...c,box:c.box.map(scale)}))}));
  const e={...d,raw:d.render,render:m.soften(d,lines).render};
  for(const l of lines) l.fit=m.correlation(e,l.box,l.dx,l.dy);
  const level=m.distribution(lines.map(l=>l.fit));
  const start=performance.now();
  const ref=new Set(m.compare(e,lines,level,k));
  const mid=performance.now();
  const {normalize,squares}=parts(e,lines,ref,m);
  const end=performance.now();
  for(const l of ref) {
    const [x,y,z,b]=l.box, side=b-y;
    for(let i=0;x+Math.round(i*side/2)+side<=z;i++) {
      const a=x+Math.round(i*side/2);
      squares.push(1-m.correlation(e,[a,y,a+side,b],l.dx,l.dy));
    }
  }
  const norm=normalize(squares);
  return {ms:[mid-start,end-mid],squares:squares.map(norm),
    chars:lines.flatMap(l=>l.chars.map(c=>[c.far,c.part,!!c.hidden]))};
}

async function original(doc,p,marks,dpi,A) {
  const k=dpi/PC.DPI, N=await PC.renderPage(doc,p,dpi,false);
  const {doc:paper,i}=marks.page(p);
  const img=await PC.renderPage(paper,i,dpi,true);
  const mat=cv.matFromArray(2,3,cv.CV_64F,A.map((x,j)=>j%3===2?x*k:x));
  const src=cv.matFromArray(img.h,img.w,cv.CV_8UC4,img.d), dst=new cv.Mat();
  cv.warpAffine(src,dst,mat,new cv.Size(N.w,N.h),cv.INTER_LINEAR,cv.BORDER_CONSTANT,new cv.Scalar(255,255,255,255));
  const W={w:N.w,h:N.h,d:new Uint8ClampedArray(dst.data),ch:4};
  for(const x of [mat,src,dst]) x.delete();
  const {O,core}=PC.cleanScan(W,N);
  return {w:N.w,h:N.h,scan:PC.gray(O),render:PC.gray(N),zone:PC.morph(core,N.w,N.h,'dilate',5,5)};
}

async function page(id,m) {
  const kit=typeof id==='string', p=kit?2:0;
  const dir=kit?'testdata':`out/c3/${id<=20?'a':id<=180?'b':'c'}/s${id}`;
  const dpi=kit?300:JSON.parse(fs.readFileSync(dir+'/truth.json')).scan.dpi;
  const marks=await PC.markSource(file(dir+(kit?'/'+id+'/T1_scan.pdf':'/scan.pdf')));
  const doc=await PC.openPdfs(file(dir+'/new.pdf'));
  const N=await PC.renderPage(doc,p,200,false), page=await PC.pageText(doc,p);
  const input=await marks.image(p), {W,A,matched}=PC.registerScan(input.img,N,input.dpi);
  const sp=await new PC.ScanPage(W,N,{}).init();
  const d={w:N.w,h:N.h,scan:PC.gray(sp.O),render:PC.gray(N),core:sp.core,matched,
    page:{...page,chars:m.directions(page).horizontal},pairs:sp.pairs(),ot:sp.ot,nt:sp.nt};
  const lines=m.locate(d);
  const low=compare(d,lines,1,m);
  const high=dpi>200?compare(await original(doc,p,marks,dpi,A),lines,dpi/200,m):null;
  console.log(JSON.stringify({id,dpi,letters:lines.flatMap(l=>l.chars.map(c=>[c.c,c.box])),low,high}));
  await doc.destroy();
  for(const x of marks.docs) await x.destroy();
}
(async()=>{
  await setup(null,'1-0');
  const m=methods();
  for(const [a,b] of [[1,8],[1,20],[141,220]]) for(let i=a;i<=b;i++) {
    const id=b===8?'s'+i:i;
    if(process.argv.length>2 && !process.argv.slice(2).includes(String(id))) continue;
    await page(id,m);
    console.error(id);
  }
})().catch(e=>{console.error(e);process.exitCode=1});
