// 商品マスタ・索引・価格表のような表(1行が1商品で、成果物には一部の列が載るもの)を、行(商品)ごとに成果物と照合する
//   成果物の字は、紙面の文字の構造(PC.textLayout: 語 → 行 → 欄)の上で扱い、照合の部品ごとに切れ目や持ち主を推し量らない
//   1) かぎの列: 品番のような値が行ごとに違い、成果物に載っている値が最も多い列
//   2) かぎを探す: 語の切れ目と、品番が続く所(英数字、または「-」「/」などのあとに英数字が続く所)をまたがない所だけ。見つからない品番は、
//      ほかの品番に当てていない、同じ形で1字違いの品番を探す(どれを選ぶかは、その品番の値が成果物で合うかを手がかりにする)
//   3) 1件の組: 値の置き場所の型(品番から見た値の位置。同じ行の右・次の行・前・右揃えなど)を、その表の多数の商品から学ぶ。
//      型の所にある値を、その品番の値とする(近さでは決めない。となりの段・となりの行の品番の値と取り違えないように)
//   4) 値の種類: 列ごとに、数(「12800」と「¥12,800」・「150.0」と「150」を同じとみなす)・数の並び(「12, 186」)・範囲(「12-15」)・字を見分けて比べる
//   5) 数え切り: 表の行は、一致・違う・見当たらないのどれかに、成果物の品番は、表のどれかの行か「表にない」に、必ず入れる
//   長さは字の大きさ(em)を単位にした組版の決まりで決め、1つのファイルの寸法には合わせない
'use strict';
(function () {
  const norm = s => [...String(s).replace(/\s/g, '')].map(PC.fold).join('');
  const shape = s => s.replace(/[A-Za-z]+/g, 'A').replace(/\d+/g, '9');
  const CODE = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9\-_.\/#]{3,}$/;   // 品番のような値
  //   品番の形の行の範囲の外でも商品の行とみなす値(カタカナの名前で始まる品番など。漢字・かな・空白・※などを含む注記は含めない)
  const LOOSE = v => v.length >= 4 && /\d/.test(v) && /^[A-Za-z0-9\-_.\/#ァ-ヺーｦ-ﾟ]+$/.test(v);
  const isW = c => /[0-9A-Za-z]/.test(c || ''), isP = c => /[\-_.\/#]/.test(c || ''), isJ = c => /[぀-ヿ㐀-鿿豈-﫿ｦ-ﾟ]/.test(c || '');
  const TOL_X = 0.5, TOL_Y = 0.3, WIN_X = 60, WIN_Y = 6;   // 値の置き場所の型: 許す幅(em)と、型を学ぶときに見る範囲(em)

  // ---- ページの字の並び: 紙面の文字の構造の行を上から、行の中は左から並べ、語の間に区切り(空白)、行の間に改行を入れる ----
  //   和文と欧文の間の語の切れ目には区切りを入れない(和欧間のアキ。カタカナの名前で始まる品番「ミント 123AB」を、表の値「ミント123AB」と
  //   同じとみなす)。at: 並びの位置 → 字の番号(区切り・改行は -1)、tk: 並びの位置 → 語の番号
  const pageKey = B => {
    const L = PC.textLayout(B), C = B.chars;
    let s = ''; const at = [], tk = [];
    for (const ks of L.lines) {
      if (s) { s += '\n'; at.push(-1); tk.push(-1); }
      ks.forEach((k, i) => {
        const t = L.toks[k];
        if (i) {
          const q = L.toks[ks[i - 1]], a = q.t[q.t.length - 1], b = t.t[0];
          if (t.field !== q.field || !((isJ(a) && isW(b)) || (isW(a) && isJ(b)))) { s += ' '; at.push(-1); tk.push(-1); }
        }
        t.cs.forEach(j => { s += C[j].k; at.push(j); tk.push(k); });
      });
    }
    return { s, at, tk, L };
  };
  const boxAt = (P, i, n) => PC.union(P.at.slice(i, i + n).filter(j => j >= 0).map(j => P.B.chars[j].box));
  //   並びの位置 i の行の基準線と字の大きさ(値の置き場所を、品番から見た位置で比べるのに使う)
  //   (いくつかの語にまたがるとき(カタカナの名前と型番など)は、いちばん大きな字の語で測る。名前だけ小さな字で組むことがあり、
  //   小さな字を単位にすると、ほかの商品と位置の数がずれる)
  const geo = (P, i, n) => {
    const ks = [...new Set(P.tk.slice(i, i + n).filter(k => k >= 0))], t = ks.map(k => P.L.toks[k]).sort((a, b) => b.size - a.size)[0] || {};
    return { box: boxAt(P, i, n), bl: t.bl, size: t.size || 1 };
  };
  //   品番が続く所か: 英数字、または品番の記号(「-」「/」「.」など)のあとに英数字が続く
  const cont = (s, i, dir) => isW(s[i]) || (isP(s[i]) && isW(s[i + dir]));
  // 並びの中の値の位置: 語の中でも探すが、前後に品番が続く所(英数字・「-」「/」のあとの英数字)は除く(「QXA-72BR」を「QXA-72BR/NA」の頭で当てない)
  function findAll(P, v) {
    const out = [];
    if (!v) return out;
    const w0 = isW(v[0]), w1 = isW(v[v.length - 1]);
    for (let i = P.s.indexOf(v); i >= 0; i = P.s.indexOf(v, i + 1)) {
      if ((w0 && cont(P.s, i - 1, -1)) || (w1 && cont(P.s, i + v.length, 1))) continue;
      out.push(i);
    }
    return out;
  }
  // ---- 値の種類(列ごと)と、成果物の中の値 ----
  //   数: 「¥」「円」・桁区切りの「,」(3けたごと)を除いた数。数の並び: 「,」「、」「・」「/」で分けた2つ以上の数。範囲: 「12-15」「12〜15」
  //   (数の前が「.」「,」でも、その前が数字でなければ別の数とみなす。小数・桁区切りの途中は「数字 + . ,」のあと。点線のすぐ後のページ番号は読む)
  const NUM = /(?<!\d)(?<!\d[.,])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!\d)/g;
  const toNum = t => +t.replace(/,/g, '');
  const kindOf = vals => {
    const xs = vals.map(v => String(v ?? '').trim()).filter(Boolean); if (!xs.length) return 'text';
    const share = re => xs.filter(v => re.test(v)).length / xs.length;
    if (share(/^[¥￥$]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*円?$/) >= 0.8) return 'num';
    if (share(/^\d+\s*[-‐–〜~]\s*\d+$/) >= 0.8) return 'range';
    if (share(/^\d+(?:\s*[,、・/]\s*\d+)+$/) >= 0.8 || (share(/^\d+(?:\s*[,、・/]\s*\d+)*$/) >= 0.8 && xs.some(v => /\d\s*[,、・/]\s*\d/.test(v) && !/^\d{1,3}(,\d{3})+$/.test(v)))) return 'list';
    return 'text';
  };
  const cellVal = (kind, v) => {
    const t = String(v ?? '').trim(); if (!t) return null;
    if (kind === 'num') { const m = t.replace(/[¥￥$円\s]/g, '').match(/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/); return m ? toNum(m[0]) : null; }
    if (kind === 'range') { const m = t.match(/^(\d+)\s*[-‐–〜~]\s*(\d+)$/); return m ? `${+m[1]}-${+m[2]}` : null; }
    if (kind === 'list') return t.split(/\s*[,、・/]\s*/).map(Number).join(',');
    return norm(t);
  };
  //   成果物の値の候補(ページごと): 数・範囲・数の並びは、並びの中の数を読む。字は、表の値と同じ字の並びを探す(findAll)
  function atomsOf(P, kind) {
    const out = [];
    if (kind === 'num') for (const m of P.s.matchAll(NUM)) out.push({ i: m.index, n: m[0].length, v: toNum(m[0]), t: m[0] });
    if (kind === 'range') for (const m of P.s.matchAll(/(?<!\d)(?<!\d[.,])(\d+)\s?[-‐–〜~]\s?(\d+)(?!\d)/g)) out.push({ i: m.index, n: m[0].length, v: `${+m[1]}-${+m[2]}`, t: m[0] });
    if (kind === 'list') for (const m of P.s.matchAll(/(?<!\d)(?<!\d[.,])\d+(?:\s?[,、・/]\s?\d+)*(?!\d)/g)) out.push({ i: m.index, n: m[0].length, v: m[0].split(/\s?[,、・/]\s?/).map(Number).join(','), t: m[0] });
    return out;
  }
  // 編集距離(かぎの1字違いを探す)
  function dist(a, b) {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  // ---- 値の置き場所の型 ----
  //   品番 k から見た値 v の位置(em): 横は4通り(値の左・右の端を、品番の左・右の端から測る)、縦は基準線の差。多くの商品で同じになる
  //   1通りを型とする(右揃えの値は「値の右端 − 品番の左端」、品番の後ろに続く値は「値の左端 − 品番の右端」が、商品によらずそろう)
  const FEAT = [(k, v) => v.box[0] - k.box[0], (k, v) => v.box[2] - k.box[0], (k, v) => v.box[0] - k.box[2], (k, v) => v.box[2] - k.box[2]];
  const offset = (k, v, f) => [FEAT[f](k, v) / k.size, (v.bl - k.bl) / k.size];
  const fits = (T, k, v) => { if (k.bl == null || v.bl == null) return false; const [x, y] = offset(k, v, T.f); return Math.abs(x - T.x) <= TOL_X && Math.abs(y - T.y) <= TOL_Y; };
  //   samples: [{ k(品番の位置), vs: [値の候補の位置] }] → 型 { f, x, y, n(型に合う商品の数) } または null
  //   測り方ごとに、型の許す幅に入る商品の数がいちばん多い中心を求め、数のいちばん多い測り方を選ぶ。数が同じ(差が2%以内)なら、
  //   位置のばらつきの小さい測り方を選ぶ(右揃えの値は、左端で測っても桁数ごとに2つの山になり、許す幅しだいで同じ数になるが、
  //   右端で測ると1つにそろう)
  function learn(samples) {
    const cands = [];
    for (let f = 0; f < FEAT.length; f++) {
      const pts = [];
      samples.forEach((s, si) => { for (const v of s.vs) if (s.k.bl != null && v.bl != null) { const [x, y] = offset(s.k, v, f); if (Math.abs(x) <= WIN_X && Math.abs(y) <= WIN_Y) pts.push([x, y, si]); } });
      if (!pts.length) continue;
      const support = (x0, y0) => { const who = new Set(), xs = [], ys = []; for (const [x, y, si] of pts) if (Math.abs(x - x0) <= TOL_X && Math.abs(y - y0) <= TOL_Y) { who.add(si); xs.push(x); ys.push(y); } return { n: who.size, xs, ys }; };
      let best = null;
      const step = Math.max(1, Math.floor(pts.length / 400));   // 点が多いときは、中心の候補を間引いて調べる
      for (let a = 0; a < pts.length; a += step) { const sp = support(pts[a][0], pts[a][1]); if (!best || sp.n > best.n) best = { x: pts[a][0], y: pts[a][1], ...sp }; }
      //   中心を、型に合う点の中央値に寄せる(寄せて合う商品が減るなら、寄せない)
      const med = a => a.slice().sort((p, q) => p - q)[a.length >> 1], mx = med(best.xs), my = med(best.ys), sp = support(mx, my);
      const c = sp.n >= best.n ? { x: mx, y: my, ...sp } : best;
      const mad = med(c.xs.map(x => Math.abs(x - c.x))) + med(c.ys.map(y => Math.abs(y - c.y)));
      cands.push({ f, x: c.x, y: c.y, n: c.n, mad });
    }
    if (!cands.length) return null;
    const top = Math.max(...cands.map(c => c.n));
    return cands.filter(c => c.n >= 0.98 * top).sort((a, b) => a.mad - b.mad || b.n - a.n)[0];
  }

  // sheet: { name, cols, rows: [{ rn, cells }] }、pages: [{ q, B }] → null(この照合に向かない表) または 結果
  PC.matchRecords = (sheet, pages) => {
    const PG = pages.map(({ q, B }) => ({ q, B, ...pageKey(B) })), rows = sheet.rows, nc = sheet.cols.length;
    // 1) かぎの列: 品番のような値(英数字と記号だけで、数字を含む4字以上)が行ごとに違い、成果物にそのまま載っている値が最も多い列
    let best = null;
    for (let c = 0; c < nc; c++) {
      const vals = rows.map(r => norm(r.cells[c] || '')), idx = vals.map((v, i) => i).filter(i => CODE.test(vals[i]));
      if (idx.length < 2 || new Set(idx.map(i => vals[i])).size < 0.9 * idx.length) continue;
      //   商品の行: 品番のような値の最初の行から最後の行まで。かぎの列にだけ字があり品番の形でない行(索引のアルファベットなどの区切りの行)は除く。
      //   範囲の前後でも、LOOSE の値で、ほかの列にも字がある行は商品の行とする(表の最後の行の品番がカタカナで始まるときなど)
      const others = i => rows[i].cells.some((v, cc) => cc !== c && String(v ?? '').trim());
      const recs = []; for (let i = 0; i < rows.length; i++) if (vals[i] && (i >= idx[0] && i <= idx[idx.length - 1] ? CODE.test(vals[i]) || others(i) : LOOSE(vals[i]) && others(i))) recs.push(i);
      const hit = idx.filter(i => PG.some(p => findAll(p, vals[i]).length)).length;
      if (hit >= 2 && (!best || hit > best.hit)) best = { c, recs, hit, vals };
    }
    if (!best) return null;
    const kc = best.c;
    //   見出しの行: 商品の行のすぐ上で、かぎの列とほかの列にも字がある行(区切りの行は飛ばす)。なければ、かぎの列に字がある行
    let hr = null;
    for (let i = best.recs[0] - 1; i >= 0 && !hr; i--) if ((rows[i].cells[kc] || '').trim() && rows[i].cells.some((v, c) => c !== kc && String(v ?? '').trim())) hr = rows[i];
    if (!hr) for (let i = best.recs[0] - 1; i >= 0; i--) if ((rows[i].cells[kc] || '').trim()) { hr = rows[i]; break; }
    const label = c => (hr && String(hr.cells[c] || '').replace(/\s+/g, '').replace(/[（(]必須[)）]|[（(]※[^)）]*[)）]|\*.*$/g, '')) || sheet.cols[c] + '列';
    // 2) かぎを探す
    const R = best.recs.map(i => ({ i, row: rows[i], key: best.vals[i], anchors: [] }));
    const used = new Map(PG.map(p => [p.q, new Uint8Array(p.s.length)]));   // かぎ(と1字違い)として当てた並びの位置
    for (const r of R) for (const p of PG) for (const i of findAll(p, r.key)) { r.anchors.push({ p, i, n: r.key.length, ...geo(p, i, r.key.length) }); used.get(p.q).fill(1, i, i + r.key.length); }
    const exact = R.filter(r => r.anchors.length);
    // 3)・4) 成果物に載る列: 値の置き場所の型を学べた列(品番がそのまま見つかった商品の6割以上で、型の所に表の値がある列)
    const fields = [];
    for (let c = 0; c < nc; c++) {
      if (c === kc || !exact.length) continue;
      const kind = kindOf(R.map(r => r.row.cells[c])), want = r => cellVal(kind, r.row.cells[c]);
      const has = exact.filter(r => want(r) != null);
      if (has.length < 2) continue;
      //   型を学ぶ: 品番が1か所だけで見つかった商品の、その品番のページにある、表の値と同じ値の位置
      const atoms = new Map(PG.map(p => [p.q, kind === 'text' ? null : atomsOf(p, kind)]));
      const occ = (p, v) => (kind === 'text' ? findAll(p, v).map(i => ({ i, n: v.length })) : atoms.get(p.q).filter(a => a.v === v));
      const samples = has.filter(r => r.anchors.length === 1).map(r => { const a = r.anchors[0]; return { k: a, vs: occ(a.p, want(r)).map(o => geo(a.p, o.i, o.n)) }; });
      const T = learn(samples);
      if (!T || T.n < Math.max(2, 0.6 * has.length)) continue;
      fields.push({ c, label: label(c), kind, T, num: kind === 'num', atoms, occ });
    }
    //   型の所に頭がある語(並びの位置)。ページごとに、語の頭の並びの位置を覚えておく
    const heads = new Map(PG.map(p => { const h = []; for (let i = 0; i < p.s.length; i++) if (p.at[i] >= 0 && (!i || p.tk[i - 1] !== p.tk[i])) h.push(i); return [p.q, h]; }));
    const tokAt = (p, T, a) => heads.get(p.q).filter(i => { const t = p.L.toks[p.tk[i]]; return fits(T, a, { box: t.box, bl: t.bl, size: t.size }); });
    //   型の所にある値(並びの位置)。数などは並びの中の数、字は表の値と同じ長さの字
    const valueAt = (f, a, wantV) => {
      const p = a.p;
      if (f.kind !== 'text') return (f.atoms.get(p.q) || []).filter(x => fits(f.T, a, geo(p, x.i, x.n)));
      const hits = f.occ(p, wantV).filter(o => fits(f.T, a, geo(p, o.i, o.n)));
      if (hits.length) return hits.map(o => ({ ...o, v: wantV, t: p.s.substr(o.i, o.n) }));
      //   表の値が型の所にないとき: 型の所にある語の頭から、表の値の長さまでの字を、成果物の値とする
      return tokAt(p, f.T, a).map(i => { const n = Math.min(Math.max(1, wantV.length), p.s.length - i); return { i, n, v: p.s.substr(i, n), t: p.s.substr(i, n) }; });
    };
    //   品番の位置 a で、表の行 r の値が型の所で合う列の数(1字違いの候補を選ぶ手がかり)
    const agree = (r, a) => fields.filter(f => { const w = cellVal(f.kind, r.row.cells[f.c]); return w != null && valueAt(f, a, w).some(x => x.v === w); }).length;
    //   見つからない品番: ほかの品番に当てていない、同じ形で1字違い(10字以上は2字違いまで)の、品番が続く所まるごとの字の並び
    const keys = new Set(R.map(r => r.key));
    const runs = new Map(PG.map(p => {
      const out = [];
      for (const m of p.s.matchAll(/[A-Za-z0-9ァ-ヺーｦ-ﾟ][A-Za-z0-9\-_.\/#ァ-ヺーｦ-ﾟ]*[A-Za-z0-9]/g)) {
        if (cont(p.s, m.index - 1, -1) || cont(p.s, m.index + m[0].length, 1) || used.get(p.q).subarray(m.index, m.index + m[0].length).some(Boolean)) continue;
        out.push({ p, i: m.index, n: m[0].length, t: m[0] });
      }
      return [p.q, out];
    }));
    const claimed = new Set();
    for (const r of R) {
      if (r.anchors.length || !LOOSE(r.key)) continue;
      const lim = r.key.length >= 10 ? 2 : 1, sk = shape(r.key);
      const cs = [...runs.values()].flat().filter(x => !claimed.has(x) && !keys.has(x.t) && shape(x.t) === sk && dist(x.t, r.key) <= lim).map(x => ({ ...x, ...geo(x.p, x.i, x.n) }));
      if (!cs.length) continue;
      //   1字違いの品番を同じ商品とみなすのは、載る列があるなら、そのどれかの値が型の所で合うときだけ(値がどれも違えば、品番の似た
      //   別の商品とみなす: 表にない品番と、成果物に見当たらない行として、それぞれ出す)。値が合う候補を先にする
      cs.forEach(x => { x.d = dist(x.t, r.key); x.ag = agree(r, x); });
      const ok = cs.filter(x => !fields.length || x.ag > 0).sort((a, b) => a.d - b.d || b.ag - a.ag);
      if (!ok.length) continue;
      const x = ok[0]; claimed.add(runs.get(x.p.q).find(y => y.i === x.i));
      r.fuzzy = x; r.anchors.push(x); used.get(x.p.q).fill(1, x.i, x.i + x.n);
    }
    // 商品の行で多く埋まっている列のうち、成果物に載らない列の数(商品マスタの一部の列だけを載せた表かどうかの目安)
    const filled = []; for (let c = 0; c < nc; c++) if (c !== kc && exact.filter(r => norm(r.row.cells[c] || '')).length >= 0.5 * exact.length) filled.push(c);
    const hidden = filled.filter(c => !fields.some(f => f.c === c)).length;
    // 型の所に値を持つ品番の出現を1件ずつ照合する。値の欄のない本文中の参照は、ほかに商品行があれば除く。
    for (const r of R) {
      r.diffs = [];
      if (!r.anchors.length) continue;
      const want = fields.map(f => ({ f, w: cellVal(f.kind, r.row.cells[f.c]) })).filter(x => x.w != null);
      const rows = r.anchors.map(anchor => ({ anchor, cells: want.map(({ f, w }) => ({ f, w, xs: valueAt(f, anchor, w) })) }));
      const hits = rows.filter(row => row.cells.some(x => x.xs.length));
      for (const { anchor, cells } of hits.length ? hits : rows.slice(0, 1)) for (const { f, w, xs } of cells) {
        if (xs.some(x => x.v === w)) continue;
        const x = xs[0];
        const got = x ? { t: f.kind === 'text' ? x.t : String(x.v), box: boxAt(anchor.p, x.i, x.n), p: anchor.p } : null;
        r.diffs.push({ f, want: String(r.row.cells[f.c]).trim(), got, anchor });
      }
    }
    //   成果物にだけある品番: 表の品番と同じ形(英字と数字の両方を含む形)の、品番が続く所まるごとの字の並びで、どの行にも当てていないもののうち、
    //   1件の組になっているもの(最初の載る列の値が、型の所にあるもの。見出し・本文の中の品番・ページ番号などは拾わない)
    const shapes = new Set(R.filter(r => /[A-Za-z]/.test(r.key) && /\d/.test(r.key)).map(r => shape(r.key))), extras = [];
    const f0 = fields.find(f => f.kind !== 'text') || fields[0];
    if (f0) for (const xs of runs.values()) for (const x of xs) {
      if (claimed.has(x) || keys.has(x.t) || !shapes.has(shape(x.t)) || used.get(x.p.q).subarray(x.i, x.i + x.n).some(Boolean)) continue;
      const g = { p: x.p, ...geo(x.p, x.i, x.n) };
      if (f0.kind !== 'text' ? !(f0.atoms.get(x.p.q) || []).some(a => fits(f0.T, g, geo(x.p, a.i, a.n))) : !tokAt(x.p, f0.T, g).length) continue;
      extras.push({ p: x.p, i: x.i, n: x.n, t: x.t, box: g.box });
    }
    return { sheet, key: { c: kc, label: label(kc) }, fields, records: R, exact: exact.length, filled: filled.length, hidden, extras };
  };
})();
