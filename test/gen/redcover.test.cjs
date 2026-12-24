// NODE_MODULES=… node test/gen/redcover.test.cjs。SOURCE_ROOT で比較する作業木を指定できる。
'use strict';
const {test, before} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
const nm = process.env.NODE_MODULES || path.join(root, 'node_modules');
global.window = global;
global.document = {getElementById: () => null};
function load(file, names = []) {
  let src = fs.readFileSync(path.join(root, 'src/js', file + '.js'), 'utf8');
  for (const name of names) src = src.replace('function ' + name + '(', 'PC.' + name + ' = function ' + name + '(');
  Function(src)();
}
load('util');
load('myers');
load('scan');
load('marks');
load('analyze', ['verifiedChanges', 'distributePaperHits', 'lostUnderRed', 'onSettled', 'strokeEnds']);
load('lineverify', ['discriminate', 'reader', 'decided']);
before(async () => {
  const mod = require(path.join(nm, '@techstark/opencv-js'));
  await new Promise(resolve => mod.then(m => { global.cv = m; resolve(); }));
});

test('dropRed は芯を紙色に保ち、両側の黒を戻し、にじみを除く', () => {
  const w = 24, h = 15, core = new Uint8Array(w*h);
  const O = {w, h, d: new Uint8ClampedArray(w*h*4).fill(255)};
  const W = {w, h, d: O.d.slice()}, mid = 7*w;
  for (let x = 2; x < w-2; x++) {
    core[mid+x] = 1;
    W.d.set([230, 0, 0], 4*(mid+x));
  }
  const offsets = [-3,-2,-1,1,2,3];
  for (const j of offsets) W.d.set([20,20,20], 4*(mid+8+j*w));
  W.d.set([252,175,175], 4*(mid+12+w));
  const gray = PC.dropRed(W, O, core);
  for (const j of offsets) assert.equal(gray[mid+8+j*w], 20);
  assert.equal(gray[mid+8], 255);
  assert.ok(gray[mid+12+w] >= 245);
});

const box = [10,10,22,22];
test('verifiedChanges は赤の下で確かめた字だけの候補を消す', () => {
  for (const sure of [false,true]) {
    const line = {box, found:box, dx:0, dy:0, status:'unknown', causes:['hidden'],
      chars:[{box, hidden:true, sure, far:2}], ranges:[], reads:[], extra:[]};
    const tokens = [{box,line:0}], rows = [{box,blk:box}];
    const kept = PC.verifiedChanges([{obox:box,nbox:box,oi:[0,1],nj:[0,1]}], [],
      {lines:[line],residual:[]}, {ot:tokens,nt:tokens,ol:rows,nl:rows}, [['甲',box]]);
    assert.equal(kept.length, sure ? 0 : 1);
  }
});

test('distributePaperHits は確認済みの赤だけを最寄りの部品から外す', () => {
  const far = {obox:[10,60,22,72]}, near = {obox:[10,32,22,44]};
  const parent = {parts:[far,near],settled:[{box}],status:'A'};
  const fixed = {box,hit:[parent]}, other = {box:[10,25,22,28],hit:[parent]};
  PC.distributePaperHits({ch:[parent],an:[fixed,other]});
  assert.deepEqual(other.hit,[near]);
  assert.deepEqual(fixed.hit,[]);
  assert.equal(near.anchor,other);
  assert.equal(far.status,null);
});

test('distributePaperHits は確認済みの字のすぐ隣が変わった所の赤を外さない', () => {
  const beside = {obox:[23,10,35,22]}, parent = {parts:[beside],settled:[{box}],status:'A'}, mark = {box:[14,14,22,17],hit:[parent]};
  PC.distributePaperHits({ch:[parent],an:[mark]});
  assert.deepEqual(mark.hit,[beside]);
  // 行間の狭い表では、上の行の部品が字の半分より近くにあっても、別の行なので結ばない
  const above = {obox:[10,-6,22,6]}, table = {parts:[above],settled:[{box}],status:'A'}, strike = {box:[10,10,22,20],hit:[table]};
  PC.distributePaperHits({ch:[table],an:[strike]});
  assert.deepEqual(strike.hit,[]);
  // 上の行の部品のほうが近くても、同じ行のすぐ隣の部品に結ぶ
  const both = {parts:[{obox:[10,0,22,9]},beside],settled:[{box}],status:'A'}, near = {box:[10,10,22,20],hit:[both]};
  PC.distributePaperHits({ch:[both],an:[near]});
  assert.deepEqual(near.hit,[beside]);
  // 確かめた字に重ならず、すぐ脇にある短い書き込みも、離れた部品には結ばない
  const away = {parts:[{obox:[100,10,112,22]}],settled:[{box}],status:'A'}, side = {box:[22,13,24,16],hit:[away]};
  PC.distributePaperHits({ch:[away],an:[side]});
  assert.deepEqual(side.hit,[]);
});

test('1行だけの候補でも、確かめた字の赤字を同じ行の離れた変更に結ばない', () => {
  const at = i => [10+10*i,10,20+10*i,20], chars = [...'甲乙丙丁戊己庚'].map((c,i) => ({c,box:at(i),far:i===3?20:0,...(i===0?{hidden:true,sure:true}:{})}));
  const line = {box:[10,10,80,20],found:[10,10,80,20],dx:0,dy:0,status:'different',causes:[],chars,
    ranges:[[3,4]],reads:[{ok:true,text:'旧',same:'丁'}],extra:[]};
  const tokens = [{box:line.box,line:0}], rows = [{box:line.box,blk:line.box}];
  const [c] = PC.verifiedChanges([{obox:line.box,nbox:line.box,oi:[0,1],nj:[0,1]}], [],
    {lines:[line],residual:[]}, {ot:tokens,nt:tokens,ol:rows,nl:rows}, chars.map(x => [x.c,x.box]));
  assert.equal(PC.onSettled([11,14,19,16],c.settled,c.spots),true);   // 甲の取消線
  assert.equal(PC.onSettled([41,14,49,16],c.settled,c.spots),false);  // 変わった丁の取消線
  assert.equal(PC.onSettled([31,14,39,16],c.settled,c.spots),false);  // すぐ隣の丙
});

test('anchors は枠のない字の取消線だけを拾う', () => {
  const w = 48, h = 40, ghost = {box,out:box}, rm = new Uint8Array(w*h);
  for (const y of [15,16,30,31]) rm.fill(255,y*w+11,y*w+21);
  const {an,used} = PC.anchors(rm,w,h,[{box,toks:[],ghosts:[ghost]}],[],[],2,[ghost]);
  assert.equal(an.length,1);
  assert.deepEqual(an[0].ghosts,[ghost]);
  assert.equal(an[0].toks.size,0);
  assert.equal(used[15*w+14],255);
  assert.equal(used[30*w+14],0);
});

test('lostUnderRed は紙に枠がない字だけを移動先に補う', () => {
  const rows = [{box,toks:[0]}], tokens = [{box}], right = [22,10,34,22];
  const line = {found:[10,10,36,22],dx:0,dy:0,chars:[
    {c:'甲',box,hidden:true},{c:'乙',box:right,hidden:true,at:[2,0]}]};
  const result = PC.lostUnderRed(rows,tokens,{lines:[line]});
  assert.deepEqual(result.ghosts,[{box:[24,10,36,22],out:right}]);
  assert.deepEqual(result.rows[0].ghosts,result.ghosts);
  assert.deepEqual(PC.lostUnderRed(rows,tokens,null),{rows:[{box,toks:[0]}],ghosts:[]});
});

test('lostUnderRed は高さのずれる行に足さず、縦組みは縦の行にする', () => {
  const low = [{box:[22,16,34,28],toks:[0]}], tokens = [{box:[22,16,34,28]}];
  const line = {found:box,dx:0,dy:0,chars:[{c:'甲',box,hidden:true}]};
  const {rows,ghosts} = PC.lostUnderRed(low,tokens,{lines:[line]});
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0],low[0]);
  assert.deepEqual(rows[1],{box,toks:[],vert:false,ghosts});
  const tall = [{box:[10,30,22,60],toks:[0],vert:true}];
  const turned = PC.lostUnderRed(tall,[{box:[10,30,22,60]}],{lines:[{...line,vertical:true}]});
  assert.equal(turned.rows.length,1);
  assert.deepEqual(turned.rows[0].box,[10,10,22,60]);
  assert.deepEqual(tall[0].box,[10,30,22,60]);
});

test('lead は隠れた部分だけが違う字と、見える部分が違う字を分ける', () => {
  function score(distinct, adv = 12) {
    const w = 48, h = 20, render = new Uint8Array(w*h).fill(255), zone = new Uint8Array(w*h);
    for (let y=0; y<12; y++) for (let x=0; x<12; x++) {
      const k = (4+y)*w+4+x;
      if (x<6) render[k]=0;
      if (y>=9) zone[k]=1;
      if (distinct ? y<6 : y<9 && x<6) render[k+20]=0;
    }
    const own = {c:'甲',box:[4,4,16,16],font:'F',size:12,adv:12,at:[0,0],hidden:true,visible:.75};
    const other = {c:'乙',box:[24,4,36,16],font:'F',size:12,adv};
    PC.discriminate({w,h,render,scan:render.slice(),zone},[{chars:[own,other]}]);
    return own.lead;
  }
  for (const adv of [12,14]) { // 同じ送り幅の見本と、spare の見本
    const close = score(false,adv), clear = score(true,adv);
    assert.ok(Number.isFinite(close) && close < .5);
    assert.ok(Number.isFinite(clear) && clear >= .5);
  }
});

test('同じ字が続いてどれが増えたか決まらない挿入は、続きのどこを指す赤字とも結ぶ', () => {
  const at = i => [10+10*i,10,20+10*i,20], chars = [...'33333'].map((c,i) => ({c,box:at(i),far:i===4?20:0}));
  const line = {box:[10,10,60,20],found:[10,10,60,20],dx:0,dy:0,status:'different',causes:[],chars,
    ranges:[[4,5]],reads:[{ok:true,text:'',same:'3'}],extra:[]};
  const tokens = [{box:line.box,line:0}], rows = [{box:line.box,blk:line.box}];
  const [c] = PC.verifiedChanges([{obox:line.box,nbox:line.box,oi:[0,1],nj:[0,1]}], [],
    {lines:[line],residual:[]}, {ot:tokens,nt:tokens,ol:rows,nl:rows}, chars.map(x => [x.c,x.box]));
  assert.equal(PC.onSettled([14,14,26,24],c.settled,c.spots),false);
});

test('字の横で止まる引き出し線の端を拾い、指示箇所の続き・書き込みの側・指示のある字の横は拾わない', () => {
  const w = 160, h = 60, at = (x, y) => y*w+x;
  const line = {box:[10,20,50,30],found:[10,20,50,30],dx:0,dy:0,status:'same',
    chars:[...'甲乙丙丁'].map((c,i) => ({c,box:[10+10*i,20,20+10*i,30]}))};
  const pen = (x0, x1) => { const m = new Uint8Array(w*h); for (let x = x0; x < x1; x++) for (let y = 24; y < 27; y++) m[at(x,y)] = 1; return m; };
  // 同じ線と字を90度ずつ回しても、同じように拾う
  const turn = b => [h-b[3],b[0],h-b[1],b[2]], low = new Uint8Array(w*h), side = new Uint8Array(w*h);
  for (let x = 52; x < 140; x++) for (let y = 33; y < 36; y++) { low[at(x,y)] = 1; side[x*h+h-1-y] = 1; }
  const T = {...line,vertical:true,box:turn(line.box),found:turn(line.box),chars:line.chars.map(c => ({...c,box:turn(c.box)}))};
  assert.equal(PC.strokeEnds(low, new Uint8Array(w*h), w, h, {lines:[line]}, []).length, 1);
  assert.equal(PC.strokeEnds(side, new Uint8Array(w*h), h, w, {lines:[T]}, []).length, 1);
  const ends = (rest, used = new Uint8Array(w*h), an = []) => PC.strokeEnds(rest, used, w, h, {lines:[line]}, an).map(i => i % w);
  assert.deepEqual(ends(pen(52,140)), [52]);                       // 丁の右脇で止まる
  assert.deepEqual(ends(pen(52,140), new Uint8Array(w*h), [{box:[31,21,39,28]}]), [52]);  // 左隣の丙に別の赤字があっても拾う
  assert.deepEqual(ends(pen(52,140), new Uint8Array(w*h), [{box:[55,20,62,22]}]), []);  // 線の端のすぐ隣に、同じ行の指示（細い取り消し線）がある
  assert.deepEqual(ends(pen(70,140)), []);                         // 字から離れている
  assert.deepEqual(ends(pen(52,66)), []);                          // 短い書き込み
  assert.deepEqual(ends(pen(52,140), new Uint8Array(w*h), [{box:[40,20,50,30]}]), []);   // 丁はほかの赤字が指している
  const used = new Uint8Array(w*h); for (let x = 40; x < 52; x++) used[at(x,25)] = 1;
  assert.deepEqual(ends(pen(52,140), used), []);                   // 使った赤の続き
  const note = pen(62,140); for (let y = 18; y < 32; y++) for (let x = 51; x < 53; x++) note[at(x,y)] = 1;
  assert.deepEqual(ends(note), []);                                // 端の近くにほかの赤（書き込み）がある
});

test('赤の下で見分けられない2字違いの読みは言い切らず、見える所で違えば言い切る', () => {
  // 紙は「甲丁甲」、成果物は「乙甲」。乙と丁は右上だけが違う。右上が赤に隠れていれば「甲乙甲」とは言い切れない
  const w = 260, h = 60, size = 12, shapes = {
    甲: (i, j) => i < 6, 乙: (i, j) => j > 8, 丁: (i, j) => j > 8 || (i > 6 && j < 6), 丙: (i, j) => i > 3 && i < 8 };
  for (const [paper, hide, ok] of [['丁', true, false], ['乙', true, false], ['乙', false, true]]) {
    const render = new Uint8Array(w*h).fill(255), scan = render.slice(), zone = new Uint8Array(w*h);
    const glyph = (c, x, img = render) => {
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) if (shapes[c](i, j)) img[(20+j)*w+x+i] = 0;
      return {c, box: [x, 20, x+size, 20+size], size, adv: size/PC.S, font: 'A'};
    };
    const line = {chars: [...'丙丙乙甲'].map((c, i) => glyph(c, 40+14*i)), dx: 0, dy: 0};
    const book = {chars: [...'甲乙丙丁'].map((c, i) => glyph(c, 180+14*i)), dx: 0, dy: 0};
    [...'丙丙甲' + paper + '甲'].forEach((c, i) => glyph(c, 40+14*i, scan));
    if (hide) for (let j = 19; j < 27; j++) zone.fill(1, j*w+86, j*w+96);
    const read = PC.reader({w, h, scan, render, zone}, [line, book]);
    assert.equal(PC.decided(read, line, 2, 4, [...'甲乙甲'], .02), ok, paper + hide);
  }
});

test('細切れの取り消し線は、赤が隣の字へ途切れず続くときだけ、その先の変わった所に結ぶ', () => {
  // 「1[8],800」の8だけが変わり、線の最後の断片が右端の0の上にある。間の字のどれかに赤がなければ、別の指示とみなす
  const at = i => [10+12*i, 10, 22+12*i, 22], changed = at(1), mark = [60, 15, 66, 18];
  const settled = (gap, weak) => [0,2,3,4].map(i => ({box: at(i), v: false, red: i !== gap, weak: i === weak}));
  assert.equal(PC.onSettled(mark, settled(-1), [changed]), false);
  assert.equal(PC.onSettled(mark, settled(-1, 3), [changed]), false);   // 途中に確かめられない字があってもたどる
  assert.equal(PC.onSettled(mark, settled(3), [changed]), true);
  assert.equal(PC.onSettled(mark, settled(-1, 4), [changed]), false);   // 確かめられない字だけにかかる赤字は外さない
  const part = {obox: changed}, parent = gap => ({parts: [part], settled: settled(gap), status: 'A'});
  for (const [gap, hit] of [[-1, 1], [3, 0]]) {
    const c = parent(gap), a = {box: mark, hit: [c]};
    PC.distributePaperHits({ch: [c], an: [a]});
    assert.equal(a.hit.length, hit);
  }
});
