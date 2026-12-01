// 紙面の文字の構造: ページの字(PC.pageText)を、語 → 行 → 区切り(段・欄)に組み立てる共通の部品
//   照合の部品ごとに「同じ行か」「語の切れ目か」を決め打ちの目安で推し量らないよう、ここで1回だけ決め、どの照合も同じ語を使う
//   決め方(確かな情報を先に使う):
//   ・語: PDFの文字列の中の空白の字(と全角の空白)で切る。別の文字列とは、同じ行で、前の文字列の送り幅の終わりにすき間なく続く
//     (字の大きさの 0.1 以下。書体・色を変えた所で文字列が分かれただけのもの)ときだけつなぐ。それ以外(目に見えるすき間)は切る。
//     文字列どうしの間に置かれた空白だけの文字列は、目に見える空きがなければ切れ目にしない(幅のない空白)
//   ・行: PDFに書かれた基準線(字が並ぶ線)の高さが、字の大きさの 0.2 以内のもの(上付き・下付きは字の大きさの 0.3 ほどずれるので別の行)
//   ・区切り(欄): 同じ行で、語の間が字の大きさ以上空く所(表の列・段の間・タブ。語の間の空白は字の大きさの 0.25〜0.5 ほど)
//   長さは字の大きさ(em)を単位にした組版の決まりで決め、1つのファイルの寸法には合わせない
//   返り値: { toks: [{ t: 照合用の字(PC.fold 済み・空白なし), raw, cs: 字の番号, box(字の枠を合わせた範囲), bl, size, vert, line, field, x0, x1 }], lines: [[語の番号(左から)]] }
'use strict';
(function () {
  const JOIN = 0.1, SAME = 0.2, FIELD = 1.0;
  PC.textLayout = B => {
    const toks = [], C = B.chars, I = B.items;
    let cur = null;
    const flush = () => {
      if (!cur) return;
      cur.raw = cur.cs.map(j => C[j].c).join(''); cur.t = cur.cs.map(j => C[j].k).join(''); cur.box = PC.union(cur.cs.map(j => C[j].box));
      cur.x0 = cur.box[0]; cur.x1 = cur.box[2]; toks.push(cur); cur = null;
    };
    C.forEach((c, j) => {
      const it = I[c.it] || {}, p = j ? C[j - 1] : null;
      let brk = !cur;
      if (!brk && p.it === c.it) brk = c.sp || c.brk;   // 文字列の中の空白の字
      else if (!brk) {
        //   文字列どうしの間: 目に見える空き(送り幅の終わりと次の始まりの間)があるかだけで決める。間に置かれた空白だけの文字列は、
        //   幅がなければ切れ目にしない(実データで、品番の頭「AAA-」と数字の文字列の間に、幅のない空白が入っていた)
        const ip = I[p.it] || {}, z = Math.max(1, Math.min(it.size || 1, ip.size || 1));
        const same = it.bl != null && ip.bl != null && Math.abs(it.bl - ip.bl) <= SAME * z, gap = it.box && ip.box ? it.box[0] - ip.box[2] : Infinity;
        brk = !(same && gap <= JOIN * z && gap >= -0.5 * z);
      }
      if (brk) { flush(); cur = { cs: [], bl: it.bl, size: it.size || 1, vert: !!it.vert }; }
      cur.cs.push(j);
    });
    flush();
    //   行: 基準線の高さでまとめる(縦組み・回転した文字列の語は、それぞれ1行)
    const hz = toks.map((t, k) => k).filter(k => toks[k].bl != null).sort((a, b) => toks[a].bl - toks[b].bl), lines = [];
    let ln = null;
    for (const k of hz) {
      const t = toks[k];
      if (ln && Math.abs(t.bl - ln.bl) <= SAME * Math.min(t.size, ln.size)) ln.ks.push(k);
      else { ln = { bl: t.bl, size: t.size, ks: [k] }; lines.push(ln); }
    }
    toks.forEach((t, k) => { if (t.bl == null) lines.push({ bl: null, size: t.size, ks: [k] }); });
    //   区切り(欄): 行の中で、語の間が字の大きさ以上空く所
    let fid = 0;
    const out = lines.map((L, li) => {
      const ks = L.ks.sort((a, b) => toks[a].x0 - toks[b].x0);
      ks.forEach((k, i) => {
        const t = toks[k], q = i ? toks[ks[i - 1]] : null;
        if (!q || t.x0 - q.x1 >= FIELD * Math.max(t.size, q.size)) fid++;
        t.line = li; t.field = fid; t.pos = i;
      });
      return ks;
    });
    return { toks, lines: out };
  };

  // ---- 読む順: ページの字(PC.pageText の chars)を、PDFの中に書かれた順によらず、字の位置から並べ直す ----
  //   PDFの中の字の順(書き出したソフトが書いた順)は、読む順とは限らない(1字ずつ・まとまりごとにばらばらの順で書かれることがある)。
  //   照合の部品は、字の並びを読む順として使う(段落の切れ目・語の切れ目・原稿の文の探し方・差し込みの値の探し方)ので、ここで1回だけ組み立てる:
  //   ・行: 横組みは基準線(PDFに書かれた確かな位置。字の大きさの SAME 以内)、縦組みは字の列の中心(同じく)でまとめ、行の中は字の並ぶ向きに並べる。
  //     字の間が字の大きさ以上(FIELD)空く所は別のかけら(段の間・別に置いた欄)。ただし、PDFの中で続けて書かれた字(書いた順でとなり)は、空きに
  //     よらずつなぐ(表の1行を欄ごとに続けて書いたもの。書き出したソフトが同じ行として書いた。段組みの段は、ふつう段ごとに書かれるので、
  //     左の段の行と右の段の行が書いた順でとなりになることはない)
  //   ・PDFの中の書いた順は、書き出したソフトの意図(どこまでが1つの欄・段か、どの順に読むか)を表す確かな情報なので、使える所では使う。
  //     書いた順が使えるか: 位置で決めた段落の中の行の組(下の「次の行」の組)のうち、あとの行が、書いた順(かけらの字のいちばん早い順番)で
  //     前の行の3つ以内あとに書かれている割合。段落の行は、書いた順が読む順のPDFでは続けて書かれる(デザインの上で枠が散らばっていても、
  //     枠の中の行は続けて書かれる)ので、この割合はほぼ1になる。書いた順がでたらめなら、たまたま3つ以内に入る割合(3 ÷ (かけらの数 − 1))ほどに
  //     なる。組が5つ以上あって、この割合が、でたらめなときの割合と1の中間に満たないページは、書いた順がばらばらとみなす。行の中で左右にとなり合う
  //     字が、書いた順でもとなり合っている割合(書いた順に書かれていれば ほぼ1、1字ずつばらばらなら ほぼ0)が中間(0.5)に満たないページ(字の組が
  //     20以上)も同じ(段落の行の組が少ないページでも見分けられるように)。書いた順がばらばらのページは、位置だけで読む:
  //     同じ基準線の上のかけらは1つの行として字の並ぶ向きに読み(表の行・名刺の「T　電話番号」。表の欄と段組みの段は位置だけでは見分けられないので、
  //     行として読む)、段落は上から(同じ高さなら左から)並べる。書いた順が使えるページは、かけらをつながず、段落どうしの順は書いた順にする
  //     (見開きの左右のページ・段の間が狭い索引でも、段ごとに書かれた順で読む)
  //   ・上付き・下付きの小さな字(字の大きさが SUP 倍以下)は、上下が重なる行(字の高さの3割以上)に入れる(注記の番号など。行の中の字として読む)
  //   ・段落: かけら L の次の行は、L の下(字の大きさの STEP 以上下がる)で、間が字の大きさの NEXT 未満、左右が重なり(字1つ分の余裕)、字の大きさが
  //     近い(SUP 倍から 1/SUP 倍)かけらのうち、いちばん近いもの(互いにいちばん近いときだけ。縦組みは左の列)。PC.blocksOf の「次の行」と同じ決まりを、
  //     書いた順でなく位置の上で使う
  //   ・段落どうしの順は、PDFの中で書かれた順(段落の字のいちばん早い順番)。デザインの上で別々に置かれたまとまりの順は、位置だけでは決まらない
  //     (表の欄と段組みの段を見分けられない)ため、書き出したソフトの順を使う
  //   字の前の空き(sp・brk)は、PDFの中の前の字が並べ直したあとも前の字なら、そのまま使う。そうでなければ、同じ行の中では字の間の空き
  //   (字の大きさの JOIN を超えれば sp、FIELD 以上なら brk)、かけらの頭では、前と別の段落なら brk
  //   返り値: T(chars を並べ直したもの。並べ直す必要がなければそのまま)。chars に rline(行のかけらの番号)・rpara(段落の番号)を付ける
  const NEXT = 1.5, STEP = 0.3, SUP = 0.8;
  PC.readingOrder = T => {
    const C = T.chars, I = T.items, n = C.length;
    if (!n) return T;
    const itm = j => I[C[j].it] || {}, sz = j => itm(j).size || 1;
    const H = [], V = [], R = [];
    for (let j = 0; j < n; j++) { const it = itm(j); (it.vert ? V : it.bl != null ? H : R).push(j); }
    const segs = [], rowOf = [];   // rowOf: かけらの基準線(縦組みは字の列)の組の番号
    let row = 0;
    //   行のかけら: along(字の並ぶ向きの始まり・終わり)、key(行の位置)で並べ、まとめて切る
    const lineUp = (idx, key, a0, a1) => {
      const ord = idx.slice().sort((p, q) => key(p) - key(q));
      const groups = []; let g = null;
      for (const j of ord) {
        if (g && Math.abs(key(j) - g.k) <= SAME * Math.min(sz(j), g.z)) { g.js.push(j); continue; }
        g = { k: key(j), z: sz(j), js: [j] }; groups.push(g);
      }
      for (const G of groups) {
        const gid = ++row, js = G.js.sort((p, q) => a0(p) - a0(q) || p - q);
        let cur = [js[0]];
        for (let t = 1; t < js.length; t++) {
          const p = js[t - 1], q = js[t], z = Math.max(sz(p), sz(q)), gap = a0(q) - a1(p);
          if (gap >= FIELD * z && Math.abs(p - q) !== 1) { segs.push(cur); rowOf.push(gid); cur = []; }
          cur.push(q);
        }
        segs.push(cur); rowOf.push(gid);
      }
    };
    lineUp(H, j => itm(j).bl, j => C[j].box[0], j => C[j].box[2]);
    lineUp(V, j => (C[j].box[0] + C[j].box[2]) / 2, j => C[j].box[1], j => C[j].box[3]);
    //   回転した字は、文字列ごとに書いた順のまま
    const rot = new Map(); for (const j of R) { const k = C[j].it; if (!rot.has(k)) rot.set(k, []); rot.get(k).push(j); }
    for (const js of rot.values()) { segs.push(js); rowOf.push(++row); }
    const S = segs.map((js, id) => {
      const b = PC.union(js.map(j => C[j].box)), zs = js.map(sz).sort((p, q) => p - q);
      return { id, js, b, z: zs[zs.length >> 1], o: itm(js[0]).vert ? 'v' : itm(js[0]).bl != null ? 'h' : 'r', first: Math.min(...js), row: rowOf[id] };
    });
    //   次の行か(PC.blocksOf の「次の行」と同じ決まり。下の段落の組み立てにも使う)
    const nextOf = (a, c) => {
      if (a.o !== c.o || a.o === 'r' || c.z < SUP * a.z || c.z > a.z / SUP) return false;
      const z = Math.max(a.z, c.z);
      if (a.o === 'h') return c.b[1] >= a.b[1] + STEP * z && c.b[1] - a.b[3] < NEXT * z && c.b[0] < a.b[2] + z && c.b[2] > a.b[0] - z;
      return c.b[2] <= a.b[2] - STEP * z && a.b[0] - c.b[2] < NEXT * z && c.b[1] < a.b[3] + z && c.b[3] > a.b[1] - z;
    };
    //   段落の「次の行」の組(互いにいちばん近いものだけ)。xs: 使うかけら
    const dist = (a, c) => (a.o === 'h' ? c.b[1] - a.b[1] : a.b[2] - c.b[2]) * 1000 + (a.o === 'h' ? Math.abs(c.b[0] - a.b[0]) : Math.abs(c.b[1] - a.b[1]));
    const links = xs => {
      const nxt = new Map(), prv = new Map();
      for (const a of xs) { let best = null; for (const c of xs) if (c !== a && nextOf(a, c) && (!best || dist(a, c) < dist(a, best))) best = c; if (best) nxt.set(a, best); }
      for (const [a, c] of nxt) { const cur = prv.get(c); if (!cur || dist(a, c) < dist(cur, c)) prv.set(c, a); }
      return { nxt, prv, pairs: [...nxt].filter(([a, c]) => prv.get(c) === a) };
    };
    //   書いた順が使えるか: 段落の中の行の組のうち、あとの行が書いた順で前の行の3つ以内あとに書かれている割合が、でたらめな順のときの割合と1の中間以上
    const rank = new Map(S.slice().sort((a, c) => a.first - c.first).map((s, r) => [s, r]));
    const L0 = links(S).pairs, follow = L0.filter(([a, c]) => { const d = rank.get(c) - rank.get(a); return d > 0 && d <= 3; }).length;
    let adj = 0, cp = 0; for (const x of S) for (let t = 1; t < x.js.length; t++) { cp++; if (Math.abs(x.js[t] - x.js[t - 1]) === 1) adj++; }
    const chance = Math.min(1, 3 / Math.max(1, S.length - 1));
    const ordered = (L0.length < 5 || follow >= (1 + chance) / 2 * L0.length) && (cp < 20 || adj >= 0.5 * cp);
    //   書いた順がばらばらのページ: 同じ基準線の上で、字の並ぶ向きにとなり合うかけらをつなぐ(かけらは基準線の組ごとに、並ぶ向きの順に作ってある)
    const live = S.map(() => true);
    if (!ordered) for (let t = 1; t < S.length; t++) {
      let a = t - 1; while (a >= 0 && !live[a]) a--;
      const A = a >= 0 ? S[a] : null, B = S[t];
      if (!A || A.o === 'r' || A.o !== B.o || A.row !== B.row) continue;
      A.js = A.js.concat(B.js); A.b = PC.union([A.b, B.b]); A.first = Math.min(A.first, B.first); live[t] = false;
    }
    //   上付き・下付き: 小さな字のかけらを、上下が重なる大きな字の行に入れる(横組みだけ)
    for (const s of S) {
      if (s.o !== 'h' || !live[s.id]) continue;
      let best = null, bo = 0;
      for (const m of S) {
        if (m === s || !live[m.id] || m.o !== 'h' || s.z > SUP * m.z) continue;
        const ov = Math.min(s.b[3], m.b[3]) - Math.max(s.b[1], m.b[1]);
        if (ov < 0.3 * (s.b[3] - s.b[1]) || s.b[0] < m.b[0] - m.z || s.b[2] > m.b[2] + m.z) continue;
        if (ov > bo) { bo = ov; best = m; }
      }
      if (best) { best.js = best.js.concat(s.js).sort((p, q) => C[p].box[0] - C[q].box[0] || p - q); best.b = PC.union([best.b, s.b]); best.first = Math.min(best.first, s.first); live[s.id] = false; }
    }
    const L = S.filter(s => live[s.id]);
    //   段落: 次の行(互いにいちばん近いものだけ)
    const { nxt, prv } = links(L), paras = [];
    for (const a of L) {
      if (prv.has(a) && nxt.get(prv.get(a)) === a) continue;   // 段落の頭ではない
      const P = []; let x = a, guard = 0;
      while (x && guard++ < L.length) { P.push(x); const y = nxt.get(x); x = y && prv.get(y) === x ? y : null; }
      paras.push(P);
    }
    //   段落どうしの順: 書いた順が使えるページは書いた順、ばらばらのページは上から(同じ高さなら左から)
    if (ordered) paras.sort((p, q) => Math.min(...p.map(s => s.first)) - Math.min(...q.map(s => s.first)));
    else paras.sort((p, q) => (p[0].b[1] - q[0].b[1]) || (p[0].b[0] - q[0].b[0]));
    //   並べ直した順と、字の前の空き
    const order = [], line = new Int32Array(n), para = new Int32Array(n), rowc = new Int32Array(n);
    paras.forEach((P, pi) => P.forEach(s => s.js.forEach(j => { order.push(j); line[j] = s.id; para[j] = pi; rowc[j] = s.row; })));
    const ro = { follow, pairs: L0.length, adj, charPairs: cp, ordered };   // 書いた順が使えるかの数(調べるとき・知らせに使う)
    if (order.length !== n) return { ...T, ro };   // (念のため: 数が合わなければ並べ直さない)
    if (order.every((j, t) => j === t)) { C.forEach((c, j) => { c.rline = line[j]; c.rpara = para[j]; }); return { ...T, ro }; }
    const out = order.map((j, t) => {
      const c = { ...C[j], rline: line[j], rpara: para[j] };
      const p = t ? order[t - 1] : -1;
      if (p === j - 1) return c;   // PDFの中でも前の字: 空きはそのまま
      if (p < 0) return { ...c, sp: false, brk: false };
      if (line[p] === line[j] || rowc[p] === rowc[j]) {   // 同じ行(同じかけら、または同じ基準線の上のかけら): 字の間の空き
        const it = itm(j), z = Math.max(sz(p), sz(j)), gap = it.vert ? C[j].box[1] - C[p].box[3] : C[j].box[0] - C[p].box[2];
        return { ...c, sp: gap > JOIN * z, brk: gap >= FIELD * z };
      }
      return { ...c, sp: false, brk: para[p] !== para[j] };
    });
    return { ...T, chars: out, ro };
  };
})();
