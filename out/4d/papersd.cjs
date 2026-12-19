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
const repo = process.cwd();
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
  require(path.join(repo, 'test/ocrnode.cjs'))(nm);

 const [marksPath,newPath,out,oldPath]=process.argv.slice(2);
 const files=p=>p.split(',').sort().map(f=>({name:path.basename(f),buf:Uint8Array.from(fs.readFileSync(f)).buffer}));
 const marks=await PC.markSource(files(marksPath)),newDoc=await PC.openPdfs(files(newPath)),oldDoc=oldPath && await PC.openPdfs(files(oldPath));
 if(process.env.CDBG) window.__pcDebug=true; if(process.env.DTEXT) window.__pcDebugText=process.env.DTEXT; if(process.env.DIMG) window.__pcDebugImg=true; if(process.env.DLINES) window.__pcDebugLines=true;
 const r=await PC.analyze({marks,newDoc,oldDoc});
 fs.writeFileSync(out,JSON.stringify(r.findings)); if(process.env.CDBG) fs.writeFileSync(out+".confirm.json",JSON.stringify(PC._confirmDbg||[])); fs.writeFileSync(out+".trial.json",JSON.stringify(PC._trialDbg||[])); if(process.env.CDBG) fs.writeFileSync(out+".lv.json",JSON.stringify(PC._lvDbg||[])); fs.writeFileSync(out+".vc.json",JSON.stringify(PC._vcDbg||[])); fs.writeFileSync(out+".lay.json",JSON.stringify(PC._layDbg||[])); if(PC._lvLines) fs.writeFileSync(out+".lines.json",JSON.stringify(PC._lvLines)); fs.writeFileSync(out+".text.json",JSON.stringify(PC._lvText||[])); if(PC._lvImgs) PC._lvImgs.forEach((I,n)=>{for(const k of ["scan","render","core"]) fs.writeFileSync(out+"."+n+"."+k+".pgm",Buffer.concat([Buffer.from("P5\n"+I.w+" "+I.h+"\n255\n"),Buffer.from(k==="core"?I[k].map(v=>v?0:255):I[k])]));});
 console.log(out,r.findings.length);
 await PC.ocrRelease?.();
}
main().catch(e=>{console.error(e);process.exitCode=1});
