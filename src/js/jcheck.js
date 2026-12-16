// 成果物だけを読んで、問題がありそうな所を挙げる(原稿とは照らし合わせない。決まったルールと辞書だけで判定する)
//   直す必要がありそう: ページの端の切れ端・日付の誤り(曜日・存在しない日付)・かっこの閉じ忘れ・同じ字や助動詞の重なり・助詞の続き方
//     ・よくある誤用と誤字(決まった言い方)・送りがなの誤り・電話番号と郵便番号の形・税込と税抜の計算・参照した注記番号の注記がない
//   確認だけ: 表記ゆれ(一覧・辞書の読み・カタカナ語・全角半角・金額の桁区切り・句読点)・ら抜き言葉・さ入れ言葉・「〜たり」が1つだけ
//     ・二重敬語など・重複表現・語の重なり・カタカナ語の1字違い・半角カナ・同じ品番の価格の食い違い・注記や丸数字の番号の飛び・重なり
//   辞書を使うもの(形態素解析: kuromoji.js と IPADIC)は、辞書が読めないときは行わない(ら抜き言葉だけは決まった動詞の一覧で見る)
//   英語は echeck.js
'use strict';
(function () {
  const WD = ['日', '月', '火', '水', '木', '金', '土'];

  // ページの文字を、まとまり(段落・行のつながり)ごとの文字列にする。at: 文字列の位置 → 文字の番号、ls: 行の始めの位置
  //   (飾りのために重ねて描いた文字は、文字データを読むとき(PC.pageText)に除いてある)
  //   skip: 読まないまとまり(ページの端の切れ端・仕上がりの外の文字)の番号
  function textOf(B, skip) {
    let s = ''; const at = [], ls = new Set();
    for (const [a, e] of PC.blocksOf(B.chars, B.items)) {
      let n0 = s.length, p = null;
      for (let i = a; i < e; i++) {
        if (skip.has(B.chars[i].it) || B.chars[i].ocr) continue;   // OCR で読んだ字(読み違いがあり得る)は、成果物だけのチェックでは読まない
        const c = B.chars[i].c;
        if (s.length === n0 || !PC.sameTextLine(B.items[p.it], B.items[B.chars[i].it])) ls.add(s.length);
        p = B.chars[i];
        for (let k = 0; k < c.length; k++) { s += c[k]; at.push(i); }
      }
      if (s.length === n0) continue;
      s += '\u0000'; at.push(-1);
    }
    return { s, at, ls };
  }
  const boxOf = (B, at, i, n) => PC.union(at.slice(i, i + n).filter(j => j >= 0).map(j => B.chars[j].box));
  // 説明文の件数と、その書き方の位置を一緒に組み立てる。
  function grouped(prefix, entries, suffix = '') {
    let msg = prefix;
    const groups = entries.map(({ w, xs, before = `「${w}」`, after = '' }, i) => {
      msg += (i ? '・' : '') + before;
      const offset = msg.length;
      msg += `${xs.length}か所${after}`;
      return { w, xs, offset };
    });
    return { msg: msg + suffix, groups };
  }
  const ctxOf = (s, i, n) => [s.slice(Math.max(0, i - 8), i).replace(/^.*\u0000/, ''), s.slice(i + n, i + n + 8).replace(/\u0000.*$/, '')];
  // 1字ずつ NFKC にする(全角の数字・かっこを半角にそろえる。字の数が変わる字はそのまま: 文字列の位置がずれないように)
  const nfkc = s => [...s].map(c => { const k = c.normalize('NFKC'); return k.length === 1 && c.length === 1 ? k : c; }).join('');

  // ---- ページの端の切れ端 ----
  //   ページの外枠をまたぐ文字(ページの端で切れている)、仕上がりの外(断裁で落ちる所)にある文字、仕上がり線をまたぐ文字(断裁で切れる)を挙げる
  //   仕上がりの外の文字のうち、印刷用の情報(ファイル名・日時など。決まった形の文字や同じ行に並ぶ字)は除く
  //   切れ端と仕上がりの外の文字は、ほかのチェック(かっこの対応など)では読まない
  const inside = (b, r, m) => b[0] >= r[0] - m && b[1] >= r[1] - m && b[2] <= r[2] + m && b[3] <= r[3] + m;
  const apart = (b, r) => PC.outsideTrim(r, b);
  const SLUG_FILE = /\.(indd|idml|ai|eps|psd|pdf|qxd|qxp)\b/i;
  // 日付や時刻は本文にも現れる。欄外の項目全体がタイムスタンプの形なら印刷用とみなす。
  const STAMP_DATE = String.raw`\d{4}\s*[\/.\-年]\s*\d{1,2}\s*[\/.\-月]\s*\d{1,2}日?`;
  const STAMP_TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?`;
  const SLUG_STAMP = new RegExp(String.raw`^\s*${STAMP_DATE}\s+${STAMP_TIME}\s*$`);
  const SLUG_DATE = new RegExp(String.raw`^\s*${STAMP_DATE}\s*$`);
  const SLUG_TIME = new RegExp(String.raw`^\s*${STAMP_TIME}\s*$`);
  const EDGE = { cut: 'ページの端で文字が切れています（データの切れ端が残っていないか確認してください）', out: '仕上がりの外に文字があります（断裁で落ちます。データの切れ端が残っていないか確認してください）', trim: '仕上がり線にかかって、文字が断裁で切れます' };
  function edges(pages) {
    const cls = pages.map(({ B }) => B.items.map(it => {
      if (it.ocr) return null;   // OCR で読んで足した字(文字データのない所)は見ない
      const b = it.box, m = 0.25 * Math.max(1, Math.min(b[2] - b[0], b[3] - b[1])), pg = [0, 0, B.w, B.h];
      if (apart(b, pg)) return 'away';   // ページの外(見えない)
      if (!inside(b, pg, m)) return 'cut';
      if (!B.trim) return null;
      if (apart(b, B.trim)) return 'out';
      return inside(b, B.trim, m) ? null : 'trim';
    }));
    const cy = b => (b[1] + b[3]) / 2;
    //   決まった形の印刷用の情報と同じ行に並ぶ字(「ファイル名.indd   3   日付   時刻」のページ番号など)も、印刷用の情報とする
    const sameLine = (a, b) => { const h = Math.max(a[3] - a[1], b[3] - b[1], 1); return Math.abs(cy(a) - cy(b)) < 0.5 * h && PC.gap(a, b) < 8 * h; };
    const fixed = pages.map(({ B }, n) => {
      const flags = B.items.map((it, k) => cls[n][k] === 'out' && (SLUG_FILE.test(it.s) || SLUG_STAMP.test(it.s)));
      // PDFの文字抽出で日付と時刻が分かれた場合は、同じ行で続く2項目をタイムスタンプとして扱う。
      B.items.forEach((a, k) => {
        const b = B.items[k + 1];
        if (cls[n][k] === 'out' && cls[n][k + 1] === 'out' && SLUG_DATE.test(a.s) && SLUG_TIME.test(b.s)
            && a.box[2] <= b.box[0] && sameLine(a.box, b.box)) flags[k] = flags[k + 1] = true;
      });
      return flags;
    });
    const slug = (n, k) => {
      const { items } = pages[n].B;
      return fixed[n][k] || items.some((o, j) => fixed[n][j] && sameLine(o.box, items[k].box));
    };
    const found = [], skip = pages.map(() => new Set());
    pages.forEach(({ q, B }, n) => {
      const hits = [];
      cls[n].forEach((c, k) => {
        if (!c) return;
        if (c !== 'trim') skip[n].add(k);
        //   ページの端にかかる字でも、仕上がりの外にあって印刷用の情報と同じ行のもの(ページの外まで続くページ情報の時刻など)は、印刷用の情報とする
        if (c === 'away' || ((c === 'out' || (c === 'cut' && B.trim && apart(B.items[k].box, B.trim))) && slug(n, k))) return;
        hits.push({ c, k, box: B.items[k].box });
      });
      // 近くの同じ種類のものは1つにまとめる(「〈フ」と、その下の「YR」など)
      const used = new Set();
      for (const h of hits) {
        if (used.has(h)) continue;
        const g = [h]; used.add(h);
        for (let grew = true; grew;) {
          grew = false;
          for (const x of hits) {
            if (used.has(x) || x.c !== h.c) continue;
            if (g.some(y => { const s = Math.max(4, y.box[3] - y.box[1]); return x.box[0] < y.box[2] + 1.5 * s && x.box[2] > y.box[0] - 1.5 * s && x.box[1] < y.box[3] + 1.5 * s && x.box[3] > y.box[1] - 1.5 * s; })) { g.push(x); used.add(x); grew = true; }
          }
        }
        g.sort((a, b) => a.k - b.k);
        const show = g.map((x, j) => (j && Math.abs(cy(x.box) - cy(g[j - 1].box)) > 0.5 * (x.box[3] - x.box[1]) ? ' ' : '') + B.items[x.k].s.trim()).join('');
        found.push({ q, box: PC.union(g.map(x => x.box)), kind: 'edge', sub: h.c, level: 'need', show, want: '', msg: EDGE[h.c], ctx: ['', ''] });
      }
    });
    return { found, skip };
  }

  // ---- 日付と曜日 ----
  // 月の省略は、範囲記号で直接つながる前の日付から補う。
  function dates(pages) {
    const out = [];
    const W = '[(]([日月火水木金土])(?:曜日?)?(?:[・･/][祝休]日?)?[)]';
    const re = new RegExp(`(?<!\\d)(?:(\\d{4})年|令和(\\d{1,2}|元)年)?\\s*(?:(\\d{1,2})月)?(\\d{1,2})日(?:\\s*${W})?|(?<![\\d./])(?:(\\d{4})[./])?(\\d{1,2})[./](\\d{1,2})\\s*${W}`, 'g');
    const blocks = pages.flatMap(pg => {
      let start = 0;
      const column = PC.singleDateColumn(pg.B.items) ? pg : null;
      return nfkc(pg.s).split('\u0000').map(t => {
        const block = { pg, start, t, column };
        start += t.length + 1;
        return block;
      });
    });
    const context = PC.dateYearContext(blocks);
    blocks.forEach(({ pg, start, t }, block) => {
      const entries = [];
      let prev = null;
      for (const m of t.matchAll(re)) {
        const y = m[1] || m[6] ? +(m[1] || m[6]) : m[2] ? 2018 + (m[2] === '元' ? 1 : +m[2]) : null;
        const entry = { m, y, mo: m[3] || m[7] ? +(m[3] || m[7]) : null, d: +(m[4] || m[8]), w: m[5] || m[9] };
        const separator = prev ? t.slice(prev.m.index + prev.m[0].length, m.index) : '';
        if (entry.mo === null && /^[ \t]*[〜～~–—-][ \t]*$/.test(separator)) entry.mo = prev.mo;
        entry.rolls = entry.mo !== null && PC.dateRange(prev, entry, separator, context[block]);
        prev = entry.mo === null ? null : entry;
        if (prev) entries.push(entry);
      }
      for (const { m, y, mo, d, w, rolls } of entries) {
        const check = PC.checkCalendar(y ?? context[block], mo, d, WD.indexOf(w), rolls);
        const { prefix, suffix } = check;
        const i = start + m.index;
        if (!check.date) {
          const invalid = mo < 1 || mo > 12 ? `${mo}月という月はありません` : `${mo}月${d}日という日付はありません`;
          out.push({ pg, i, n: m[0].length, kind: 'date', level: 'need', want: '', msg: prefix + invalid + suffix });
          continue;
        }
        const real = WD[check.actual];
        if (!w || real === w) continue;
        const wi = i + m[0].lastIndexOf(w);
        out.push({ pg, i: wi, n: 1, kind: 'date', level: 'need', want: real, msg: `${prefix}${check.y}年${mo}月${d}日は${real}曜日です${suffix}` });
      }
    });
    return out;
  }

  // ---- かっこの対応 ----
  //   全角と半角のかっこは組にしてよい(書き方の混在は別に見る)。「1）」「a)」のような番号の閉じかっこは数えない
  const OPEN = '（(「『【〔［[｛{〈《', CLOSE = '）)」』】〕］]｝}〉》';
  const KIND = c => { const k = OPEN.indexOf(c) >= 0 ? OPEN.indexOf(c) : CLOSE.indexOf(c); return k <= 1 ? 0 : k === 7 || k === 6 ? 6 : k === 9 || k === 8 ? 8 : k; };
  const NUM = /[\dA-Za-z０-９Ａ-Ｚａ-ｚ①-⑳]/;
  //   まとまりは「見出し　中身」の空白でも分かれるため、閉じていないかっこは次のまとまりまで続けて探す
  function parens(pg) {
    const out = [], s = pg.s, B = pg.B, at = pg.at;
    const miss = x => out.push({ pg, i: x, n: 1, kind: 'paren', level: 'need', want: '', msg: `「${s[x]}」に対応する閉じかっこがありません` });
    const boxAt = x => (at[x] >= 0 ? B.chars[at[x]].box : null);
    const sameLine = (a, b) => Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.5 * Math.min(a[3] - a[1], b[3] - b[1]);
    //   前のまとまりの開きかっこが、すぐ近くにある(「（※」と「1）」が別のまとまりになった注記の番号など。図の中の回転した注記もあるため、向きは問わない)
    const nextTo = (x, i) => { const a = boxAt(x), b = boxAt(i); return !!a && !!b && PC.gap(a, b) < 4 * Math.max(a[2] - a[0], a[3] - a[1]); };
    let b0 = 0, carry = [];
    for (let e = s.indexOf('\u0000'); e >= 0; b0 = e + 1, e = s.indexOf('\u0000', b0)) {
      const st = carry.slice();
      for (let i = b0; i < e; i++) {
        const c = s[i];
        if (OPEN.includes(c)) { st.push(i); continue; }
        if (!CLOSE.includes(c)) continue;
        // 番号の閉じかっこ: 行の始め・空白・句読点のあとの1〜2字の英数字に続く「)」(「（1）」のように開きかっこがすぐ前にあるものは除く)
        let k = i; while (k > b0 && i - k < 2 && NUM.test(s[k - 1])) k--;
        //   同じ行に閉じていない「（」があれば、番号ではなくそちらの閉じかっことする(「（■■・JH）」など)
        let ls0 = b0; for (let q = i; q > b0; q--) if (pg.ls.has(q)) { ls0 = q; break; }
        if (/[)）]/.test(c) && k < i && (k === b0 || pg.ls.has(k) || /[\s、。・　]/.test(s[k - 1])) && !st.some(x => KIND(s[x]) === 0 && (x >= ls0 || (x < b0 && nextTo(x, i))))) continue;
        const top = st.length ? st[st.length - 1] : -1;
        if (top >= 0 && KIND(s[top]) === KIND(c)) { st.pop(); continue; }
        const j = st.map(x => KIND(s[x])).lastIndexOf(KIND(c));
        if (j >= 0) { st.splice(j + 1).forEach(miss); st.pop(); continue; }
        out.push({ pg, i, n: 1, kind: 'paren', level: 'need', want: '', msg: `「${c}」に対応する開きかっこがありません` });
      }
      // 前のまとまりから続けて探したかっこで、このまとまりでも閉じなかったものは閉じ忘れ。このまとまりのかっこは次のまとまりへ
      const prev = new Set(carry);
      st.filter(x => prev.has(x)).forEach(miss);
      carry = st.filter(x => !prev.has(x));
    }
    carry.forEach(miss);
    // 読む順番の都合で離れた所に来たかっこ
    //   1) まとまりの終わりの閉じていないかっこと、別のまとまりの始めの開いていないかっこ(間の字が合わせて40字まで、近い所)は対とする
    //      (縦書きの「（」と「ページ）」の間に横組みの数字のまとまりがある、段組みの注記で次の段の始めに閉じかっこがある、など)
    const blockOf = i => { const a = s.lastIndexOf('\u0000', i - 1) + 1, e = s.indexOf('\u0000', i); return [a, e < 0 ? s.length : e]; };
    const PAREN = new RegExp(`[${(OPEN + CLOSE).replace(/[\]\[]/g, '\\$&')}]`);
    const tail = o => { const [, e] = blockOf(o.i), t = s.slice(o.i + 1, e); return PAREN.test(t) ? -1 : t.length; };
    const head = o => { const [a] = blockOf(o.i), t = s.slice(a, o.i); return PAREN.test(t) ? -1 : t.length; };
    const isOpen = o => OPEN.includes(s[o.i]), paired = new Set();
    for (const o of out) {
      if (!isOpen(o) || paired.has(o)) continue;
      const tl = tail(o), ob = boxAt(o.i); if (tl < 0 || !ob) continue;
      const h = ob[3] - ob[1];
      let best = null, bd = Infinity;
      for (const c of out) {
        if (isOpen(c) || paired.has(c) || KIND(s[c.i]) !== KIND(s[o.i]) || blockOf(c.i)[0] === blockOf(o.i)[0]) continue;
        const hd = head(c), cb = boxAt(c.i); if (hd < 0 || !cb || tl + hd > 40) continue;
        const d = Math.hypot((cb[0] + cb[2]) / 2 - (ob[0] + ob[2]) / 2, (cb[1] + cb[3]) / 2 - (ob[1] + ob[3]) / 2);
        if (d < 40 * h && d < bd) { bd = d; best = c; }
      }
      if (best) { paired.add(o); paired.add(best); }
    }
    //   2) 同じ行の右(閉じかっこなら左)に対のかっこがあれば、閉じ忘れとしない
    return out.filter(o => {
      if (paired.has(o)) return false;
      const c = s[o.i], ci = at[o.i]; if (ci < 0) return true;
      const open = OPEN.includes(c), box = B.chars[ci].box, h = box[3] - box[1];
      return !B.chars.some(x => (open ? CLOSE : OPEN).includes(x.c) && KIND(x.c) === KIND(c) && sameLine(x.box, box) && (open ? x.box[0] > box[0] : x.box[0] < box[0]) && Math.abs(x.box[0] - box[0]) < 60 * h);
    });
  }

  // ---- よくある誤用・誤字(決まった言い方)。[正規表現, 直す候補, 説明] ----
  //   ほかの読み方・使い方がまずない言い方だけを挙げる(直す必要がありそう)
  const M = (words, want, msg) => [new RegExp(words, 'gu'), want, msg || `「${want}」の誤りです`];
  const MISUSE = [
    M('的を得', '的を射', '「的を射る」が本来の言い方です'), M('汚名挽回', '汚名返上', '「汚名返上」または「名誉挽回」です'), M('名誉返上', '名誉挽回', '「名誉挽回」または「汚名返上」です'),
    M('取り付く暇|取りつく暇', '取り付く島', '「取り付く島もない」です'), M('一同に会', '一堂に会', '「一堂に会する」です'), M('采配を振るう', '采配を振る', '「采配を振る」が本来の言い方です'),
    M('押しも押されぬ', '押しも押されもせぬ', '「押しも押されもせぬ」です'), M('熱にうなされ', '熱に浮かされ', '「熱に浮かされる」です'), M('怒り心頭に達', '怒り心頭に発', '「怒り心頭に発する」です'),
    M('足元をすくわれ', '足をすくわれ'), M('明るみになっ', '明るみに出'), M('明るみになる', '明るみに出る'), M('明るみになり', '明るみに出'), M('念頭に入れ(?=て|た)', '念頭に置い'), M('念頭に入れる', '念頭に置く'), M('念頭に入れ(?=ま|な|ず|よう)', '念頭に置き'), M('上や下への', '上を下への'), M('二の舞を踏む', '二の舞を演じる', '「二の舞を演じる」（または「二の足を踏む」）です'), M('二の舞を踏ん(?=で|だ)', '二の舞を演じ', '「二の舞を演じる」（または「二の足を踏む」）です'), M('二の舞を踏み', '二の舞を演じ', '「二の舞を演じる」（または「二の足を踏む」）です'),
    M('愛想を振りま', '愛嬌を振りま'), M('口先三寸', '舌先三寸'), M('雪辱を晴ら', '雪辱を果た', '「雪辱を果たす」（または「屈辱を晴らす」）です'), M('白羽の矢が当たる', '白羽の矢が立つ'), M('白羽の矢が当たっ', '白羽の矢が立っ'), M('白羽の矢が当たり', '白羽の矢が立ち'), M('白羽の矢が当たら', '白羽の矢が立た'), M('寸暇を惜しまず', '寸暇を惜しんで'),
    M('物議をかもし出|物議を醸し出', '物議を醸'), M('舌の先の乾かぬ', '舌の根の乾かぬ'), M('腹を据えかね|腹をすえかね', '腹に据えかね'),
    M('絶対絶命', '絶体絶命'), M('危機一発', '危機一髪'), M('五里夢中', '五里霧中'), M('意味慎重', '意味深長'), M('自我自賛', '自画自賛'), M('興味深々|興味深深', '興味津々'),
    M('心機一点', '心機一転'), M('異句同音', '異口同音'), M('無我無中', '無我夢中'), M('短刀直入', '単刀直入'), M('責任転化', '責任転嫁'), M('厚顔無知', '厚顔無恥'),
    M('言語同断', '言語道断'), M('一身同体', '一心同体'), M('前代未問', '前代未聞'), M('公私混合', '公私混同'), M('天真爛慢', '天真爛漫'), M('縦横無人', '縦横無尽'),
    M('不和雷同', '付和雷同'), M('晴天白日', '青天白日'), M('首尾一環', '首尾一貫'), M('温古知新', '温故知新'), M('単純明解', '単純明快'), M('優柔不段', '優柔不断'),
    M('臨期応変', '臨機応変'), M('二者選一', '二者択一'), M('適材適処', '適材適所'), M('意気統合', '意気投合'), M('弱肉強植', '弱肉強食'), M('一朝一石', '一朝一夕'),
    M('大器晩生', '大器晩成'), M('千載一隅', '千載一遇'), M('喜怒愛楽', '喜怒哀楽'), M('一喜一優', '一喜一憂'), M('呉越同船', '呉越同舟'), M('和気合々|和気合い合い', '和気あいあい'),
    M('完壁', '完璧'), M('専問', '専門'), M('価値感', '価値観'), M('先入感', '先入観'), M('既成服', '既製服'), M('除々に', '徐々に'), M('異和感', '違和感'), M('一諸に', '一緒に'),
    M('撤底', '徹底'), M('講議', '講義'), M('感無料', '感無量'), M('気嫌', '機嫌'), M('余断を許さ', '予断を許さ'),
    M('一貫として', '一環として', '「（全体の）一環として」の誤りです'), M('品質保障', '品質保証'), M('保障書', '保証書'), M('保障期間', '保証期間'),
    M('社会保証', '社会保障'), M('左右対照', '左右対称'), M('線対照', '線対称'), M('点対照', '点対称'), M('対照年齢', '対象年齢'),
    M('対象的(?=な|に|で|だ)', '対照的'), M('確率(?=する|します|した|して|され|させ|しよう)', '確立'), M('始めまして', 'はじめまして', '「初めまして（はじめまして）」の誤りです'), M('(?<!を)始めての', '初めての'),
    M('内臓(?=(?:型|式)?(?:バッテリー|メモリ|電池|カメラ|マイク|スピーカー|ヒーター|タイマー|アンテナ|機能))', '内蔵'), M('ご多聞に漏れ', 'ご多分に漏れ'),
    M('シュミレーション', 'シミュレーション'), M('コミニュケーション', 'コミュニケーション'), M('アボガド', 'アボカド'),
    M('(?<=と|そう|こう|どう|ああ)ゆう(?=[ことのもんよ方人物]|風|感じ|わけ)', 'いう', '「いう」の誤りです（「という」「そういう」など）'), M('こんにちわ', 'こんにちは'), M('こんばんわ', 'こんばんは'),
    M('(?<=[\\p{Script=Han}いきしちにひみりぎじびぴえけせてねへめれげぜでべぺ])ずら(?=い|く|かっ|さ)', 'づら', '「〜づらい」の誤りです'),
  ];
  // 送りがなの誤り(許容の書き方ではないもの)。[正規表現, 正しい書き方]
  const OKURI = [[/短かい/g, '短い'], [/明かる(?=[いくさかけ])/g, '明る'], [/新らし(?=[いくさかけ])/g, '新し'], [/必らず/g, '必ず'], [/危い/g, '危ない'], [/少い/g, '少ない'],
    [/美くし(?=[いくさかけ])/g, '美し'], [/珍らし(?=[いくさかけ])/g, '珍し'], [/著るし(?=[いくさかけ])/g, '著し'], [/確め(?=[るたてまなよれ])/g, '確かめ']];

  // ---- 同じ字の重なり・よくある誤用・誤字・送りがな・二重敬語・重複表現・半角カナ(決まった言い方の一覧) ----
  //   [正規表現, 種類, 直す候補(なければ ''), 説明, 直す必要がありそうか]
  //   助詞の重なり(「をを」など)は、辞書があれば語に分けて見る(「までです」「木でできた」「高いものの」を重なりとしないように)。この一覧のものは辞書がないときだけ
  const PDUP = [/をを|がが|にに|でで|へへ|のの(?!し)/g, 'dup', '', '助詞が重なっています', true];
  const RULES = [
    [/([。、，．])\1/g, 'dup', '', '句読点が重なっています', true],
    [/、。|。、/g, 'dup', '', '句読点が重なっています', true],
    ...MISUSE.map(([re, want, msg]) => [re, 'misuse', want, msg, true]),
    ...OKURI.map(([re, want]) => [re, 'okuri', want, `送りがなの誤りです（「${want}」${want === '危ない' ? '・「危うい」' : ''}）`, true]),
    [/おっしゃられ|ご覧になられ|お召し上がりになられ|拝見させていただ|拝読させていただ|お伺いさせていただ|お[\p{Script=Han}ぁ-ゖ]{1,6}になられ|ご[\p{Script=Han}]{1,4}になられ/gu, 'keigo', '', '二重敬語の可能性があります', false],
    [/申され(?:る|た|ま|て)|参られ(?:る|た|ま|て)/g, 'keigo', '', '謙譲語に「れる・られる」を付けた言い方です（「おっしゃる」「いらっしゃる」など）', false],
    [/ご(?:利用|使用|購入|予約|参加|応募|確認|注文|返品|入金|相談|案内)(?:でき|出来)|お(?:求め|買い求め|使い|申し込み|申込み|問い合わせ|問合せ|取り寄せ|受け取り)(?:でき|出来)/g, 'keigo', '', '「ご〜できる」「お〜できる」は謙譲の形です（「ご〜いただけます」「ご〜になれます」）', false],
    [/頭痛が痛|一番最初|一番最後|まず最初に|後で後悔|あとで後悔|必ず必要|違和感を感じ|被害を被|過半数を超え|返事を返|今現在|日本に来日|製造メーカー|まだ未定|いまだ未定|未だ未定|いまだに未|あらかじめ予(?:約|定)|予め予(?:約|定)|炎天下の下|元旦の朝|後ろへバック|後ろにバック|馬から落馬|古来から|思いがけないハプニング|募金を募|伝言を伝|挙式を挙げ|第[\d０-９一二三四五六七八九十]+回目|[約およそ]+[\d０-９,，.]+[^\s。、]{0,6}(?:程度|ほど|前後|くらい|ぐらい)/g, 'redund', '', '同じ意味の言葉が重なっています', false],
    [/[ｦ-ﾟ]+/g, 'hankana', '', '半角カナです', false],
  ];
  // 辞書が読めないときだけ使う、ら抜き言葉の一覧(辞書があれば、すべての一段動詞で見る)
  const RANUKI = /(?:見|来|寝|着|出|起き|食べ|考え|決め|投げ|受け|変え|答え|教え|覚え|借り|信じ|感じ|閉じ|伸び|生き|落ち|降り|居)れ(?:る|ます|ません|ない|た|て)/g;
  function rules(pg, tk) {
    const out = [];
    for (const [re, kind, want, msg, need] of tk ? RULES : [PDUP, ...RULES]) for (const m of pg.s.matchAll(re)) {
      if (m[0].includes('\u0000')) continue;
      const w = want || (kind === 'dup' && m[0].length === 2 && m[0][0] === m[0][1] ? m[0][0] : '');   // 「をを」→「を」、「。。」→「。」
      out.push({ pg, i: m.index, n: m[0].length, kind, level: need ? 'need' : 'check', want: w, msg });
    }
    // 同じ語(漢字2字以上・カタカナ3字以上)がすぐ続けてくり返す
    //   くり返して使う言い方(「一点一点」「一人一人」、「シャカシャカ」のような短い音の言葉)は除く
    for (const m of pg.s.matchAll(/(\p{Script=Han}{2,}|\p{Script=Katakana}{3,})\1/gu)) if (!redup(m[1]) && new Set(pg.at.slice(m.index, m.index + m[0].length).map(j => pg.B.chars[j].it)).size === 1) out.push({ pg, i: m.index, n: m[0].length, kind: 'dup', level: 'check', want: m[1], msg: `「${m[1]}」が2回続いています` });
    return out;
  }
  const REDUP = /^(?:一[\p{Script=Han}つ]|ひとつ|ひとり|[\p{Script=Katakana}ー]*[ァィゥェォャュョッヮー][\p{Script=Katakana}ー]*)$/u;
  const redup = w => REDUP.test(w) && (/^(?:一|ひと)/.test(w) || [...w].length <= 3);

  // ---- 電話番号・郵便番号の形 ----
  function numbers(pg) {
    const out = [], t = nfkc(pg.s);
    for (const m of t.matchAll(/(?<![\d-])0[1-9]\d{0,3}-\d{1,4}-\d{1,4}(?![\d-])/g)) {   // 00 で始まる番号(国際電話)・架空の 000 は見ない
      const n = m[0].replace(/-/g, '').length, mobile = /^0[5789]0/.test(m[0].replace(/-/g, '')), free = /^0120|^0800/.test(m[0].replace(/-/g, ''));
      if (n < 9 || n > 12) continue;   // 「01-02-03」のような短い番号(品番・日付など)は電話番号とみなさない
      const ok = free ? (m[0].startsWith('0120') ? n === 10 : n === 11) : mobile ? n === 11 : n === 10;
      if (!ok) out.push({ pg, i: m.index, n: m[0].length, kind: 'phone', level: 'need', want: '', msg: `電話番号の桁数が合いません（${n}桁）` });
    }
    for (const m of t.matchAll(/〒\s*(\d+)-?(\d*)/g)) if (!((m[1].length === 3 && m[2].length === 4) || (m[1].length === 7 && !m[2]))) out.push({ pg, i: m.index, n: m[0].length, kind: 'zip', level: 'need', want: '', msg: '郵便番号の形が合いません（3桁-4桁）' });
    return out;
  }

  // ---- 辞書(形態素解析)を使うチェック ----
  //   辞書は HTML に埋め込んだもの(id="ipadic-ファイル名"。gzip を base64 にしたもの)。kuromoji.js が XMLHttpRequest で読みに来るのを、この入れ物で渡す
  PC.DictXHR = class {
    open(method, url) { this.name = String(url).split('/').pop(); }
    send() {
      setTimeout(() => {
        const el = document.getElementById('ipadic-' + this.name);
        if (!el) { this.status = 404; this.statusText = `辞書（${this.name}）が見つかりません`; this.onload(); return; }
        this.status = 200; this.response = PC.b64bytes(el.textContent).buffer; this.onload();
      }, 0);
    }
  };
  let tkP = null;
  PC.tokenizer = () => tkP || (tkP = new Promise(res => {
    if (!window.kuromoji) return res(null);
    try { kuromoji.builder({ dicPath: 'ipadic/' }).build((err, tk) => res(err ? null : tk)); } catch (e) { res(null); }
  }));
  PC.tokenizerRelease = () => { tkP = null; };   // 辞書を手放す(メモリを抑える。次に使うときに読み込み直す)
  // ページの文字列を、まとまりごとに語に分ける(語の位置 i は文字列の位置)
  //   位置は語の字数を足して求める(kuromoji の word_position は、「℃、」のように2字以上の語で区切った文のあとでずれる。
  //   語をつなげると元の文字列に戻る)
  function tokensOf(pg, tk) {
    const out = []; let b0 = 0;
    for (let e = pg.s.indexOf('\u0000'); e >= 0; b0 = e + 1, e = pg.s.indexOf('\u0000', b0)) {
      const T = tk.tokenize(pg.s.slice(b0, e));
      let i = b0;
      T.forEach(t => { t.i = i; t.n = t.surface_form.length; i += t.n; });
      out.push(T);
    }
    return out;
  }
  const JA = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆]+$/u;
  const E2U = { え: 'う', け: 'く', せ: 'す', て: 'つ', ね: 'ぬ', へ: 'ふ', め: 'む', れ: 'る', げ: 'ぐ', べ: 'ぶ' };
  function morph(pages, tk) {
    const out = [], isVerb5 = new Map();
    // 可能動詞(「行ける」← 五段の「行く」)か: れ足す言葉の見分けに使う
    const potential = w => {
      if (!isVerb5.has(w)) {
        const m = w.match(/^(.*)([えけせてねへめれげべ])る$/), v = m ? m[1] + E2U[m[2]] : null, t = v ? tk.tokenize(v) : [];
        isVerb5.set(w, t.length === 1 && t[0].pos === '動詞' && /五段/.test(t[0].conjugated_type) && t[0].basic_form === v);
      }
      return isVerb5.get(w);
    };
    const span = (pg, a, b, kind, level, want, msg) => out.push({ pg, i: a.i, n: b.i + b.n - a.i, kind, level, want, msg });
    for (const pg of pages) for (const T of (pg.T = tokensOf(pg, tk))) T.forEach((t, k) => {
      const n = T[k + 1] || {};
      // ら抜き言葉(一段・カ変の動詞＋「れる」)。可能動詞＋「れる」は、れ足す言葉
      if (t.pos === '動詞' && t.pos_detail_1 === '自立' && /一段|カ変/.test(t.conjugated_type) && t.conjugated_form === '未然形' && n.pos === '動詞' && n.pos_detail_1 === '接尾' && n.basic_form === 'れる')
        if (potential(t.basic_form)) span(pg, t, n, 'ranuki', 'check', t.surface_form + n.surface_form.slice(1), '「れ足す言葉」の可能性があります（「行けれる」→「行ける」など）');
        else span(pg, t, n, 'ranuki', 'check', t.surface_form + 'ら' + n.surface_form, 'ら抜き言葉の可能性があります（「〜られる」）');
      if (t.pos === '動詞' && /^(見れる|来れる)$/.test(t.basic_form)) span(pg, t, t, 'ranuki', 'check', t.surface_form.replace(/^(見|来)れ/, '$1られ'), 'ら抜き言葉の可能性があります（「〜られる」）');
      // さ入れ言葉(五段の動詞＋「させる」)
      if (t.pos === '動詞' && /五段/.test(t.conjugated_type) && t.conjugated_form === '未然形' && n.pos === '動詞' && n.pos_detail_1 === '接尾' && n.basic_form === 'させる')
        span(pg, t, n, 'saire', 'check', t.surface_form + n.surface_form.slice(1), 'さ入れ言葉の可能性があります（「〜せる」）');
      // 助詞の続き方(「をが」「がを」「にを」など、格助詞の「が」「を」がほかの格助詞と続くもの。同じ助詞の重なり「をを」は決まった言い方の一覧で見る)
      const cs = x => x.pos === '助詞' && x.pos_detail_1 === '格助詞';
      if (cs(t) && cs(n) && t.surface_form !== n.surface_form && ((/^[がを]$/.test(t.surface_form) && /^[がをにへで]$/.test(n.surface_form)) || (/^[にへで]$/.test(t.surface_form) && /^[がを]$/.test(n.surface_form))))
        span(pg, t, n, 'particle', 'need', '', '助詞の続き方がおかしい可能性があります');
      // 助詞の重なり(「をを」「がが」など、同じ助詞が続くもの)
      if (t.pos === '助詞' && n.pos === '助詞' && t.surface_form === n.surface_form && /^[をがにでへのとも]$/.test(t.surface_form)) span(pg, t, n, 'dup', 'need', t.surface_form, '助詞が重なっています');
      // 助動詞の重なり(「ありますます」)
      if (t.pos === '助動詞' && n.pos === '助動詞' && t.surface_form === n.surface_form && /^(ます|です|まし|でし)$/.test(t.surface_form)) span(pg, t, n, 'dup', 'need', t.surface_form, '同じ言葉が重なっています');
      // 語の並びの重なり(「ご利用ご利用」など。かなを含むもの。漢字だけ・カタカナだけのものは決まった言い方の一覧で見る)。同じ文字列のまとまりの中だけ
      for (let L = 1; L <= 3 && k + 2 * L <= T.length; L++) {
        const A = T.slice(k, k + L), B2 = T.slice(k + L, k + 2 * L);
        if (A.some((x, j) => x.surface_form !== B2[j].surface_form)) continue;
        const w = A.map(x => x.surface_form).join('');
        if (!JA.test(w) || !/\p{Script=Hiragana}/u.test(w) || !A.some(x => /名詞|動詞|形容詞/.test(x.pos) && x.surface_form.length >= 2) || redup(w)) continue;
        if (new Set(pg.at.slice(t.i, t.i + 2 * w.length).map(j => pg.B.chars[j].it)).size !== 1) continue;
        span(pg, t, B2[L - 1], 'dup', 'check', w, `「${w}」が2回続いています`); break;
      }
      // 「使い安い」→「使いやすい」(動詞の連用形＋「安い」。「高い安い」のような形容詞の並びは除く)
      if (t.pos === '形容詞' && t.basic_form === '安い' && k > 0) {
        const p = T[k - 1], stem = p.pos === '動詞' && p.conjugated_form === '連用形' ? true : p.pos === '名詞' && /^\p{Script=Han}+[いきしちにひみりぎじびえけせてねめれげべ]$/u.test(p.surface_form) && (tk.tokenize(p.surface_form + 'ます')[0] || {}).pos === '動詞';
        if (stem && t.surface_form.startsWith('安')) out.push({ pg, i: t.i, n: 1, kind: 'misuse', level: 'need', want: 'やす', msg: '「〜やすい」の誤りです（「使いやすい」など）' });
      }
      // 「〜たり」が文の中に1つだけ(「〜たりする」は除く)
      if (t.pos === '助詞' && t.pos_detail_1 === '並立助詞' && /^(たり|だり)$/.test(t.surface_form)) {
        let a = k, b = k; while (a > 0 && !/[。！？!?]/.test(T[a - 1].surface_form)) a--; while (b < T.length - 1 && !/[。！？!?]/.test(T[b + 1].surface_form)) b++;
        let m = k + 1; while (T[m] && T[m].pos === '助詞') m++;
        if (T.slice(a, b + 1).filter(x => x.pos === '助詞' && x.pos_detail_1 === '並立助詞' && /^(たり|だり)$/.test(x.surface_form)).length === 1 && !(T[m] && T[m].basic_form === 'する'))
          span(pg, t, t, 'tari', 'check', '', '「〜たり」は「〜たり、〜たり（する）」と並べるのが一般的です');
      }
    });
    return out;
  }
  // 表記ゆれ(辞書の読み): 読みと品詞が同じ語で、送りがなだけが違う・漢字とかなが違う書き方が混ざっているもの
  //   読みが同じでも漢字が違う語(「機会」と「機械」)は数えない。送りがなを省いた書き方のあとに漢字が続くもの(複合語「取扱説明書」)、
  //   「て・で」のあとの動詞(補助動詞「〜ていく」「〜てみる」)と「〜について」「〜によって」「〜にとって」などの動詞は、かなで書くのがふつうなので数えない。一覧(YURE)で見る組は除く
  // base(基本形)を surf(活用した形)にしたのと同じ変え方で、to(別の書き方の基本形)を変える(「分かる」→「分かり」なら「わかる」→「わかり」)
  function conjAs(base, surf, to) {
    let p = 0; while (p < base.length && p < surf.length && base[p] === surf[p]) p++;
    const tb = base.slice(p), ts = surf.slice(p);
    if (!tb) return to + ts;
    return to.endsWith(tb) ? to.slice(0, to.length - tb.length) + ts : '';   // そろえられないときは候補を出さない
  }
  // 異字同訓: 読みが同じで、意味によって漢字を使い分ける語(文化審議会国語分科会「「異字同訓」の漢字の使い分け例（報告）」
  //   (平成26年)の収録項目133の読みと漢字。形容動詞の語幹「あたたか」「やわらか」を加えた)。読み(カタカナ) → 漢字
  //   かなで書いた語は、どの漢字の語に当たるか決められない(「時間がかかる」は「係る」ではない)。漢字の書き方と組にするときは、
  //   候補を出さず、意味で漢字を使い分ける語であることを添える
  const IJI = new Map('あう:会合遭 かえす:返帰 かえる:返帰変換替代 あからむ:赤明 かえりみる:顧省 あがる:上揚挙 あげる:上揚挙 あく:明空開 あける:明空開 かわる:変換替代 あし:足脚 かおり:香薫 かおる:香薫 あたい:値価 かかる:掛懸架係賭 かける:掛懸架係賭 かく:書描 あたたかい:温暖 あたたかだ:温暖 あたたか:温暖 あたたまる:温暖 あたためる:温暖 かげ:陰影 あつい:熱暑 かた:形型 あてる:当充宛 かたい:堅固硬 あと:後跡痕 かま:釜窯 かわ:皮革 あぶら:油脂 かわく:乾渇 あやしい:怪妖 あやまる:誤謝 きく:聞聴利効 あらい:荒粗 あらわす:表現著 あらわれる:表現著 きる:切斬 ある:有在 きわまる:窮極究 きわめる:窮極究 あわせる:合併 こう:請乞 いく:行逝 ゆく:行逝 こえる:越超 こす:越超 いたむ:痛傷悼 いためる:痛傷悼 こたえる:答応 いる:入要 こむ:混込 うける:受請 うた:歌唄 うたう:歌謡 うつ:打討撃 さがす:探捜 うつす:写映 うつる:写映 さく:裂割 うまれる:生産 うむ:生産 うれい:憂愁 うれえる:憂愁 さげる:下提 おかす:犯侵冒 さす:差指刺挿 おくる:送贈 さます:覚冷 さめる:覚冷 おくれる:遅後 さわる:触障 しずまる:静鎮沈 しずめる:静鎮沈 おこす:起興 おこる:起興 しぼる:絞搾 おさえる:押抑 しまる:締絞閉 しめる:締絞閉 おさまる:収納治修 おさめる:収納治修 すすめる:進勧薦 おす:押推 する:刷擦 おそれ:恐畏虞 おそれる:恐畏虞 すわる:座据 おどる:踊躍 おもて:表面 せめる:攻責 おりる:降下卸 おろす:降下卸 そう:沿添 そなえる:備供 はな:花華 はなす:離放 はなれる:離放 たえる:耐堪 はやい:早速 はやまる:早速 はやめる:早速 たずねる:尋訪 はる:張貼 たたかう:戦闘 ひく:引弾 たつ:断絶裁立建 たてる:立建 ふえる:増殖 ふやす:増殖 ふく:吹噴 とうとぶ:尊貴 ふける:更老 たま:玉球弾 ふね:船舟 ふるう:振震奮 つかう:使遣 ほか:外他 つく:付着就 つける:付着就 つぐ:次継接 つくる:作造創 つつしむ:慎謹 つとまる:勤務努 つとめる:勤務努 まざる:交混 まじる:交混 まぜる:交混 とかす:解溶 とく:解溶 とける:解溶 まち:町街 ととのう:整調 ととのえる:整調 まるい:丸円 とぶ:飛跳 まわり:回周 とまる:止留泊 とめる:止留泊 みる:見診 とらえる:捕捉 もと:下元本基 とる:取採執捕撮 や:屋家 ない:無亡 やさしい:優易 なおす:直治 なおる:直治 やぶれる:破敗 なか:中仲 やわらかい:柔軟 やわらかだ:柔軟 やわらか:柔軟 ながい:長永 よ:世代 ならう:習倣 よい:良善 におい:匂臭 におう:匂臭 よむ:読詠 のせる:乗載 のる:乗載 のぞむ:望臨 のばす:伸延 のびる:伸延 のべる:伸延 のぼる:上登昇 わかれる:分別 わく:沸湧 わざ:技業 わずらう:煩患 はえ:映栄 はえる:映栄 はかる:図計測量謀諮 はじまる:初始 はじめ:初始 はじめて:初始 はじめる:初始'.split(' ').map(x => { const [r, k] = x.split(':'); return [[...r].map(c => String.fromCharCode(c.charCodeAt(0) + 0x60)).join(''), [...k]]; }));
  function yureDict(pages, tk) {
    const reads = new Map(), readOf = w => { if (!reads.has(w)) { const t = tk.tokenize(w); reads.set(w, t.length === 1 ? t[0].reading : null); } return reads.get(w); };
    const groups = new Map(), han = w => [...w].filter(c => /\p{Script=Han}/u.test(c)).join('');
    for (const pg of pages) for (const T of pg.T || []) T.forEach((t, k) => {
      if (!/^(名詞|動詞|形容詞|副詞|接続詞|連体詞)$/.test(t.pos) || /固有名詞|数|接尾|代名詞|接続詞的/.test(t.pos_detail_1) || t.word_type !== 'KNOWN' || t.basic_form === '*') return;
      if (!JA.test(t.surface_form) || !JA.test(t.basic_form)) return;
      if (/\p{Script=Han}$/u.test(t.surface_form) && /\p{Script=Han}/u.test(pg.s[t.i + t.n] || '')) return;
      const p = T[k - 1];
      if (t.pos === '動詞' && p && p.pos === '助詞' && p.pos_detail_1 === '接続助詞' && /^(て|で)$/.test(p.surface_form)) return;
      if (t.pos === '動詞' && p && p.surface_form === 'に' && /^(つく|よる|とる|わたる|かける)$/.test(t.basic_form)) return;   // 「〜について」「〜によって」「〜にとって」など(かなで書く言い方)
      const r = readOf(t.basic_form); if (!r) return;
      const key = r + '|' + t.pos + '|' + t.pos_detail_1;
      if (!groups.has(key)) groups.set(key, new Map());
      const g = groups.get(key); if (!g.has(t.basic_form)) g.set(t.basic_form, []); g.get(t.basic_form).push({ pg, i: t.i, n: t.n, w: t.surface_form, cf: t.conjugated_form });
    });
    const out = [];
    for (const [key, g] of groups) {
      if (g.size < 2) continue;
      //   組にするのは、片方の漢字がもう片方の漢字に順に含まれるもの(「拭き取る」と「ふき取る」「ふきとる」、「出来る」と「できる」)
      const sub = (a, b) => { let j = 0; for (const c of b) if (c === a[j]) j++; return j === a.length; };
      const ws = [...g.keys()], pair = (A, B) => sub(han(A), han(B)) || sub(han(B), han(A));
      const use = ws.filter(A => ws.some(B => B !== A && pair(A, B)));
      if (use.length < 2) continue;
      const surf = new Set(use.flatMap(w => g.get(w).map(x => x.w)));
      if (YURE.some(y => y.filter(w => surf.has(w)).length >= 2)) continue;   // 一覧で見る組
      const xs = use.map(w => ({ w, xs: g.get(w) })).sort((a, b) => a.xs.length - b.xs.length);
      // 候補は、表示する所(少ないほうの書き方の最初の所)と同じ活用形にした、多いほうの書き方(「分かり」→「わかり」。基本形の「わかる」ではない)
      const top = xs[xs.length - 1], x0 = xs[0].xs[0], same = top.xs.find(y => y.cf === x0.cf);
      const iji = IJI.get(key.split('|')[0]), kana = use.find(w => !han(w)), amb = iji && kana && use.some(w => han(w));
      const note = amb ? `（かなの「${kana}」は、意味によって漢字（${iji.join('・')}）を使い分ける語です。同じ語か確かめてください）` : '';
      out.push({ first: xs[0].xs[0], kind: 'yure', level: 'check', want: amb ? '' : same ? same.w : conjAs(xs[0].w, x0.w, top.w), ...grouped('書き方が混ざっています：', xs.slice().reverse(), note) });
    }
    return out;
  }

  // ---- 成果物全体で見る書き方の混ざり・カタカナ語の1字違い(辞書を使わない) ----
  const KANA_N = s => s.replace(/ヴァ/g, 'バ').replace(/ヴィ/g, 'ビ').replace(/ヴェ/g, 'ベ').replace(/ヴォ/g, 'ボ').replace(/ヴ/g, 'ブ').replace(/ウィ/g, 'ウイ').replace(/ウェ/g, 'ウエ').replace(/ウォ/g, 'ウオ');
  function lev(a, b) {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  function mixes(pages) {
    const out = [], find = re => pages.flatMap(pg => [...pg.s.matchAll(re)].map(m => ({ pg, i: m.index, n: m[0].length, w: m[0] })));
    const minor = (a, b) => (a.length <= b.length ? [a, b] : [b, a]);
    // カタカナ語: ヴ・ウィなどの書き方の混ざり(「バイオリン」と「ヴァイオリン」)と、1字だけ違う語(誤字?)
    const kata = new Map(); for (const h of find(/\p{Script=Katakana}[\p{Script=Katakana}ー]{2,}/gu)) { if (!kata.has(h.w)) kata.set(h.w, []); kata.get(h.w).push(h); }
    const byN = new Map(); for (const w of kata.keys()) { const k = KANA_N(w); if (!byN.has(k)) byN.set(k, []); byN.get(k).push(w); }
    for (const ws of byN.values()) if (ws.length >= 2) {
      const xs = ws.map(w => ({ w, xs: kata.get(w) })).sort((a, b) => a.xs.length - b.xs.length);
      out.push({ first: xs[0].xs[0], kind: 'yure', level: 'check', want: xs[xs.length - 1].w, ...grouped('書き方が混ざっています：', xs.slice().reverse()) });
    }
    for (const [w, xs] of kata) {
      if (xs.length > 1 || w.length < 5) continue;
      const best = [...kata].filter(([v, ys]) => ys.length >= 2 && v !== w && Math.abs(v.length - w.length) <= 1 && v.replace(/ー/g, '') !== w.replace(/ー/g, '') && KANA_N(v) !== KANA_N(w) && lev(w, v) === 1).sort((a, b) => b[1].length - a[1].length)[0];
      if (best) out.push({ kind: 'typo', level: 'check', want: best[0], ...grouped('1字だけ違うカタカナ語があります：', [{ w, xs }, { w: best[0], xs: best[1] }], '（誤字でないか確認）') });
    }
    // 金額の桁区切りのあるなし(「¥15,600」と「¥4820」。4桁以上の金額だけ)
    const yen = find(/[¥￥]\s*[\d０-９][\d０-９,，]*[\d０-９]|[\d０-９][\d０-９,，]*[\d０-９]\s*円/g).filter(h => h.w.replace(/[^\d０-９]/g, '').length >= 4);
    const comma = yen.filter(h => /[,，]/.test(h.w)), plain = yen.filter(h => !/[,，]/.test(h.w));
    const [ya, yb] = minor(comma, plain);
    if (ya.length && yb.length) out.push({ first: ya[0], kind: 'yure', level: 'check', want: '', ...grouped('金額の桁区切りの「,」のあるなしが混ざっています：', [
      { w: '桁区切りあり', xs: comma, before: 'あり' }, { w: '桁区切りなし', xs: plain, before: 'なし' },
    ]) });
    // 句読点(「、。」と「，．」。日本語の文の中のものだけ)
    const ten = find(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[，．]/gu), maru = find(/[、。]/g);
    const [pa, pb] = minor(ten, maru);
    const PUNCT = { '，': '、', '．': '。', '、': '，', '。': '．' };
    if (pa.length && pb.length) out.push({ first: pa[0], kind: 'yure', level: 'check', want: PUNCT[pa[0].w] || '', ...grouped('句読点の書き方が混ざっています：', [{ w: '、。', xs: maru }, { w: '，．', xs: ten }]) });
    return out;
  }

  // ---- 表記ゆれ(成果物全体で、同じ語の書き方が混ざっているもの) ----
  //   送りがなを省いた書き方(「申込」など)は、うしろに漢字が続くとき(「申込書」「取扱店」など、複合語の決まった書き方)は数えない
  const YURE = [
    ['問い合わせ', '問合せ', '問い合せ', '問合わせ'], ['申し込み', '申込み', '申込'], ['受け付け', '受付け'], ['取り扱い', '取扱い', '取扱'],
    ['売り切れ', '売切れ', '売切'], ['引き換え', '引換え', '引換'], ['振り込み', '振込み', '振込'],
    ['ください', '下さい'], ['いたします', '致します'], ['できる', '出来る'], ['および', '及び'], ['または', '又は'], ['ならびに', '並びに'], ['すべて', '全て'],
  ];
  function yure(pages) {
    const out = [];
    const hits = w => pages.flatMap(pg => [...pg.s.matchAll(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (/\p{Script=Han}$/u.test(w) ? '(?!\\p{Script=Han})' : ''), 'gu'))].map(m => ({ pg, i: m.index, n: w.length })));
    for (const g of YURE) {
      const found = g.map(w => ({ w, xs: hits(w) })).filter(x => x.xs.length);
      if (found.length < 2) continue;
      // 長い書き方に含まれる短い書き方は数えない(「申し込み」の中の「申込」はない、「問い合わせ」の中の「問合せ」はない、など)
      const xs = found.map(x => ({ ...x, xs: x.xs.filter(h => !found.some(y => y.w.length > x.w.length && y.w.includes(x.w) && y.xs.some(z => z.pg === h.pg && z.i <= h.i && h.i < z.i + z.n))) })).filter(x => x.xs.length);
      if (xs.length < 2) continue;
      const minor = xs.slice().sort((a, b) => a.xs.length - b.xs.length);
      out.push({ first: minor[0].xs[0], kind: 'yure', level: 'check', want: minor[minor.length - 1].w, ...grouped('書き方が混ざっています：', xs) });
    }
    // カタカナ語の長音のあるなし(「サーバ」と「サーバー」)
    const kata = new Map();
    pages.forEach(pg => { for (const m of pg.s.matchAll(/\p{Script=Katakana}[\p{Script=Katakana}ー]{2,}/gu)) { const k = m[0]; if (!kata.has(k)) kata.set(k, []); kata.get(k).push({ pg, i: m.index, n: k.length }); } });
    for (const [k, xs] of kata) if (k.endsWith('ー') && kata.has(k.slice(0, -1)) && !/ー{2}/.test(k)) {
      const ys = kata.get(k.slice(0, -1)).filter(h => h.pg.s[h.i + h.n] !== 'ー');
      if (ys.length) out.push({ kind: 'yure', level: 'check', want: k, ...grouped('書き方が混ざっています：', [{ w: k.slice(0, -1), xs: ys }, { w: k, xs }]) });
    }
    // 全角と半角の数字・英字(同じ書き方の語が、全角と半角で混ざっているもの)
    const words = new Map();
    //   数字だけの語は見ない(カタログでは、文字データの全角・半角が見た目と合わないことが多い)。1語の中で混ざっているもの(文字データの癖)も見ない
    pages.forEach(pg => {
      for (const m of pg.s.matchAll(/[0-9A-Za-z０-９Ａ-Ｚａ-ｚ][0-9A-Za-z０-９Ａ-Ｚａ-ｚ,，.．]*/g)) {
        const k = nfkc(m[0]);
        if (!/[A-Za-z]{2,}/.test(k) || (/[0-9A-Za-z]/.test(m[0]) && /[０-９Ａ-Ｚａ-ｚ]/.test(m[0]))) continue;
        if (!words.has(k)) words.set(k, new Map());
        const v = words.get(k); if (!v.has(m[0])) v.set(m[0], []); v.get(m[0]).push({ pg, i: m.index, n: m[0].length });
      }
    });
    for (const [k, v] of words) if (v.size >= 2) out.push({ first: [...v].find(([w]) => w !== k)[1][0], kind: 'yure', level: 'check', want: k, ...grouped('全角と半角が混ざっています：', [...v].map(([w, xs]) => ({ w, xs }))) });
    return out;
  }

  // ---- 価格: 同じ品番の価格の食い違い(確認だけ)・税込と税抜の計算(直す必要がありそう) ----
  //   価格: 「¥」が前にあるか「円」が後ろにある数字。品番: 英大文字で始まり、2桁以上の数字を含む5字以上の語(「KX-2041A」)
  //   価格の種類: 価格のすぐ前の言葉(「税込」「税抜」「本体」「特価」など)か、すぐ後ろの「（税込）」「（税抜）」「＋税」。
  //   言葉のない表の価格は、同じ列の上にある見出し(「希望小売価格（税込）」など)の言葉で決める
  const fmtYen = v => v.toLocaleString('en-US') + '円';
  const LABEL_BEFORE = /(メーカー希望小売|希望小売|消費税込|税込|税抜|税別|本体|総額|通常|定価|特価|セール|会員|セット|単品|販売)(?:み|き)?(?:価格)?\s*[:：]?\s*$/;
  const LABEL_AFTER = /^\s*(?:[(（]\s*(税込|税抜|税別|本体)(?:み|き)?(?:価格)?\s*[)）]|[+＋]\s*(税))/;
  const classOf = w => (!w ? '' : /^(税込|消費税込|総額)$/.test(w) ? 'incl' : /^(税抜|税別|本体|税)$/.test(w) ? 'excl' : /^(メーカー希望小売|希望小売|通常|定価|販売)$/.test(w) ? '' : 'o:' + w);
  const CLASS_NAME = { incl: '税込', excl: '税抜' };
  // ページのまとまり(段落・表のセル)ごとの価格・品番
  function priceUnits(pg) {
    const t = nfkc(pg.s), units = [];
    for (let b0 = 0, e = t.indexOf('\u0000'); e >= 0; b0 = e + 1, e = t.indexOf('\u0000', b0)) {
      const u = { pg, s: t.slice(b0, e), at: b0, box: boxOf(pg.B, pg.at, b0, e - b0), prices: [], codes: [] };
      if (!u.box) continue;
      for (const m of u.s.matchAll(/(?<![\dA-Za-z.,\-])(¥\s*)?(\d{1,3}(?:,\d{3})+|\d+)(\s*円)?(?![\d,])/g)) {
        if (!m[1] && !m[3]) continue;
        const before = u.s.slice(Math.max(0, m.index - 10), m.index), after = u.s.slice(m.index + m[0].length), lb = LABEL_BEFORE.exec(before), la = LABEL_AFTER.exec(after);
        u.prices.push({ i: b0 + m.index, n: m[0].length, v: +m[2].replace(/,/g, ''), w: m[0], label: lb ? lb[1] : la ? la[1] || la[2] : '', box: boxOf(pg.B, pg.at, b0 + m.index, m[0].length) });
      }
      for (const m of u.s.matchAll(/(?<![A-Za-z0-9\-])[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*(?![A-Za-z0-9\-])/g)) {
        if (m[0].length >= 5 && (m[0].match(/\d/g) || []).length >= 2) u.codes.push({ i: b0 + m.index, n: m[0].length, w: m[0], box: boxOf(pg.B, pg.at, b0 + m.index, m[0].length) });
      }
      units.push(u);
    }
    return units;
  }
  const cyOf = b => (b[1] + b[3]) / 2, hOf = b => Math.max(1, b[3] - b[1]);
  const sameRow = (a, b) => Math.abs(cyOf(a) - cyOf(b)) < 0.5 * Math.min(hOf(a), hOf(b));
  //   言葉のない価格の種類を、同じ列の上の見出しから決める(上にたどり、価格のないまとまりで最初に当たったもの)
  function headerClass(units, p) {
    const col = units.filter(u => u.box[3] <= p.box[1] + 1 && Math.min(u.box[2], p.box[2]) - Math.max(u.box[0], p.box[0]) > 0.5 * Math.min(u.box[2] - u.box[0], p.box[2] - p.box[0])).sort((a, b) => b.box[3] - a.box[3]);
    for (const u of col) {
      if (u.prices.length) continue;
      const m = /(税込|消費税込|税抜|税別|本体)/.exec(u.s);
      return m ? classOf(m[1]) : '';
    }
    return '';
  }
  function prices(pages, pname) {
    const out = [], byKey = new Map(), U = pages.map(priceUnits);
    //   8%(軽減税率)の計算は、どこかのページに「8%」「軽減税率」の記載があるときだけ認める(10%の誤りを見逃さないように)
    const allow8 = pages.some(pg => /8\s*%|軽減税率/.test(nfkc(pg.s)));
    pages.forEach((pg, n) => {
      const units = U[n];
      // 税込と税抜の計算: 同じまとまりですぐ並ぶ2つの価格(間はかっこ・区切り・「税込」などの言葉だけ)のうち、一方が税込・他方が税抜のもの
      //   (言葉のない方は、もう一方の反対とみなす)。うしろの価格に「以上」「以下」などが続くもの(条件の金額)は組にしない
      for (const u of units) for (let k = 0; k + 1 < u.prices.length; k++) {
        const a = u.prices[k], b = u.prices[k + 1], mid = u.s.slice(a.i + a.n - u.at, b.i - u.at), tail = u.s.slice(b.i + b.n - u.at);
        if (!/^\s*(?:[+＋]\s*税)?\s*[(（\/／・]?\s*(?:(?:税込|税抜|本体|税別|消費税込)(?:み|き)?(?:価格)?\s*[:：]?)?\s*$/.test(mid) || /^\s*(?:以上|以下|未満|から|より|[〜~])/.test(tail)) continue;
        let ca = classOf(a.label), cb = classOf(b.label);
        if (ca === '' && cb === 'incl') ca = 'excl'; else if (ca === '' && cb === 'excl') ca = 'incl';
        if (cb === '' && ca === 'incl') cb = 'excl'; else if (cb === '' && ca === 'excl') cb = 'incl';
        if (!((ca === 'incl' && cb === 'excl') || (ca === 'excl' && cb === 'incl'))) continue;
        const inc = ca === 'incl' ? a : b, exc = ca === 'incl' ? b : a, rates = allow8 ? [110, 108] : [110];
        const near = (x, r) => [Math.floor(x * r / 100), Math.round(x * r / 100), Math.ceil(x * r / 100)];
        const back = (x, r) => [Math.floor(x * 100 / r), Math.round(x * 100 / r), Math.ceil(x * 100 / r)];
        if (rates.some(r => near(exc.v, r).includes(inc.v) || back(inc.v, r).includes(exc.v))) continue;
        out.push({ pg, i: inc.i, n: inc.n, kind: 'tax', level: 'need', want: '', msg: `税抜${fmtYen(exc.v)}の消費税10%込みは${fmtYen(Math.floor(exc.v * 1.1 + 1e-9))}${allow8 ? `（8%なら${fmtYen(Math.floor(exc.v * 1.08 + 1e-9))}）` : ''}で、税込${fmtYen(inc.v)}と合いません（税込から求めた税抜は${fmtYen(Math.round(inc.v / 1.1))}）` });
      }
      // 品番と価格の組: 品番が1つだけのまとまりで、品番のあと30字以内の最初の価格。まとまりに価格がなければ、同じ行の右にある、
      //   価格のあるいちばん近いまとまり(表の行。どちらも表のセルのような短いまとまりのときだけ: 2段組みの別の段の価格と組にしない)
      for (const u of units) {
        if (u.codes.length !== 1) continue;
        const c = u.codes[0];
        let p = u.prices.find(x => x.i > c.i && x.i - (c.i + c.n) <= 30);
        if (!p) {
          if (u.prices.length || u.s.length > 40) continue;
          const right = units.filter(v => v !== u && sameRow(v.box, c.box) && v.box[0] >= c.box[2] - 1).sort((a, b) => a.box[0] - b.box[0]);
          const v = right.find(v => v.prices.length || v.codes.length);
          if (!v || v.codes.length || v.s.length > 30) continue;   // 右に先に別の品番がある行・長い文のまとまりは、組にしない
          p = v.prices[0];
        }
        const cls = classOf(p.label) || (p.label ? '' : headerClass(units, p));
        const key = c.w + '\u0001' + cls;
        if (!byKey.has(key)) byKey.set(key, { code: c.w, cls, xs: [] });
        byKey.get(key).xs.push({ pg, i: p.i, n: p.n, v: p.v });
      }
    });
    for (const { code, cls, xs } of byKey.values()) {
      const byV = new Map(); for (const x of xs) { if (!byV.has(x.v)) byV.set(x.v, []); byV.get(x.v).push(x); }
      if (byV.size < 2) continue;
      const vs = [...byV].sort((a, b) => a[1].length - b[1].length), top = vs[vs.length - 1], tie = vs.length > 1 && vs[vs.length - 2][1].length === top[1].length;
      //   別のページにもあるときは、価格ごとにページを添える(項目の枠は、代表の所のページの分だけ示すため)
      const many = new Set(xs.map(x => x.pg.q)).size > 1, at = ys => (many ? `（${[...new Set(ys.map(y => y.pg.q))].map(q => (pname ? pname(q) : `${q + 1}ページ`)).join('・')}）` : '');
      out.push({ first: vs[0][1][0], kind: 'price', level: 'check', want: tie ? '' : fmtYen(top[0]),
        ...grouped(`同じ品番「${code}」の${CLASS_NAME[cls] || (cls.startsWith('o:') ? cls.slice(2) : '')}価格が違います：`,
          vs.slice().reverse().map(([v, xs]) => ({ w: fmtYen(v), xs, after: at(xs) })), '（意図した違いでないか確認）') });
    }
    return out;
  }

  // ---- 注記番号(「※1」)と注記の対応・番号の抜け、丸数字の番号の抜け ----
  //   行の頭の「※1」は注記(説明)、それ以外の「※1」は本文からの参照とみなす。「※1個」「※2回」のように数のあとに単位が続くものは注記番号としない
  //   参照した番号の注記がどのページにもないもの(「※」と「*」は同じとみなす): 直す必要がありそう
  //   同じページの注記の番号の飛び・重なり: 確認だけ。並びの順番でなく数で見る(2段組み・PDFの中の文字列の順番の違いで、並びが入れ替わって見えても出さない):
  //   そのページのいちばん小さい番号(前のページから続く番号もある)から順に、ある番号の数が1つ前の番号の数より多ければ、1つ前の番号が足りない
  //   丸数字(①〜⑳。行の頭か空白のあとにあるもの＝箇条書きの番号)の飛び・重なり・戻り: 確認だけ(listNos)
  const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  function numGaps(pg, xs, kind, name) {
    const out = [], cnt = new Map();
    for (const x of xs) cnt.set(x.num, (cnt.get(x.num) || 0) + 1);
    if (!cnt.size) return out;
    const lo = Math.min(...cnt.keys()), hi = Math.max(...cnt.keys());
    for (let k = lo + 1; k <= hi; k++) {
      const c = cnt.get(k) || 0, p = cnt.get(k - 1) || 0;
      if (c <= p) continue;
      const x = xs.find(y => y.num === k);
      out.push(p === 0 ? { pg, i: x.i, n: x.n, kind, level: 'check', want: kind === 'listno' ? name(k - 1) : '', msg: `番号が飛んでいます（${name(k - 1)}がありません）` }
        : { pg, i: x.i, n: x.n, kind, level: 'check', want: '', msg: `同じ番号が${c}つあります（${name(k)}。${name(k - 1)}は${p}つ）` });
    }
    return out;
  }
  //   丸数字の並び: 紙面の位置で決める(PDFの中の文字列の順番によらない)。縦の並び: 左の位置がそろい(字の半分まで)、字の3つ分までの間で
  //   上下に続くもの(間に、番号より左から始まる行(見出し・文)があれば切る)。横の並び: 同じまとまりの同じ行。並びの中で、番号が1つずつ増えていない所を出す
  function listNos(pg) {
    const out = [], items = [];
    for (const m of pg.s.matchAll(new RegExp(`[${CIRC}]`, 'g'))) {
      const j = pg.at[m.index], c = j >= 0 ? pg.B.chars[j] : null;
      if (/^[〜～~\-－ー・、とや]/.test(pg.s[m.index + 1] || '') || CIRC.includes(pg.s[m.index + 1] || '')) continue;   // 「①〜③」「①と②」は番号の参照
      if (c && (pg.ls.has(m.index) || pg.s[m.index - 1] === '\u0000' || c.sp || c.brk)) items.push({ i: m.index, num: CIRC.indexOf(m[0]) + 1, box: c.box, blk: pg.s.lastIndexOf('\u0000', m.index), c: m[0] });
    }
    if (items.length < 2) return out;
    //   番号でない行の頭(見出し・文)の位置
    const heads = [...pg.ls].filter(i => pg.at[i] >= 0 && !CIRC.includes(pg.s[i])).map(i => pg.B.chars[pg.at[i]].box);
    const sz = x => Math.max(1, x.box[3] - x.box[1]), done = new Set(), runs = [];
    const byY = items.slice().sort((a, b) => a.box[1] - b.box[1]);
    for (const a of byY) {
      if (done.has(a)) continue;
      const run = [a]; done.add(a);
      for (let cur = a; ;) {
        const s = sz(cur), nx = byY.find(b => !done.has(b) && Math.abs(b.box[0] - cur.box[0]) <= 0.5 * s && b.box[1] > cur.box[1] + 0.5 * s && b.box[1] - cur.box[3] <= 3 * s);
        if (!nx || heads.some(h => h[1] > cur.box[3] - 0.2 * s && h[3] < nx.box[1] + 0.2 * s && h[0] <= cur.box[0] + 0.3 * s && h[2] > cur.box[0] - 20 * s)) break;
        run.push(nx); done.add(nx); cur = nx;
      }
      if (run.length >= 2) runs.push(run); else done.delete(a);
    }
    //   横の並び(縦の並びに入らなかった番号)
    const rest = items.filter(x => !done.has(x)), rows = new Map();
    for (const x of rest) { const k = x.blk + ':' + Math.round(PC.center(x.box)[1] / (0.5 * sz(x))); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(x); }
    for (const r of rows.values()) if (r.length >= 2) runs.push(r.sort((a, b) => a.box[0] - b.box[0]));
    for (const run of runs) for (let k = 1; k < run.length; k++) {
      const p = run[k - 1].num, x = run[k];
      if (x.num === p + 1) continue;
      const msg = x.num === p ? `同じ番号が続いています（${x.c}）` : x.num > p + 1 ? `番号が飛んでいます（${CIRC[p]}がありません）` : `番号が戻っています（${CIRC[p - 1]}のあとに${x.c}）`;
      out.push({ pg, i: x.i, n: 1, kind: 'listno', level: 'check', want: x.num > p + 1 || x.num < p ? CIRC[p] || '' : '', msg });
    }
    return out;
  }
  function noteRefs(pages) {
    const out = [], defs = [], refs = [];
    for (const pg of pages) {
      const t = nfkc(pg.s), mine = [];
      for (const m of t.matchAll(/(?<!\d)([※*])\s?(\d{1,2})(?![\d,.])(?![個本枚台回日年月時分秒円%名人件点倍度ヶか箇]|[cmkg]m|kg|mL|ml)/g)) {
        const x = { pg, i: m.index, n: m[0].length, mark: m[1], num: +m[2] };
        if (pg.ls.has(m.index) || t[m.index - 1] === '\u0000') { defs.push(x); mine.push(x); } else refs.push(x);
      }
      for (const mk of ['※', '*']) out.push(...numGaps(pg, mine.filter(x => x.mark === mk), 'noteref', k => mk + k));
      out.push(...listNos(pg));
    }
    for (const r of refs) if (!defs.some(d => d.num === r.num)) out.push({ pg: r.pg, i: r.i, n: r.n, kind: 'noteref', level: 'need', want: '', msg: `「${r.mark}${r.num}」の注記が見当たりません（注記の番号を確認してください）` });
    return out;
  }

  // pages: [{ q: 成果物のページ番号, B: 文字データ(PC.pageText) }] → 項目 [{ q, box(pt), groups, kind, level, show, want, msg, ctx }]
  //   tk: 形態素解析(PC.tokenizer()。読めなかったときは null で、辞書を使うチェックを行わない)。pname: 成果物のページ番号 → 画面に出すページの名前(「2ページ」)
  PC.jcheck = (pages, tk, pname) => {
    const E = edges(pages), P = pages.map(({ q, B }, n) => ({ q, B, ...textOf(B, E.skip[n]) }));
    const M2 = tk ? morph(P, tk) : P.flatMap(pg => [...pg.s.matchAll(RANUKI)].map(m => ({ pg, i: m.index, n: m[0].length, kind: 'ranuki', level: 'check', want: m[0].replace(/れ(る|ます|ません|ない|た|て)$/, 'られ$1'), msg: 'ら抜き言葉の可能性があります（「〜られる」）' })));
    let raw = [...dates(P), ...P.flatMap(parens), ...P.flatMap(pg => rules(pg, tk)), ...M2, ...(tk && PC.jgram ? PC.jgram(P) : []), ...P.flatMap(numbers), ...yure(P), ...(tk ? yureDict(P, tk) : []), ...mixes(P), ...prices(P, pname), ...noteRefs(P)];
    // 同じ所の同じ種類の項目は1つにする(決まった言い方の一覧と辞書の両方で見つかったもの)
    raw = raw.filter((r, k) => r.groups || !raw.some((o, j) => j < k && !o.groups && o.pg === r.pg && o.kind === r.kind && o.i < r.i + r.n && r.i < o.i + o.n));
    const out = [...E.found, ...(PC.echeck ? PC.echeck(P, E.skip) : [])];   // 英語(echeck.js)
    for (const r of raw) {
      if (r.groups) {
        const place = ({ pg, i, n }) => ({ q: pg.q, box: boxOf(pg.B, pg.at, i, n), show: pg.s.substr(i, n), ctx: ctxOf(pg.s, i, n) });
        const first = place(r.first || r.groups[0].xs[0]);
        const groups = r.groups.map(({ w, xs, offset }) => ({ label: w, offset, count: xs.length, items: xs.map(place).filter(h => h.box) }));
        out.push({ ...first, groups, kind: r.kind, level: r.level, want: r.want, msg: r.msg, count: groups.reduce((n, g) => n + g.count, 0) });
        continue;
      }
      const { pg, i, n } = r;
      out.push({ q: pg.q, box: boxOf(pg.B, pg.at, i, n), kind: r.kind, level: r.level, show: pg.s.substr(i, n), want: r.want, msg: r.msg, ctx: ctxOf(pg.s, i, n) });
    }
    out.forEach(x => { if (x.want === x.show) x.want = ''; });   // 候補が表示する字と同じなら出さない
    return out.filter(x => x.box);
  };
})();
