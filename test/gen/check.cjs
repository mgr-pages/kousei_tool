// 位置合わせ後の200dpi枠をptに戻す。原稿同士・成果物同士で小さい方の
// 30%以上が重なる候補からIoU最大の1件を採る。同点なら先に記録したもの。
// 主枠・追加枠のどれかが親にも当たれば、その子は独立指摘にしない。
// 3行以上または面積比10超は粗い一致。余分から外し、緩い判定だけに使う。
// 他の派生単独は余分。Jは別集計。赤字未修正はB、別の字はA・C2が必要。
// 実際の差分と一致した別の字の指摘は指示との違いを示したと数える。
// 検出は差分文字を優先し、次に画像（CU・画像で確認も含む）、残りはその他。
// Jなど成果物単独の検査と未照合領域Iは原稿の直しに対応させない。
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
for (const [k, dir] of [['cmaps', 'cmaps'], ['fonts', 'standard_fonts']]) {
  const d = path.join(nm, 'pdfjs-dist', dir);
  PC.ASSETS[k] = Object.fromEntries(fs.readdirSync(d).filter(n => !n.startsWith('LICENSE')).map(n => [n, fs.readFileSync(path.join(d, n)).toString('base64')]));
}

async function main() {
  const cvModule = require(path.join(nm, '@techstark/opencv-js'));
  await new Promise(resolve => cvModule.then(m => { global.cv = m; resolve(); }));
  global.pdfjsLib = await import(pathToFileURL(path.join(nm, 'pdfjs-dist/legacy/build/pdf.mjs')));
  for (const n of 'util myers docsrc pdfio vision marks scan content layout ocr jcheck jgram echeck records merge pairing lineverify analyze'.split(' ')) {
    const f = path.join(root, 'src/js', n + '.js');
    vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f });
  }
  require('../ocrnode.cjs')(nm);
  const folder = process.argv[2];
  if (!folder || folder.startsWith('--') || (process.argv.includes('--json') && !process.argv[process.argv.indexOf('--json')+1])) {
    throw Error('node test/gen/check.cjs 出力フォルダ [--only-totals] [--json 出力.json]');
  }
  const seeds = fs.readdirSync(folder).filter(s => /^s\d+$/.test(s)).sort((a,b)=>+a.slice(1)-b.slice(1));
  for (const seed of seeds) {
    const dir = path.join(folder,seed);
    const truth = JSON.parse(fs.readFileSync(path.join(dir,'truth.json')));
    for (const mode of ['pdf','scan']) {
      if (!fs.existsSync(path.join(dir,mode+'.pdf'))) continue;
      const files = name => [{ name: name+'.pdf', buf: Uint8Array.from(fs.readFileSync(path.join(dir,name+'.pdf'))).buffer }];
      const marks = await PC.markSource(files(mode)), newDoc = await PC.openPdfs(files('new'));
      try {
        const start = performance.now();
        const result = await PC.analyze({ marks, newDoc });
        const seconds = (performance.now()-start)/1000;
        score(mode,truth,result.findings,seconds);
      } finally {
        await newDoc.destroy();
        for (const doc of marks.docs) await doc.destroy();
      }
    }
  }
  report();
  await PC.ocrRelease?.();
}

const area = ([x,y,z,w]) => Math.max(0,z-x)*Math.max(0,w-y);
function overlap(a,b) {
  return area([Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])]);
}
function frames(f) {
  const sides = {output:[f.nbox,...(f.moreNboxes||[])]};
  if (!f.onNew) sides.pdf = [f.box,...(f.moreBoxes||[])];
  else if (!f.nbox) sides.output.push(f.box);
  return Object.entries(sides).flatMap(([side,boxes]) =>
    boxes.filter(Boolean).map(box=>({side,box:box.map(x=>x/PC.S)})));
}
function match(f,boxes,changes) {
  if (f.newOnly || f.cat==='J' || f.cat==='I') return;
  const hits = [];
  for (const e of changes) for (const {side,box} of boxes) {
    const target = e[side], common = overlap(box,target);
    if (!common || common < .3*Math.min(area(box),area(target))) continue;
    hits.push({e,box,side,ratio:area(box)/area(target),iou:common/(area(box)+area(target)-common)});
  }
  const ids = new Set(hits.map(h=>h.e.id));
  return hits.filter(h=>!ids.has(h.e.cause)).sort((a,b)=>b.iou-a.iou)[0];
}
function difference(before,after) {
  while (before && after && before[0]===after[0]) {
    before=before.slice(1);
    after=after.slice(1);
  }
  while (before && after && before.at(-1)===after.at(-1)) {
    before=before.slice(0,-1);
    after=after.slice(0,-1);
  }
  return JSON.stringify([before,after]);
}
function content(f,e) {
  const parts = f.same ? [] : PC.numberSegs(f.segs||[]);
  const text = sign => parts.filter(([s])=>s===sign).map(p=>p[1]).join('');
  const before=text('-'), after=text('+');
  return {
    文字:+!!(before||after),
    一致:+!!(e && (before||after) && difference(before,after)===difference(e.before,e.after)),
    欠字:+/[□〓]/.test([f.show,...parts.map(p=>p[1])].join('')),
    画像:+(f.kind==='image'||['I','A_IMG','C3','CU','画像で確認'].includes(f.cat))
  };
}
const only = process.argv.includes('--only-totals');
const summary = {}, table = {}, pages = [];
function sum(obj,key,values) {
  const row = obj[key] ??= {};
  for (const [name,v] of Object.entries(values)) row[name]=(row[name]||0)+v;
}
function score(mode,t,findings,seconds) {
  const details = [], counts = new Map(), changed = new Set(t.changes.map(e=>e.block));
  const condition = [mode,t.paper,t.columns+'段',...(mode==='scan'?[t.scan.dpi+'dpi','Q'+t.scan.quality]:[])].join('/');
  function add(kind,k,values) {
    const b = t.blocks[k];
    sum(summary,mode+' 合計',values);
    sum(summary,mode+' '+kind,values);
    if (!only) sum(table,[condition,kind,b?.kind||'外',b?.font,b?.size].join(' '),values);
  }
  sum(summary,mode+' 合計',{ページ:1,秒:seconds,無変更ページ:+!changed.size,
    無変更ブロック:t.blocks.length-changed.size});
  if (!only) sum(table,condition+' 全ページ',{ページ:1,秒:seconds,無変更ページ:+!changed.size});
  for (const f of findings) {
    const boxes = frames(f);
    const hit = match(f,boxes,t.changes), e = hit?.e;
    const first = boxes[0]?.box;
    let k = e?.block;
    if (k==null && first) {
      const amounts = t.blocks.map(b=>overlap(b.box,first));
      if (Math.max(...amounts)>0) k = amounts.indexOf(Math.max(...amounts));
    }
    const values = {指摘:1,...content(f,e)};
    if (hit) {
      const lines = hit.side==='pdf'?t.rowsLines:t.newLines;
      values.枠数=1;
      values.面積比計=hit.ratio;
      values.行数計=lines.filter(line=>overlap(hit.box,line)>0).length;
    }
    const coarse = values.行数計>=3 || hit?.ratio>10;
    if (coarse) values.粗い一致=1;
    if (f.cat==='J' || (!coarse && (!e || e.cause))) {
      const extra = f.cat==='J' ? {J:1} : {
        余分:1,['余分_'+f.cat]:1,派生単独:+!!e,余分画像:values.画像
      };
      Object.assign(values,extra);
      for (const [key,flag] of [['無変更ページ内',!changed.size],['無変更ブロック内',k!=null&&!changed.has(k)]]) {
        if (flag) sum(summary,mode+' '+key,extra);
      }
    } else if (!e.cause) {
      const list = counts.get(e.id)||[];
      list.push({cat:f.cat,coarse,...values});
      counts.set(e.id,list);
    }
    add(e?.kind||'対応なし',k,values);
    if (!only) details.push({finding:f.id,cat:f.cat,truth:e?.id??null,side:hit?.side,box:hit?.box,segments:f.segs,...values});
  }
  const edits = [];
  for (const e of t.changes) {
    if (e.cause) continue;
    const list = counts.get(e.id)||[];
    const wrong = e.followed===false && e.after!==e.before && e.after!==e.expected;
    const eligible = list.filter(({cat})=>e.followed!==false ||
      (wrong ? cat==='A'||cat==='C2' : e.after===e.before && cat==='B'));
    const strict = eligible.filter(f=>!f.coarse);
    const missed = !strict.length;
    const text = strict.some(f=>f.文字);
    const image = !text && strict.some(f=>f.画像);
    const group = !e.red?'無指示':e.followed?'反映':'未反映';
    const values = {正解:1,見逃し:+missed,'見逃し（緩い）':+!eligible.length,
      '検出（文字）':+text,'検出（画像のみ）':+image,'検出（その他）':+(!missed&&!text&&!image),
      指示と違うことを示せた:+(wrong && strict.some(f=>f.一致)),
      ゼロ:+!list.length,単独:+(list.length===1),細切れ:+(list.length>1)};
    add(e.kind,e.block,values);
    sum(summary,mode+' '+group,values);
    if (!only) edits.push({id:e.id,kind:e.kind,group,block:e.block,categories:list.map(f=>f.cat),missed,looseMissed:!eligible.length});
  }
  if (!only) pages.push({mode,seed:t.seed,condition,seconds,edits,details});
}
function report() {
  if (!pages.length && !Object.keys(summary).length) throw Error('対象ページがありません');
  for (const row of Object.values(summary)) {
    if (row.ページ) row.秒毎頁=row.秒/row.ページ;
  }
  for (const obj of [summary,table]) for (const row of Object.values(obj)) {
    if (row.枠数) {
      row.平均面積比=row.面積比計/row.枠数;
      row.平均行数=row.行数計/row.枠数;
    }
    delete row.面積比計;
    delete row.行数計;
    if (only) for (const col of ['平均面積比','平均行数','秒','秒毎頁']) delete row[col];
  }
  const j = process.argv.indexOf('--json');
  if (j>=0) fs.writeFileSync(process.argv[j+1],JSON.stringify(only?{summary}:{summary,table,pages},null,2));
  for (const obj of only?[summary]:[summary,table]) {
    const cols = [...new Set(Object.values(obj).flatMap(Object.keys))];
    console.log(['条件',...cols].join('\t'));
    for (const [key,row] of Object.entries(obj)) console.log([key,...cols.map(c=>+(row[c]||0).toFixed(3))].join('\t'));
  }
  if (!only) console.table(pages.map(({mode,seed,seconds})=>({mode,seed,seconds})));
}
if (require.main === module) main().catch(e=>{console.error(e);process.exitCode=1});
module.exports = {match, difference, score, summary};
