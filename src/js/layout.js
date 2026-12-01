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
})();
