// node test/gen/lineverify.cjs --wrap | python3 - out/gen > out/wrap.json
// node test/gen/lineverify.cjs out/gen out/wrap.json > out/lines.jsonl
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

// Node 用の描画環境は test/annotvar/boundaries.cjs と共通の構成。
const repo = path.resolve(__dirname, '../..');
const root = process.env.SOURCE_ROOT || repo;
const nm = process.env.NODE_MODULES || path.join(repo, 'node_modules');
const { createCanvas, DOMMatrix, ImageData, Path2D } = require(path.join(nm, '@napi-rs/canvas'));
Object.assign(global, { DOMMatrix, ImageData, Path2D, window: global, document: { createElement: () => createCanvas(1, 1), getElementById: () => null }, requestAnimationFrame: setImmediate });
global.createImageBitmap = async (src, opts = {}) => {
  const original = createCanvas(src.width, src.height);
  original.getContext('2d').putImageData(src, 0, 0);
  const resized = createCanvas(opts.resizeWidth || src.width, opts.resizeHeight || src.height);
  resized.getContext('2d').drawImage(original, 0, 0, resized.width, resized.height);
  resized.close = () => {};
  return resized;
};
createCanvas(1, 1).constructor.prototype.toBlob = function (cb) { cb(new Blob([this.toBuffer('image/jpeg')])); };
global.PC = { ASSETS: {} };
global.__fs = fs;
for (const [k, dir] of [['cmaps', 'cmaps'], ['fonts', 'standard_fonts']]) {
  const d = path.join(nm, 'pdfjs-dist', dir);
  PC.ASSETS[k] = Object.fromEntries(fs.readdirSync(d).filter(n => !n.startsWith('LICENSE')).map(n => [n, fs.readFileSync(path.join(d, n)).toString('base64')]));
}

async function main(run = measure, seeds = process.env.SEEDS || '1-20') {
  const cvModule = require(path.join(nm, '@techstark/opencv-js'));
  await new Promise(resolve => cvModule.then(m => { global.cv = m; resolve(); }));
  global.pdfjsLib = await import(pathToFileURL(path.join(nm, 'pdfjs-dist/legacy/build/pdf.mjs')));
  for (const n of 'util myers docsrc pdfio vision marks scan content layout ocr jcheck jgram echeck records merge pairing analyze lineverify'.split(' ')) {
    const f = path.join(root, 'src/js', n + '.js');
    vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f });
  }
  const folder = process.argv[2];
  const cache = process.env.LINE_CACHE;
  // 検証用の種は SEEDS=21-40 のように指定する（既定は開発用の1〜20）。
  const [first,last]=seeds.split('-').map(Number);
  for (let seed=first;seed<=last;seed++) {
    const dir = path.join(folder,'s'+seed);
    const key = cache && path.join(cache,seed+'.bin'), v8=require('node:v8');
    let data;
    if (key && fs.existsSync(key)) data=v8.deserialize(fs.readFileSync(key));
    else {
      const files = name => [{name:name+'.pdf',buf:Uint8Array.from(fs.readFileSync(path.join(dir,name+'.pdf'))).buffer}];
      const start=performance.now();
      const marks=await PC.markSource(files('scan')), doc=await PC.openPdfs(files('new'));
      const N=await PC.renderPage(doc,0,PC.DPI,false), page=await PC.pageText(doc,0);
      const {img,dpi}=await marks.image(0), {W,matched}=PC.registerScan(img,N,dpi);
      const {O,core}=PC.cleanScan(W,N);
      data={page,w:N.w,h:N.h,scan:PC.gray(O),render:PC.gray(N),core,matched,prep:performance.now()-start};
      await doc.destroy();
      for(const d of marks.docs) await d.destroy();
      if(key) fs.writeFileSync(key,v8.serialize(data));
    }
    if(process.env.PREP) {console.error(seed,data.prep);continue;}
    await run(seed,data,JSON.parse(fs.readFileSync(path.join(dir,'truth.json'))));
  }
}
if(process.argv[2]==='--wrap') {
  console.log(`
import json,sys
sys.path.insert(0,"test/gen")
from make import fonts,pdfmetrics
result={}
for seed in range(int(sys.argv[2]) if len(sys.argv)>2 else 1,(int(sys.argv[3]) if len(sys.argv)>3 else 20)+1):
  for k,b in enumerate(json.load(open(f"{sys.argv[1]}/s{seed}/truth.json"))['blocks']):
    if b['kind']!='文章': continue
    for side in ('new','rows'):
        for i,(s,) in enumerate(b[side]):
            parts=[]
            for box in b[side+'Boxes'][i]:
                n=1
                while n<len(s) and pdfmetrics.stringWidth(s[:n+1],b['font'],b['size'])<=b['width']: n+=1
                parts.append(s[:n])
                s=s[n:]
            assert not s
            result[f'{seed}/{k}/{side}/{i}']=parts
print(json.dumps(result))
`);
  process.exit();
}
module.exports = main;
const wraps=require.main !== module || process.env.PREP?{}:JSON.parse(fs.readFileSync(process.argv[3]));
if (require.main === module) main().catch(e=>{console.error(e);process.exitCode=1});

// 正解は位置探索後にのみ使う。文章は生成器の書体別の送りで物理行に戻す。
function expected(t) {
  const rows=[];
  const wrapped=wraps;
  for(const [k,b] of t.blocks.entries()) {
    const action=t.changes.find(e=>e.block===k && e.kind.startsWith('row') && e.before!==e.after);
    const at=action?.oldIndex;
    const add=(box,oldBox,after,before,moved=false)=>{
      if(after) rows.push({box,oldBox,after,before,moved,type:b.kind,size:b.size});
    };
    if(b.header) {
      const cw=(b.box[2]-b.box[0])/b.cols.length;
      b.cols.forEach((col,j)=>{
        const s='品名 品番 寸法 数量 金額 税込 日付 コード'.split(' ')[col];
        const x=b.box[0]+j*cw+1,y=b.box[1]+(b.lead-b.size)/2;
        const box=[x,y,x+Math.min(cw-2,s.length*b.size),y+b.size];
        add(box,box,s,s);
      });
    }
    for(const [i,boxes] of b.newBoxes.entries()) {
      let a=i;
      if(i>=at) {
        if(action.kind==='rowAdd') a=i===at?-1:i-1;
        if(action.kind==='rowDelete') a++;
        if(action.kind==='rowSwap' && i<=at+1) a=2*at+1-i;
      }
      function part(side,index,j) {
        const row=b[side][index];
        if(!row) return '';
        if(b.kind!=='文章') return row[j];
        return wrapped[[t.seed,k,side,index].join('/')][j]||'';
      }
      boxes.forEach((box,j)=>add(box,b.rowsBoxes[a]?.[j],part('new',i,j),part('rows',a,j),a>=0 && a!==i));
    }
  }
  return rows;
}
async function measure(seed,d,t) {
  const start=performance.now(), {lines,residual,calibration}=PC.lineVerify.verify(d);
  const ms=performance.now()-start, rows=expected(t);
  if(process.env.DEBUG_READ) {
    for(const l of lines.filter(l=>l.chars.map(c=>c.c).join('').startsWith(process.env.DEBUG_READ))) {
      {const A=PC.lineVerify.verify.read.atlas.get(l.chars[0].font+'|'+l.chars[0].size); for(const k of (process.env.DEBUG_WANT||'').split('')) console.error('atlas',k,JSON.stringify(A?.get(k)?.box),A?.get(k)?.adv, l.chars[0].font,l.chars[0].size,l.chars[0].adv);}
      console.error('line',l.chars.map(c=>c.c).join(''),'status',l.status,'ranges',JSON.stringify(l.ranges),'dx',l.dx,'at',JSON.stringify(l.chars.slice(0,6).map(c=>c.at)));
      for(const [a,b] of l.ranges) for(const v of PC.lineVerify.verify.read.hypotheses(l,a,b).filter((v,i)=>i<8||v.text.startsWith(process.env.DEBUG_WANT||'@')))
        console.error(' ',a,b,v.kind,v.text,v.score.toFixed(3),v.shift);
    }
    return;
  }
  for(const r of rows) {
    const l=lines.find(l=>Math.abs(l.box[0]-r.box[0]*PC.S)<2 && Math.abs(l.box[1]-r.box[1]*PC.S)<2 &&
      l.chars.map(c=>c.c).join('')===r.after);
    r.changed=r.before!==r.after;
    r.hit=!!(l && r.oldBox && Math.hypot(l.found[0]-r.oldBox[0]*PC.S,l.found[1]-r.oldBox[1]*PC.S)<.45*r.size*PC.S);
    let a=0,b=r.after.length,c=r.before.length;
    while(a<b && a<c && r.after[a]===r.before[a]) a++;
    while(b>a && c>a && r.after[b-1]===r.before[c-1]) {b--;c--;}
    r.target=[a,b];
    r.status='unknown';
    if(l) Object.assign(r,{status:l.status,ranges:l.ranges,errors:l.chars.map(q=>q.error),far:l.chars.map(q=>q.far),based:l.chars.map(q=>!q.model),margins:l.chars.map(q=>q.rival?[q.rival.c,+(1-q.error-q.rival.score).toFixed(3),+q.rival.like.toFixed(3)]:null),hidden:l.chars.some(q=>q.hidden),drift:l.drift,extra:l.extra.length,reads:l.chars.map(q=>q.read),readings:l.reads,score:l.score,ambiguous:!!l.alternatives.length,taken:l.taken,dx:l.dx,dy:l.dy});
  }
  console.log(JSON.stringify({seed,ms,residual,calibration,prep:d.prep,paper:t.paper,scan:t.scan,count:lines.length,rows}));
}
