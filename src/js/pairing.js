// 原稿のページが、成果物のどのページのどの範囲に当たるかを求める(ページの順番・数・大きさが違ってもよい)
//   手がかり: 画像の特徴点(ORB)の対応と、文字データの長い一致。位置の関係(拡大縮小・平行移動)がそろうものだけを数える
//   座標は pt(画像ファイルの原稿は、小さく描画した画像の画素を 60dpi とみなした値)
'use strict';
(function () {
  const VDPI = 60, PT = 72 / VDPI, VIS_TOL = 6 * PT;
  const area = b => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const inter = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  const diag = b => Math.hypot(b[2] - b[0], b[3] - b[1]);

  // 両方向の包含を測る。逆方向は仕上がり枠を原稿の座標に戻して判定する。
  function layoutFrame(T, paper, page, finish, minInside, allowMargin, physicalSize) {
    const mapped = PC.mapBox(T, paper), back = PC.mapBox(PC.invT(T), finish);
    const inside = inter(mapped, page) / Math.max(1, area(mapped));
    const finishInside = inter(back, paper) / Math.max(1, area(back));
    // 外接矩形の面積は傾くだけでも増える。仕上がりの四隅を原稿側に戻し、
    // 対応点の拾い幅を両枠に見込んだうえで、紙端までの余白があるかを測る。
    const edge = [back[0] - paper[0], back[1] - paper[1], paper[2] - back[2], paper[3] - back[3]];
    const tolerance = VIS_TOL / PC.scaleOf(T), clearance = 2 * tolerance;
    const inset = edge.every(gap => gap > clearance);
    // PDFの用紙寸法でも余白を裏づけられる場合は、片寄せ印刷や紙端に近い仕上がりも扱う。
    const larger = physicalSize && edge.slice(0, 2).some((gap, axis) =>
      paper[axis + 2] - paper[axis] - (finish[axis + 2] - finish[axis]) > Math.max(clearance, 2 * VIS_TOL) &&
      Math.max(gap, edge[axis + 2]) > clearance);
    const margin = allowMargin && finishInside >= 0.95 && (inset || larger);
    const crop = !margin && inside >= minInside && inter(mapped, page) < 0.75 * area(page)
      ? [Math.max(0, mapped[0]), Math.max(0, mapped[1]), Math.min(page[2], mapped[2]), Math.min(page[3], mapped[3])] : null;
    return { fits: margin || inside >= minInside, margin, crop, inside, finishInside };
  }

  const shrink = (img, w, h) => {
    const a = cv.matFromImageData(new ImageData(new Uint8ClampedArray(img.d), img.w, img.h)), b = new cv.Mat();
    cv.resize(a, b, new cv.Size(w, h), 0, 0, cv.INTER_AREA);
    const out = { w, h, d: new Uint8ClampedArray(b.data) }; a.delete(); b.delete();
    return out;
  };
  // 小さく描画した画像の特徴点(赤は白にしてから取る: 赤字が手がかりにならないように)
  function orbOf(img) {
    const g = PC.gray(img), r = PC.redMask(img);
    for (let i = 0; i < g.length; i++) if (r[i]) g[i] = 255;
    const m = PC.toMat(g, img.w, img.h), orb = new cv.ORB(3000, 1.2, 8, 15, 0, 2), kp = new cv.KeyPointVector(), des = new cv.Mat(), none = new cv.Mat();
    if (orb.setFastThreshold) orb.setFastThreshold(10);   // 薄い印刷・小さい画像でも特徴点が取れるように
    orb.detectAndCompute(m, none, kp, des);
    const pts = []; for (let k = 0; k < kp.size(); k++) { const p = kp.get(k).pt; pts.push([p.x * PT, p.y * PT]); }
    [m, orb, kp, none].forEach(o => o.delete());
    return { pts, des };
  }
  function visualPairs(a, b) {
    const P = [], Q = [];
    if (!a.des.rows || !b.des.rows) return { P, Q };
    const bf = new cv.BFMatcher(cv.NORM_HAMMING, false), mm = new cv.DMatchVectorVector();
    bf.knnMatch(a.des, b.des, mm, 2);
    for (let i = 0; i < mm.size(); i++) {
      const v = mm.get(i);
      if (v.size() === 2) { const x = v.get(0), y = v.get(1); if (x.distance < 0.8 * y.distance) { P.push(a.pts[x.queryIdx]); Q.push(b.pts[x.trainIdx]); } }
      v.delete();
    }
    bf.delete(); mm.delete();
    return { P, Q };
  }

  // 1つの組(原稿ページ a × 成果物ページ b)の対応: 当てはめた変換 T、手がかりの量、成果物での範囲
  //   画像の手がかりから求めた変換と文字の手がかりから求めた変換のうち、両方の手がかりをより多く説明するほうを使う
  function pairOf(a, b) {
    if (a.free) return pairFree(a, b);
    const pageB = [0, 0, b.w, b.h], dB = diag(pageB), dA = diag([0, 0, a.w, a.h]);
    const vis = visualPairs(a.orb, b.orb);
    const fv = vis.P.length >= 8 ? PC.fitSimilarity(vis.P, vis.Q, vis.P.map(() => 1), 5 * PT, { mode: 'sim' }) : null;
    const an = a.text && b.text ? PC.textAnchors(a.text.chars, b.text.chars, 6) : [];
    const aP = an.map(x => PC.center(a.text.chars[x.i].box)), aQ = an.map(x => PC.center(b.text.chars[x.j].box));
    const ft = an.length >= 2 ? PC.fitSimilarity(aP, aQ, an.map(x => x.n), 0.05 * dB, { mode: 'axis' }) : null;
    const nA = a.text ? a.text.chars.length : 0;
    const cover = xs => { if (!a.text) return 0; const c = new Uint8Array(nA); for (const x of xs) c.fill(1, x.i, x.i + x.n); return c.reduce((s, v) => s + v, 0); };
    const spread = (ks, points = vis.P, frame = dA) => ks.length ? diag(PC.union(ks.map(k => [...points[k], ...points[k]]))) / frame : 0;
    // 画像の手がかりは、原稿のページを10×10に分けたます目のうち、手がかりのあるます目の数で数える
    // (同じ写真が両方にあるだけで、その写真の手がかりがページ全体の対応を決めてしまわないように)
    const paper = [0, 0, a.w, a.h];
    const cells = (ks, points = vis.P, frame = paper) => {
      const [x0, y0, x1, y1] = frame;
      return new Set(ks.map(k => Math.min(9, Math.floor((points[k][0] - x0) / (x1 - x0) * 10)) * 10
        + Math.min(9, Math.floor((points[k][1] - y0) / (y1 - y0) * 10)))).size;
    };
    const evalT = (T, how) => {
      const errV = k => { const p = PC.applyT(T, ...vis.P[k]); return Math.hypot(p[0] - vis.Q[k][0], p[1] - vis.Q[k][1]); };
      const errA = k => { const p = PC.applyT(T, ...aP[k]); return Math.hypot(p[0] - aQ[k][0], p[1] - aQ[k][1]); };
      const vIn = vis.P.map((_, k) => k).filter(k => errV(k) < VIS_TOL), loose = an.filter((_, k) => errA(k) < 0.06 * dB);
      const txt = cover(loose);
      return { T, how, vIn, loose, txt, score: txt + 15 * cells(vIn) };
    };
    const cands = [];
    if (fv && fv.inl.length >= 12) cands.push(evalT(fv.T, 'image'));
    if (ft && ft.score >= 12) cands.push(evalT(ft.T, 'text'));
    if (!cands.length) return null;
    const best = cands.reduce((x, y) => (y.score > x.score ? y : x));
    // 対応とみなす条件: 画像の手がかりがページの広い範囲で30以上そろう、または原稿の文字の4割以上(30字以上、3か所以上)が成果物の対応する位置にある
    //   (指示の書き込み1文だけが成果物の見出しと同じ、といった組を対応とみなさないように)。PDFどうしで2倍を超える拡大縮小はない
    const finish = b.trim || pageB;
    const frame = layoutFrame(best.T, paper, pageB, finish, nA >= 20 ? 0.9 : 0.7, a.paper, !a.image);
    const layoutPoints = frame.margin ? best.vIn.filter(k => {
      const [x, y] = vis.Q[k];
      return x >= finish[0] && x <= finish[2] && y >= finish[1] && y <= finish[3];
    }) : best.vIn;
    const across = frame.margin ? spread(layoutPoints, vis.Q, diag(finish)) : spread(layoutPoints);
    const coveredCells = frame.margin ? cells(layoutPoints, vis.Q, finish) : cells(layoutPoints);
    const okV = layoutPoints.length >= 30 && across >= 0.25 && coveredCells >= 6, okT = best.txt >= 30 && best.txt >= 0.4 * nA && best.loose.length >= 3;
    if (!(okV || okT) || (!a.image && !frame.margin && (PC.scaleOf(best.T) < 0.5 || PC.scaleOf(best.T) > 2))) return null;
    const { T, vIn, loose } = best;
    // 原稿で手がかりのある範囲(手がかりを含む画像は画像全体) → 成果物での範囲
    const pts = [...vIn.map(k => vis.P[k]), ...loose.flatMap(x => a.text.chars.slice(x.i, x.i + x.n).map(c => PC.center(c.box)))];
    let src = PC.union(pts.map(p => [p[0], p[1], p[0], p[1]]));
    for (const ib of a.images || []) if (vIn.filter(k => vis.P[k][0] >= ib[0] && vis.P[k][0] <= ib[2] && vis.P[k][1] >= ib[1] && vis.P[k][1] <= ib[3]).length >= 5) src = PC.union([src, ib]);
    const m = 0.02 * dA, srcE = [src[0] - m, src[1] - m, src[2] + m, src[3] + m];
    const reg = PC.mapBox(T, srcE), region = [Math.max(0, reg[0]), Math.max(0, reg[1]), Math.min(b.w, reg[2]), Math.min(b.h, reg[3])];
    if (area(region) < 0.03 * area(pageB)) return null;
    // 用紙と仕上がりがどちらかの方向で収まり、内容の位置もそろうか
    const { inside, finishInside } = frame, s = PC.scaleOf(T);
    //   文字データのある原稿: 原稿の文字の半分以上が、ほぼ同じ位置(ページの対角の1.2%以内)にある、または見た目の手がかりが100以上そろう
    //   (赤字で文章が送られたページは、文字の位置がずれるため)
    //   スキャン(文字データなし): 画像の手がかりが40以上そろう(文章が動いたページは、手がかりがページの一部に偏り、
    //   変換も少しずれるため、広がり・はみ出しは緩めに見る。細かな位置合わせはスキャンの照合でやり直す)
    const tightChars = () => {
      const ok = new Uint8Array(nA);
      for (const x of an) for (let t = 0; t < x.n; t++) {
        if (ok[x.i + t]) continue;
        const p = PC.applyT(T, ...PC.center(a.text.chars[x.i + t].box)), q = PC.center(b.text.chars[x.j + t].box);
        if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.012 * dB) ok[x.i + t] = 1;
      }
      return ok.reduce((n, v) => n + v, 0);
    };
    const same = nA >= 20 ? frame.fits && (a.image || Math.abs(s - 1) < 0.06) && Math.abs(PC.aspectOf(T) - 1) < 0.05 && (tightChars() >= 0.5 * nA || (vIn.length >= 100 && spread(vIn) >= 0.3))
      : frame.fits && (a.image || frame.margin || Math.abs(s - 1) < 0.1) && layoutPoints.length >= 40;
    const Tt = cands.find(c => c.how === 'text'), Tv = cands.find(c => c.how === 'image');
    if (window.__pcDebug) (PC._pairDbg = PC._pairDbg || []).push({ vis: vIn.length, nv: vis.P.length, spread: +spread(vIn).toFixed(2), s: +s.toFixed(3), inside: +inside.toFixed(2), finishInside: +finishInside.toFixed(2), margin: frame.margin, nA, tight: nA ? tightChars() : 0, how: best.how, same });
    return {
      T, how: best.how, score: best.score, vis: vIn.length, txt: best.txt, region, src: srcE, same,
      Tt: Tt && Tt.txt >= 0.4 * nA ? Tt.T : null, Tv: Tv && Tv.vIn.length >= 30 ? Tv.T : null,
      crop: same ? (frame.margin ? b.trim : frame.crop) : null, margin: same && frame.margin,
      finishOnPaper: same && frame.margin ? PC.mapBox(PC.invT(T), finish) : null,
    };
  }

  // 位置の手がかりがない原稿(Excel・Word・テキストなどのデータファイル)の対応:
  //   原稿の文字のまとまり(2字以上)が、成果物のページの文字にそのまま含まれる量で決める。成果物での範囲は、含まれていた所を囲む範囲
  //   (数字の桁区切りの「,」は、あってもなくても同じとみなす)
  const keyStr = (cs, loose) => {
    let s = ''; const at = [];
    cs.forEach((c, j) => { if (loose && (c.k === ',' || c.k === '，') && /\d/.test((cs[j - 1] || {}).k || '') && /\d/.test((cs[j + 1] || {}).k || '')) return; s += c.k; at.push(j); });
    return { s, at };
  };
  PC.keyStr = keyStr;
  //   原稿のまとまり(行・段落)の字が、成果物の字の並び K にどれだけ含まれるか: 4字ずつの並び(4-gram)で数える
  //   (一字一句そのままでなくてよい。直しの入ったまとまりも、直しの前後の並びで見つかる: 直しの多いページを対応から取りこぼさないため)
  //   返り値: { n: 含まれていた字の数, at: [[K での位置, 字数]] }。4字より短いまとまりは、そのまま含まれるかで見る
  const G = 4;
  PC.gramIndex = K => { const m = new Map(); for (let i = 0; i + G <= K.length; i++) { const g = K.slice(i, i + G); if (!m.has(g)) m.set(g, i); } return m; };
  PC.gramHit = (k, K, idx) => {
    if (k.length < G) { const p = K.indexOf(k); return { n: p < 0 ? 0 : k.length, at: p < 0 ? [] : [[p, k.length]] }; }
    const cov = new Uint8Array(k.length), at = [];
    for (let i = 0; i + G <= k.length; i++) { const p = idx.get(k.slice(i, i + G)); if (p !== undefined) { cov.fill(1, i, i + G); at.push([p, G]); } }
    let n = 0; for (const v of cov) n += v;
    return { n, at };
  };
  //   原稿の1ページ(表・文章)が成果物の何ページかに分かれて載ることや、支給された表の一部の行だけが載ることがあるため、
  //   まとまり(表の行・段落)の半分以上の字がそのまま含まれる所が2つ以上(まとまりが1つだけの原稿は1つ)あるページを候補にする
  //   (どのまとまりをどのページで照合するかは、照合のときに決める: PC.splitFree)
  function pairFree(a, b) {
    if (!b.text) return null;
    const B = b.kfree || (b.kfree = keyStr(b.text.chars, true)), idx = b.kidx || (b.kidx = PC.gramIndex(B.s)), byIt = new Map();
    a.text.chars.forEach(c => { if (!byIt.has(c.it)) byIt.set(c.it, []); byIt.get(c.it).push(c); });
    let all = 0, hit = 0; const boxes = [], found = new Set(), kh = new Map();
    for (const [it, cs] of byIt) {
      const k = keyStr(cs, true).s;
      if ([...k].length < 2) continue;
      all += k.length;
      const h = PC.gramHit(k, B.s, idx);
      if (!h.n) continue;
      hit += h.n; kh.set(it, h.n);
      //   範囲には、字の半分以上が含まれていたまとまりの所だけを入れる(よくある言い回しが離れた所で合っただけのものは入れない)
      if (h.n >= 0.5 * k.length) { found.add(it); for (const [p, n] of h.at) boxes.push(PC.union(B.at.slice(p, p + n).map(j => b.text.chars[j].box))); }
    }
    const blocks = a.blocks || [[0, a.text.chars.length]];
    const strong = blocks.filter(([s, e]) => {
      const its = new Set(); for (let i = s; i < e; i++) its.add(a.text.chars[i].it);
      let n = 0, h = 0; for (const it of its) { const k = keyStr(byIt.get(it), true).s.length; n += k; h += kh.get(it) || 0; }
      return n >= 2 && h >= 0.5 * n;
    }).length;
    if (hit < 8 || strong < Math.min(2, blocks.length) || !boxes.length) return null;
    const u = PC.union(boxes), m = 0.02 * diag([0, 0, b.w, b.h]);
    return { T: null, free: true, how: 'text', score: hit, vis: 0, txt: hit, all, found, region: [Math.max(0, u[0] - m), Math.max(0, u[1] - m), Math.min(b.w, u[2] + m), Math.min(b.h, u[3] + m)], src: [0, 0, a.w, a.h], same: false, crop: null, Tt: null, Tv: null };
  }

  // 手がかりを集める: 原稿は src(PC.markSource)、成果物は newDoc
  async function cluesOf(get, n, step) {
    const out = [];
    for (let k = 0; k < n; k++) { out.push(await get(k)); if (step) step(k); await PC.tick(); }
    return out;
  }

  // 返り値: 原稿のページごとに { q: 成果物のページ番号(なければ -1), T, region, same, crop, score, how }
  //   name: 知らせに出す原稿の呼び名(旧版のページの対応を調べるときは「旧版」)。進み具合(0〜1)は、段階ごとの見込みの時間(PC.COST)で割り振る
  PC.pairPages = async (src, newDoc, progress = () => {}, name = '原稿') => {
    const C = PC.COST, wN = C.pairNew, wS = p => { const it = src.page(p); return it.virt ? C.pairSrc.data : it.doc ? C.pairSrc.annot : C.pairSrc.scan; };
    const wM = C.pairMatch * newDoc.numPages, nS = src.numPages, cumS = [0];
    for (let p = 0; p < nS; p++) cumS.push(cumS[p] + wS(p));
    const tot = wN * newDoc.numPages + cumS[nS] + wM * nS;
    //   ページごとに、PDFの読み込み部品が展開した画像などを手放す(メモリを抑える。字の形はそのまま使う)
    const relax = async d => { if (d && d.cleanup) { try { await d.cleanup(true); } catch (e) { /* 描いている途中なら次の機会に */ } } };
    const N = await cluesOf(async q => {
      const img = await PC.renderPage(newDoc, q, VDPI, false), t = await PC.pageText(newDoc, q);
      await relax(newDoc);
      return { w: t.w, h: t.h, orb: orbOf(img), text: t.chars.length ? t : null, trim: PC.trimOf(t) };
    }, newDoc.numPages, k => progress(`成果物 ${k + 1}/${newDoc.numPages} ページの特徴を読み取り`, wN * (k + 1) / tot));
    const M = await cluesOf(async p => {
      const it = src.page(p);
      if (it.virt) { const t = it.virt.text; return { w: t.w, h: t.h, orb: null, text: t, blocks: it.virt.blocks, image: false, images: [], free: true }; }
      if (it.doc) {
        const img = await PC.renderPage(it.doc, it.i, VDPI, false), t = await PC.pageText(it.doc, it.i), images = await PC.imageBoxes(it.doc, it.i);
        await relax(it.doc);
        return { w: t.w, h: t.h, orb: orbOf(img), text: t.chars.length ? t : null, image: false, paper: name === '原稿' && !t.chars.length && PC.hasPaperImage(images, t.w * t.h), images };
      }
      const { img } = await src.image(p), k = 1000 / Math.max(img.w, img.h), small = shrink(img, Math.round(img.w * k), Math.round(img.h * k));
      return { w: small.w * PT, h: small.h * PT, orb: orbOf(small), text: null, image: true, paper: true };
    }, src.numPages, k => progress(`${name} ${k + 1}/${src.numPages} ページの特徴を読み取り`, (wN * newDoc.numPages + cumS[k + 1]) / tot));
    // 候補: ページの数が同じなら、まず同じ番号どうし(同じレイアウトと確かめられれば、ほかとは比べない)
    const cand = [], done = new Set();
    if (src.numPages === newDoc.numPages) for (let p = 0; p < src.numPages; p++) { const r = pairOf(M[p], N[p]); if (r && r.same && !r.margin) { cand.push({ p, q: p, ...r }); done.add(p); } }
    for (let p = 0; p < src.numPages; p++) {
      if (done.has(p)) continue;
      for (let q = 0; q < newDoc.numPages; q++) { const r = pairOf(M[p], N[q]); if (r) cand.push({ p, q, ...r }); }
      progress(`ページの対応を調べています（${name} ${p + 1}/${src.numPages}）`, (wN * newDoc.numPages + cumS[nS] + wM * (p + 1)) / tot);
      await PC.tick();
    }
    // 手がかりの多い組から決める。同じ成果物ページで範囲が重なる組は、あとのほうを捨てる
    //   (似た原稿が何ページもあるとき、隣の原稿ページがすでにどれかの成果物ページに決まっているものを少し優先する)
    const res = Array.from({ length: src.numPages }, () => ({ q: -1 }));
    const clash = (x, y) => x.q === y.q && inter(x.region, y.region) >= 0.5 * Math.min(area(x.region), area(y.region));
    // 離れた位置に異なる仕上がりが二つ入る画像は、一枚を一ページとして照合できない。
    const imposed = new Set();
    const sheets = new Map();
    for (const c of cand) {
      if (!c.finishOnPaper) continue;
      if (!sheets.has(c.p)) sheets.set(c.p, []);
      const samePaper = sheets.get(c.p);
      if (samePaper.some(d => d.q !== c.q && inter(d.finishOnPaper, c.finishOnPaper) === 0)) imposed.add(c.p);
      samePaper.push(c);
    }
    const left = cand.filter(c => !imposed.has(c.p));
    while (left.length) {
      const near = c => res.some((r, p) => r.q >= 0 && Math.abs(p - c.p) === 1) ? 1.1 : 1;
      left.sort((x, y) => y.score * near(y) - x.score * near(x) || x.p - y.p || x.q - y.q);
      const c = left.shift();
      if (res[c.p].q >= 0 || (!c.free && res.some(r => r.q >= 0 && !r.free && clash(r, c)))) continue;
      res[c.p] = c;
    }
    // 位置の手がかりがない原稿: 候補のページ全部(手がかりの多い順)を持たせる
    res.forEach((r, p) => {
      if (!r.free) return;
      r.qs = cand.filter(c => c.p === p).sort((x, y) => y.score - x.score || x.q - y.q).map(c => ({ q: c.q, score: c.score, region: c.region }));
    });
    [...M, ...N].forEach(x => { if (x.orb) x.orb.des.delete(); });
    return res.map((r, p) => r.q < 0 ? { ...r, imposed: imposed.has(p), noSourceText: !M[p].text } : { q: r.q, noSourceText: !M[p].text, margin: r.margin, paper: [M[p].w, M[p].h], T: r.T, Tt: r.Tt, Tv: r.Tv, region: r.region, src: r.src, same: r.same, crop: r.crop, score: r.score, how: r.how, vis: r.vis, txt: r.txt, free: !!r.free, qs: r.qs || null });
  };
})();
