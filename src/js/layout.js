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
  const sameBaseline = (x, y, a, b) => Math.abs(x - y) <= SAME * Math.min(a, b);
  // PDFの基準線を先に使う。座標がない入力は、文字列の枠が行高の半分より近いかを見る。
  PC.sameTextLine = (a, b) => {
    if (a === b) return true;
    if (!!a.vert !== !!b.vert) return false;
    if (a.bl != null && b.bl != null) return sameBaseline(a.bl, b.bl, a.size, b.size);
    const i = a.vert ? 0 : 1;
    return Math.abs(a.box[i] + a.box[i + 2] - b.box[i] - b.box[i + 2]) / 2 < 0.5 * Math.min(a.size, b.size);
  };
  // 字の枠はインクに合わせて縮めることがある。別の文字列の間ではPDFの送り幅を使い、細い字を空白と取り違えない。
  PC.textFlow = (a, b, p, c) => {
    const same = PC.sameTextLine(a, b), i = b.vert ? 1 : 0, z = Math.min(a.size, b.size);
    const gap = a === b ? c.box[i] - p.box[i + 2] : b.box[i] - a.box[i + 2];
    const split = a !== b && (!same || gap > JOIN * z || gap < -0.5 * z);
    return { same, word: c.sp || c.brk || split, field: c.brk || same && gap >= FIELD * Math.max(a.size, b.size),
      gap, size: z };
  };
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
      const brk = !cur || PC.textFlow(I[p.it] || p, it, p, c).word;
      if (brk) { flush(); cur = { cs: [], bl: it.bl, size: it.size || 1, vert: !!it.vert }; }
      cur.cs.push(j);
    });
    flush();
    //   行: 基準線の高さでまとめる(縦組み・回転した文字列の語は、それぞれ1行)
    const hz = toks.map((t, k) => k).filter(k => toks[k].bl != null).sort((a, b) => toks[a].bl - toks[b].bl), lines = [];
    let ln = null;
    for (const k of hz) {
      const t = toks[k];
      if (ln && sameBaseline(t.bl, ln.bl, t.size, ln.size)) ln.ks.push(k);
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

  // ---- 読む順: ページの字(PC.pageText の chars)の読む順を決める。PDFの中の書いた順が使えるページはそのまま、ばらばらのページは字の位置から並べ直す ----
  //   PDFの中の字の順(書き出したソフトが書いた順)は、読む順とは限らない(1字ずつ・まとまりごとにばらばらの順で書かれることがある)。
  //   照合の部品は、字の並びを読む順として使う(段落の切れ目・語の切れ目・原稿の文の探し方・差し込みの値の探し方)ので、ここで1回だけ組み立てる:
  //   ・行: 横組みは基準線(PDFに書かれた確かな位置。字の大きさの SAME 以内)、縦組みは字の列の中心(同じく)でまとめ、行の中は字の並ぶ向きに並べる。
  //     行の字は、となりの字と重ならない(字詰めでわずかに重なるだけ)ので、同じ基準線でも、ほかの文字列の字と、字の並ぶ向きに重なりの合計が
  //     字の大きさ(小さいほう)の LAYER 倍を超えて重なる文字列は、別の行にする(行の上に重ねて置いた文字列: 書き込みの見本など)。
  //     字の間が字の大きさ以上(FIELD)空く所は別のかけら(段の間・別に置いた欄)。ただし、PDFの中で続けて書かれた字(書いた順でとなり)は、空きに
  //     よらずつなぐ(表の1行を欄ごとに続けて書いたもの。書き出したソフトが同じ行として書いた。段組みの段は、ふつう段ごとに書かれるので、
  //     左の段の行と右の段の行が書いた順でとなりになることはない)
  //   ・PDFの中の書いた順は、書き出したソフトの意図(どこまでが1つの欄・段か、どの順に読むか)を表す確かな情報なので、使える所では使う。
  //     書いた順が使えるか: 位置で決めた段落の中の行の組(下の「次の行」の組)のうち、あとの行が、書いた順(かけらの字のいちばん早い順番)で
  //     前の行の3つ以内あとに書かれている割合。段落の行は、書いた順が読む順のPDFでは続けて書かれる(デザインの上で枠が散らばっていても、
  //     枠の中の行は続けて書かれる)ので、この割合はほぼ1になる。書いた順がでたらめなら、たまたま3つ以内に入る割合(3 ÷ (かけらの数 − 1))ほどに
  //     なる。組が5つ以上あって、この割合が、でたらめなときの割合と1の中間に満たないページは、書いた順がばらばらとみなす。行の中で左右にとなり合う
  //     字が、書いた順でもとなり合っている割合(書いた順に書かれていれば ほぼ1、1字ずつばらばらなら ほぼ0)が中間(0.5)に満たないページ(字の組が
  //     20以上)も同じ(段落の行の組が少ないページでも見分けられるように)。
  //     書いた順が使えるページは、書いた順のまま読む(並べ直さない)。書いた順は、同じ文書の版を重ねて物を動かしても変わらない。位置で組み立てると、
  //     行の上に重ねて置いた字・詰めて置いた約物・散らばった書き込みなどで、順が崩れたり、旧版と成果物で配置が少し違うだけで順が変わったりした。
  //     書いた順がばらばらのページだけ、位置から読む順を組み立てる: 同じ基準線の上のかけらは1つの行として字の並ぶ向きに読み(表の行・名刺の
  //     「T　電話番号」。表の欄と段組みの段は位置だけでは見分けられないので、行として読む)、段落は上から(同じ高さなら左から)並べる
  //   ・上付き・下付きの小さな字(字の大きさが SUP 倍以下)は、上下が重なる行(字の高さの3割以上)に入れる(注記の番号など。行の中の字として読む)。
  //     行の字と重なる小さな字(上と同じ決まり。ルビ・行の上に重ねて置いた字)は入れない
  //   ・段落: かけら L の次の行は、L の下(字の大きさの STEP 以上下がる)で、間が字の大きさの NEXT 未満、左右が重なり(字1つ分の余裕)、字の大きさが
  //     近い(SUP 倍から 1/SUP 倍)かけらのうち、いちばん近いもの(互いにいちばん近いときだけ。縦組みは左の列)。PC.blocksOf の「次の行」と同じ決まりを、
  //     書いた順でなく位置の上で使う
  //   ・行の中の字の順: 1つの文字列の中は書いた順、別の文字列の字どうしは字の中心の位置の順
  //   字の前の空き(sp・brk)は、PDFの中の前の字が並べ直したあとも前の字なら、そのまま使う。そうでなければ、同じ行の中では字の間の空き
  //   (字の大きさの JOIN を超えれば sp、FIELD 以上なら brk)、かけらの頭では、前と別の段落なら brk
  //   返り値: T(chars を並べ直したもの。並べ直す必要がなければそのまま)。chars に rline(行のかけらの番号)・rpara(段落の番号)を付ける
  const NEXT = 1.5, STEP = 0.3, SUP = 0.8, LAYER = 0.8;
  PC.nextTextLine = (a, b, bounds, z, vert) => vert
    ? b[2] <= a[2] - STEP * z && a[0] - b[2] < NEXT * z && b[1] < bounds[3] + z && b[3] > bounds[1] - z
    : b[1] >= a[1] + STEP * z && b[1] - a[3] < NEXT * z && b[0] < bounds[2] + z && b[2] > bounds[0] - z;
  //   2つの字の集まりの、字の並ぶ向きの重なりの長さの合計(a0・a1: 字の並ぶ向きの始まり・終わり)
  const overlap = (A, B, a0, a1) => { let s = 0; for (const j of A) for (const i of B) { const o = Math.min(a1(j), a1(i)) - Math.max(a0(j), a0(i)); if (o > 0) s += o; } return s; };
  PC.readingOrder = T => {
    const C = T.chars, I = T.items, n = C.length;
    //   ページを 90°・270° 回して表示するページは、字の並ぶ線の高さ(bl)が表示の上の行の位置にならないので、書いた順のまま読む
    if (!n || (T.rotate || 0) % 180) return T;
    const itm = j => I[C[j].it] || {}, sz = j => itm(j).size || 1;
    //   行の中の字の順: 1つの文字列の中の字は書いた順(文字列は、書いた順に字の並ぶ向きへ置かれる。字詰めで前の字の枠に重ねて置いた約物も)。
    //   別の文字列の字どうしは、字の中心の位置の順(約物は字の枠の片側にだけ字があり、詰めて置くと枠の始まりの順が読む順と逆になるため)
    const lineOrder = (js, a0, a1) => {
      const by = new Map(); for (const j of js) { const k = C[j].it; if (!by.has(k)) by.set(k, []); by.get(k).push(j); }
      const qs = [...by.values()].map(q => q.sort((p, r) => p - r)), at = qs.map(() => 0), mid = j => (a0(j) + a1(j)) / 2, out = [];
      for (let t = 0; t < js.length; t++) {
        let b = -1;
        for (let u = 0; u < qs.length; u++) if (at[u] < qs[u].length && (b < 0 || mid(qs[u][at[u]]) < mid(qs[b][at[b]]) || (mid(qs[u][at[u]]) === mid(qs[b][at[b]]) && qs[u][at[u]] < qs[b][at[b]]))) b = u;
        out.push(qs[b][at[b]++]);
      }
      return out;
    };
    const H = [], V = [], R = [];
    for (let j = 0; j < n; j++) { const it = itm(j); (it.vert ? V : it.bl != null ? H : R).push(j); }
    const segs = [], rowOf = [];   // rowOf: かけらの基準線(縦組みは字の列)の組の番号
    let row = 0;
    //   行のかけら: along(字の並ぶ向きの始まり・終わり)、key(行の位置)で並べ、まとめて切る
    const lineUp = (idx, key, a0, a1) => {
      const ord = idx.slice().sort((p, q) => key(p) - key(q));
      const groups = []; let g = null;
      for (const j of ord) {
        if (g && sameBaseline(key(j), g.k, sz(j), g.z)) { g.js.push(j); continue; }
        g = { k: key(j), z: sz(j), js: [j] }; groups.push(g);
      }
      for (const G of groups) {
        //   同じ基準線でも、字が重なる文字列は同じ行にしない(行の字は、となりの字と重ならないか、字詰めでわずかに重なるだけ。重なるのは、
        //   行の上に重ねて置いた別の文字列: 書き込みの見本など)。文字列を書いた順に、字の重なりが LAYER 以下の重ね(層)に入れる
        const byIt = new Map();
        for (const j of G.js) { const k = C[j].it; if (!byIt.has(k)) byIt.set(k, []); byIt.get(k).push(j); }
        const layers = [];
        for (const js of [...byIt.values()].sort((p, q) => Math.min(...p) - Math.min(...q))) {
          const z = Math.min(...js.map(sz)), L = layers.find(L => overlap(js, L.js, a0, a1) <= LAYER * Math.min(z, L.z));
          if (L) { L.js.push(...js); L.z = Math.min(L.z, z); } else layers.push({ js: js.slice(), z });
        }
        for (const L of layers) {
          const gid = ++row, js = lineOrder(L.js, a0, a1);
          let cur = [js[0]];
          for (let t = 1; t < js.length; t++) {
            const p = js[t - 1], q = js[t], z = Math.max(sz(p), sz(q)), gap = a0(q) - a1(p);
            if (gap >= FIELD * z && Math.abs(p - q) !== 1) { segs.push(cur); rowOf.push(gid); cur = []; }
            cur.push(q);
          }
          segs.push(cur); rowOf.push(gid);
        }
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
      return PC.nextTextLine(a.b, c.b, a.b, z, a.o === 'v');
    };
    //   段落の「次の行」の組(互いにいちばん近いものだけ)。xs: 使うかけら
    //   候補は、上下(縦組みは左右)の位置で並べた中の、次の行になりうる範囲だけを見る(次の行は字の大きさが SUP 倍から 1/SUP 倍なので、
    //   上の行の字の大きさの 1/SUP 倍までの範囲。かけらの数の2乗の手間にならないように)。距離が同じなら xs の前のものを選ぶ
    const dist = (a, c) => (a.o === 'h' ? c.b[1] - a.b[1] : a.b[2] - c.b[2]) * 1000 + (a.o === 'h' ? Math.abs(c.b[0] - a.b[0]) : Math.abs(c.b[1] - a.b[1]));
    const lower = (A, v) => { let lo = 0, hi = A.length; while (lo < hi) { const m = (lo + hi) >> 1; if (A[m] < v) lo = m + 1; else hi = m; } return lo; };
    const links = xs => {
      const nxt = new Map(), prv = new Map(), at = new Map(xs.map((x, i) => [x, i]));
      const Hs = xs.filter(x => x.o === 'h').sort((a, c) => a.b[1] - c.b[1]), Ht = Hs.map(x => x.b[1]);
      const Vs = xs.filter(x => x.o === 'v').sort((a, c) => c.b[2] - a.b[2]), Vr = Vs.map(x => -x.b[2]);
      const better = (a, c, best) => !best || dist(a, c) < dist(a, best) || (dist(a, c) === dist(a, best) && at.get(c) < at.get(best));
      for (const a of xs) {
        let best = null; const zmax = a.z / SUP;
        if (a.o === 'h') { for (let t = lower(Ht, a.b[1] + STEP * a.z); t < Hs.length && Ht[t] < a.b[3] + NEXT * zmax; t++) { const c = Hs[t]; if (c !== a && nextOf(a, c) && better(a, c, best)) best = c; } }
        else if (a.o === 'v') { for (let t = lower(Vr, -(a.b[2] - STEP * a.z)); t < Vs.length && -Vr[t] > a.b[0] - NEXT * zmax; t++) { const c = Vs[t]; if (c !== a && nextOf(a, c) && better(a, c, best)) best = c; } }
        if (best) nxt.set(a, best);
      }
      for (const [a, c] of nxt) { const cur = prv.get(c); if (!cur || dist(a, c) < dist(cur, c) || (dist(a, c) === dist(cur, c) && at.get(a) < at.get(cur))) prv.set(c, a); }
      return { nxt, prv, pairs: [...nxt].filter(([a, c]) => prv.get(c) === a) };
    };
    //   書いた順が使えるか(2つの割合。どちらも、間に書かれた、字の大きさの違う字(ルビ・圏点・割注など。SUP 倍未満か 1/SUP 倍を超える字)は数えない):
    //   ・段落の中の行の組のうち、あとの行が書いた順で前の行の3つ以内あとに書かれている割合(字の大きさの近いかけらで数える)が、でたらめな順のときの
    //     割合(組ごとに 3 ÷ (字の大きさの近いかけらの数 − 1))と1の中間以上(組が5つ以上のとき)
    //   ・行の中で左右にとなり合う字が、書いた順でもとなり合っている(間に字の大きさの近い字が書かれていない)割合が 0.5 以上(字の組が20以上のとき)
    const near = (z, y) => y >= SUP * z && y <= z / SUP;
    const byFirst = S.slice().sort((a, c) => a.first - c.first), rank = new Map(byFirst.map((x, r) => [x, r])), zsorted = S.map(x => x.z).sort((p, q) => p - q);
    const nComp = z => lower(zsorted, z / SUP + 1e-9) - lower(zsorted, SUP * z - 1e-9);
    const L0 = links(S).pairs;
    let follow = 0, expect = 0;
    for (const [a, c] of L0) {
      expect += Math.min(1, 3 / Math.max(1, nComp(a.z) - 1));
      const ra = rank.get(a), rc = rank.get(c);
      if (rc <= ra || rc - ra > 400) continue;
      let k = 0; for (let r = ra + 1; r < rc && k < 3; r++) if (near(a.z, byFirst[r].z)) k++;
      if (k < 3) follow++;
    }
    const adjacent = (p, q) => { const lo = Math.min(p, q), hi = Math.max(p, q); if (hi - lo > 64) return false; const z = sz(p); for (let j = lo + 1; j < hi; j++) if (near(z, sz(j))) return false; return true; };
    let adj = 0, cp = 0; for (const x of S) for (let t = 1; t < x.js.length; t++) { cp++; if (adjacent(x.js[t - 1], x.js[t])) adj++; }
    const ordered = (L0.length < 5 || follow >= (expect + L0.length) / 2) && (cp < 20 || adj >= 0.5 * cp);
    const ro = { follow, pairs: L0.length, adj, charPairs: cp, ordered };   // 書いた順が使えるかの数(調べるとき・知らせに使う)
    //   書いた順が使えるページは、書いた順のまま読む(並べ直さない。行・段落も組み立てない)
    if (ordered) {
      const rows = new Map(), count = new Map();
      for (const c of C) count.set(c.it, (count.get(c.it) || 0) + 1);
      for (const x of S) if (x.o === 'h') {
        if (!rows.has(x.row)) rows.set(x.row, []);
        rows.get(x.row).push(...x.js);
      }
      let out = null;
      for (const row of rows.values()) {
        // 字を1字ずつ置いた行だけ位置を優先する。文字列単位で書かれた行は、元の順を保つ。
        if (!row.every(j => count.get(C[j].it) === 1 && near(sz(row[0]), sz(j)))) continue;
        const js = row.slice().sort((a, b) => C[a].box[0] - C[b].box[0]);
        const at = row.slice().sort((a, b) => a - b);
        // 縦書きを横向きの字の列として描くPDFでは、同じ高さの字が別々の列に属していて間に他の字がある。
        // 書いた順で他の行の字をはさまないと確かめられたときだけ、その行の中で並べ替える。
        if (at.at(-1) - at[0] + 1 !== at.length || js.every((j, i) => j === at[i])) continue;
        // 文字が重なる段や、字幅に比べて広い空きのある欄は、局所的に並べ替えられる単一行とみなさない。
        if (js.some((j, i) => { if (!i) return false; const p = js[i - 1], gap = C[j].box[0] - C[p].box[2]; return gap < -JOIN * sz(j) || gap > NEXT * sz(j); })) continue;
        if (!out) out = C.slice();
        js.forEach((j, i) => {
          const p = i ? js[i - 1] : -1, c = C[j], flow = p < 0 ? null : PC.textFlow(itm(p), itm(j), C[p], c);
          out[at[i]] = { ...c, sp: !!flow && flow.gap > JOIN * flow.size, brk: !!flow && flow.field };
        });
      }
      return { ...T, chars: out || C, ro };
    }
    //   書いた順がばらばらのページ: 同じ基準線の上で、字の並ぶ向きにとなり合うかけらをつなぐ(かけらは基準線の組ごとに、並ぶ向きの順に作ってある)
    const live = S.map(() => true);
    for (let t = 1; t < S.length; t++) {
      let a = t - 1; while (a >= 0 && !live[a]) a--;
      const A = a >= 0 ? S[a] : null, B = S[t];
      if (!A || A.o === 'r' || A.o !== B.o || A.row !== B.row) continue;
      A.js = A.js.concat(B.js); A.b = PC.union([A.b, B.b]); A.first = Math.min(A.first, B.first); live[t] = false;
    }
    //   上付き・下付き: 小さな字のかけらを、上下が重なる大きな字の行に入れる(横組みだけ)。上付き・下付きは行の字の流れの中にある(行の字の
    //   間・端に置かれ、行の字と左右に重ならない)ので、行の字と左右に重なる小さな字(行の上に重ねて置いた字: ルビ・書き込みの見本など)は入れない
    //   (入れると、行の字と左右の位置で並べたときに、2つの文が1字ずつ混ざる)
    const x0 = j => C[j].box[0], x1 = j => C[j].box[2], cross = (s, m) => overlap(s.js, m.js, x0, x1) > LAYER * s.z;
    //   (候補は、上下の位置で並べた中の、上下が重なりうる範囲だけを見る。行の枠は、入れた小さな字の分だけ広がるので、範囲に余裕をとる)
    const HS = S.filter(x => x.o === 'h').sort((a, c) => a.b[1] - c.b[1]), HT = HS.map(x => x.b[1]), hmax = 3 * HS.reduce((m, x) => Math.max(m, x.b[3] - x.b[1]), 0);
    for (const s of S) {
      if (s.o !== 'h' || !live[s.id]) continue;
      let best = null, bo = 0;
      for (let t = lower(HT, s.b[1] - hmax); t < HS.length && HT[t] < s.b[3] + hmax; t++) {
        const m = HS[t];
        if (m === s || !live[m.id] || s.z > SUP * m.z) continue;
        const ov = Math.min(s.b[3], m.b[3]) - Math.max(s.b[1], m.b[1]);
        if (ov < 0.3 * (s.b[3] - s.b[1]) || s.b[0] < m.b[0] - m.z || s.b[2] > m.b[2] + m.z || ov < bo || (ov === bo && best && m.id > best.id) || cross(s, m)) continue;
        bo = ov; best = m;
      }
      if (best) { best.js = lineOrder(best.js.concat(s.js), x0, x1); best.b = PC.union([best.b, s.b]); best.first = Math.min(best.first, s.first); live[s.id] = false; }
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
    //   段落どうしの順(書いた順がばらばらのページ): 上から(同じ高さなら左から)
    paras.sort((p, q) => (p[0].b[1] - q[0].b[1]) || (p[0].b[0] - q[0].b[0]));
    //   並べ直した順と、字の前の空き
    const order = [], line = new Int32Array(n), para = new Int32Array(n), rowc = new Int32Array(n);
    paras.forEach((P, pi) => P.forEach(s => s.js.forEach(j => { order.push(j); line[j] = s.id; para[j] = pi; rowc[j] = s.row; })));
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
