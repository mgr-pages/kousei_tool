// 画面: ファイルの選択 → 照合 → 一覧と画像で確認 → 確認結果の記録と出力
'use strict';
(function () {
  const $ = id => document.getElementById(id), esc = PC.esc;
  const isLeak = f => f.cat === 'D' && (f.check.includes('漏れ') || f.check === '未統一');
  const isLight = f => f.cat === 'B2' || (f.how || '').includes('引き出し線の可能性');
  // 確認が必要なものほど上に出す。need: 直す必要がありそうなもの
  const GROUPS = [
    // 指示どおりかを自動で判定できたもの: 指示どおりでない可能性(NG)は先頭に、指示どおり(OK)は一覧から外して「参考」へ
    { key: 'NG', label: '指示どおりになっていない', test: f => f.auto === 'ng', need: true },
    { key: 'OK', label: '自動で確認済み（指示どおり）', test: f => f.auto === 'ok', minor: true, auto: true },
    { key: 'OLD', label: '前回のまま（原稿のない部分）', test: f => f.oldSame, minor: true },
    //   仕上がり(トンボ)の外だけの変化: 印刷されない所なので数えない(一覧から外して「参考」へ。件数は結果の概要に添える)
    { key: 'OUT', label: '仕上がりの外（印刷されない所）の変化（数えていない）', test: f => f.outTrim && (f.fromOld || ['C2', 'C3', 'T', 'N', 'E', 'V'].includes(f.cat)), minor: true },
    // 原稿がなく旧版と比べたとき: 前回の成果物から変わった所(指示がないので、意図した変更かを確かめるもの)
    //   旧版から動かした範囲(1か所1件。中身が同じかを添える): 動かしただけで違いの項目が何十件にもならないように、ほかの変化と分けて示す
    //   同じ所をまとめた項目で、中に「直す必要がありそう」な成果物だけのチェックがあるもの(まとめても、重さは軽くしない)
    { key: 'MJ', label: '変わった所と誤りの可能性（同じ所の、前回からの変化と、成果物だけで見つけた誤りの可能性をまとめたもの）', test: f => !!(f.parts && f.parts.some(p => p.cat === 'J' && p.level === 'need' && enabledOne(p))), need: true },
    { key: 'MV', label: '移動した所（範囲と中身を確認）', test: f => f.fromOld === 'move' },
    { key: 'P', label: '前回から変わった所', test: f => !!f.fromOld && S.runMode === 'old' && f.cat !== 'V' },
    { key: 'B', label: '直っていない', test: f => f.cat === 'B', need: true },
    // 文字データのない所(アウトライン・画像の文字)を OCR で読んだ字がかかわる違い(読み違いのこともあるので分けて示す)
    { key: 'CO', label: '旧版と違う？（OCRで読んだ字）', test: f => f.cat === 'C2' && f.ocr, need: true },
    { key: 'C', label: '指示にない変更', test: f => (f.cat === 'C2' || f.cat === 'C3') && !f.textSame, need: true },
    { key: 'TO', label: '原稿と違う？（OCRで読んだ字）', test: f => (f.cat === 'T' || f.cat === 'N') && f.ocr, need: true },
    { key: 'T', label: '原稿と違う', test: f => f.cat === 'T' || f.cat === 'N', need: true },
    { key: 'D', label: '直し忘れ（全体・以下同様）', test: isLeak, need: true },
    // 「以下同様」と書いていない指示から推定した、同じ語のほかの所(指示が確かでないので「確認だけ」。語ごと・ページごとに1件)
    { key: 'D2', label: '以下同様なら直す所（推定）', test: f => f.cat === 'D' && !!f.guess },
    { key: 'E', label: '文字だけ違う', test: f => f.cat === 'E', need: true },
    { key: 'J', label: '成果物だけで見つけた誤り（端の切れ端・かっこ・日付など）', test: f => f.cat === 'J' && f.level === 'need', need: true },
    // 赤字の所に変化があるか、赤字に隠れて確かめられない所。直し忘れも混じるので「直った」と読める言い方をしない
    //   (絞り込みの札は（）の前だけを出すので、要確認であることは（）の外に書く)
    { key: 'A', label: '赤字あり・直ったか要確認（赤字と見比べる）', test: f => f.cat === 'A' || f.cat === 'A_IMG' },
    { key: 'K', label: '指示・書き込みの確認（人が判断）', test: f => f.cat === 'K' || f.cat === 'W' },
    { key: 'F', label: '読み取れない赤字', test: f => f.cat === 'F' },
    { key: 'C1', label: '全体・以下同様どおり', test: f => f.cat === 'C1' },
    { key: 'V', label: '全角・半角などの違い', test: f => f.cat === 'V' },
    { key: 'I', label: '原稿が画像の部分（目で確認）', test: f => f.cat === 'I' },
    // 文字が図形になっていて文字データのない所(ロゴなど): 文字としては確かめていない所(見た目で比べたページは除く)
    { key: 'U', label: '文字として確かめていない所（文字が図形）', test: f => f.cat === 'U' },
    { key: 'J2', label: '成果物だけで見つけた確認事項（表記ゆれなど）', test: f => f.cat === 'J' },
    { key: 'minor', label: '参考', test: () => true, minor: true },
  ];
  const groupOf = f => GROUPS.find(g => g.test(f));
  // ---- 詳細設定: チェックする項目(校正の観点ごと。既定はすべて選ぶ) ----
  //   外した項目は、結果の概要・一覧・ページの枠・CSVに出さない(照合はすべて行い、表示だけを絞る。照合のあとでも切り替えられる)
  //   項目は、上から順に最初に当てはまったものとする(表の商品ごとの照合・旧版から変わった所は、文字の違いより先に見る)
  const jk = (...ks) => f => f.cat === 'J' && ks.includes(f.j.kind);
  const OPTS = [
    ['範囲', [
      ['slug', '仕上がり（トンボ）の外の文字（ページ情報など）', f => !!f.outTrim],
    ]],
    ['原稿と照合する', [
      ['instr', '赤字が直っているか（直っていない・ママ／イキ）', f => ['B', 'B2', 'M'].includes(f.cat)],
      ['changed', '赤字あり・直ったか要確認の所（自動で確認したものを含む）', f => f.cat === 'A' || f.cat === 'A_IMG'],
      ['extra', '指示にない変更（赤字のない所の変化）', f => f.cat === 'C2' || f.cat === 'C3'],
      ['rule', '全体指示・以下同様の直し忘れ', f => f.cat === 'D' || f.cat === 'C1'],
      ['text', '原稿（ラフ・データ）と違う文字', f => f.cat === 'T' || f.cat === 'N'],
      ['rec', '表（商品マスタ）と商品ごとの照合', f => !!f.rec],
      ['merge', '差し込み印刷（名刺など）の行ごとの照合', f => !!f.merge || (f.cat === 'J' && f.j.kind === 'tmpl')],
      ['width', '全角・半角などの書き方の違い', f => f.cat === 'V'],
      ['look', '見た目が同じで文字データが違う字', f => f.cat === 'E'],
      ['note', '原稿の指示・コメント、成果物の書き込み（アタリなど）', f => f.cat === 'K' || f.cat === 'W'],
      ['unread', '読み取れない赤字・注記', f => ['F', 'F2', 'G', 'H'].includes(f.cat)],
      ['image', '原稿が画像の部分・原稿のない部分', f => f.cat === 'I'],
      ['shape', '文字が図形の所（文字として確かめていない所）', f => f.cat === 'U'],
      ['ocr', '文字データのない所（OCRで読んだ字）の違い', f => !!f.ocr],
    ]],
    ['旧版と比べる', [
      ['old', '旧版から変わった所・前回のまま（原稿のない部分）', f => !!f.fromOld || !!f.oldSame],
    ]],
    ['成果物だけでチェックする', [
      ['edge', 'ページの端・断裁で切れる文字', jk('edge')],
      ['date', '日付と曜日・存在しない日付', jk('date')],
      ['paren', 'かっこの閉じ忘れ', jk('paren')],
      ['dup', '言葉・助詞・句読点の重なり', jk('dup')],
      ['misuse', '誤用・誤字（決まった言い方）', jk('misuse')],
      ['okuri', '送りがなの誤り', jk('okuri')],
      ['particle', '助詞の続き方', jk('particle')],
      ['phone', '電話番号・郵便番号の形', jk('phone', 'zip')],
      ['tax', '税込・税抜の計算', jk('tax')],
      ['price', '同じ品番の価格の食い違い', jk('price')],
      ['noteref', '注記番号（※1）と注記の対応・番号の抜け', jk('noteref', 'listno')],
      ['yure', '表記ゆれ', jk('yure')],
      ['typo', 'カタカナ語の1字違い', jk('typo')],
      ['ranuki', 'ら抜き言葉・れ足す言葉', jk('ranuki')],
      ['saire', 'さ入れ言葉', jk('saire')],
      ['tari', '「〜たり」の並べ方', jk('tari')],
      ['keigo', '敬語', jk('keigo')],
      ['redund', '重複表現', jk('redund')],
      ['style', '文体の混在（です・ます と だ・である）', jk('style')],
      ['gram', '文法（二重否定・「を」や逆接の「が」の重なり・同じ接続詞の続き・「の」の続き）', jk('gram')],
      ['colloq', '話し言葉（い抜き言葉・「〜ちゃう」・「すごく」「〜けど」など）', jk('colloq')],
      ['hankana', '半角カナ', jk('hankana')],
      ['spell', '英語のつづり', jk('spell')],
      ['article', '英語の冠詞（a・an）', jk('article')],
    ]],
  ];
  //   仕上がりの外の項目は、どの種類でも「範囲」の設定で外せるよう、いちばん先に見る
  const OPT_ALL = OPTS.flatMap(([, xs]) => xs), FIRST = ['slug', 'ocr', 'rec', 'merge', 'old'], OPT_ORDER = [...FIRST, ...OPT_ALL.map(o => o[0]).filter(k => !FIRST.includes(k))].map(k => OPT_ALL.find(o => o[0] === k));
  const OPT_KEY = 'pc:opts';
  const optOff = (() => { try { const v = JSON.parse(localStorage.getItem(OPT_KEY) || '[]'); return new Set(Array.isArray(v) ? v : []); } catch (e) { return new Set(); } })();
  const optOf = f => OPT_ORDER.find(o => o[2](f));
  const enabledOne = f => { const o = optOf(f); return !o || !optOff.has(o[0]); };
  //   同じ所をまとめた項目: 中の項目のどれかが出す設定なら出す(仕上がりの外の項目は、項目全体で見る)。中身も、出す設定の項目だけを見せる
  const enabled = f => (f.parts && f.parts.length > 1 ? !(f.outTrim && optOff.has('slug')) && f.parts.some(enabledOne) : enabledOne(f));
  const partsOn = f => (f.parts || []).filter(enabledOne);
  // 項目の色は3つだけ: 直す必要がありそう(赤)・確認だけ(青緑)・参考(灰)。種類は札の文字で見分ける
  const LV = { need: '直す必要がありそう', look: '確認だけ', ref: '参考' };
  const colorOf = f => { const g = groupOf(f); return g.need ? 'need' : g.minor ? 'ref' : 'look'; };
  const short = s => s.replace(/（.*/, '');
  // 一言の結論と、何をすればよいか
  const JT = { edge: 'ページの端の文字', date: '日付の誤り', paren: 'かっこの閉じ忘れ', dup: '言葉の重なり', misuse: '誤用・誤字', okuri: '送りがなの誤り', particle: '助詞の続き方', phone: '電話番号の桁数', zip: '郵便番号の形', yure: '表記ゆれ', typo: '誤字？', spell: 'つづり？', article: '冠詞（a・an）？', ranuki: 'ら抜き言葉？', saire: 'さ入れ言葉？', tari: '「〜たり」', keigo: '敬語？', redund: '重複表現？', hankana: '半角カナ', tax: '税込・税抜の計算', price: '価格の食い違い？', tmpl: 'ほかのページと違う？', noteref: '注記の番号', listno: '番号の抜け？', style: '文体の混在？', gram: '文法？', colloq: '話し言葉？' };
  // ---- 入れたファイルの組み合わせ(成果物は必ず入れる)ごとのチェックの仕方 ----
  //   new: 成果物だけ → 成果物の文字・表記のチェック
  //   marks: 原稿＋成果物 → 原稿との照合＋成果物のチェック
  //   old: 旧版＋成果物 → 前回の成果物から変わった所(文字データのない所は OCR で読む)＋成果物のチェック
  //   all: 3つすべて → 原稿との照合＋原稿のない部分の前回からの変化＋成果物のチェック
  const MODES = {
    new: { run: 'チェック', note: '原稿なし：成果物だけでチェックしました' },
    marks: { run: '照合', note: '' },
    old: { run: '前回と比べる', note: '原稿なし：前回の成果物（旧版）から変わった所と、成果物の文字・表記をチェックしました' },
    all: { run: '照合', note: '' },
  };
  const modeOf = () => (S.lists.marks.length ? (S.lists.old.length ? 'all' : 'marks') : S.lists.old.length ? 'old' : 'new');
  //   同じ所をまとめた項目(旧版との比べ合わせ): 中の種類の名前
  const PARTK = { add: '文字', look: '見た目', move: '移動', shape: '図形の文字', J: '成果物チェック' };
  const partK = p => PARTK[p.cat === 'J' ? 'J' : p.fromOld === 'del' ? 'add' : p.fromOld] || '';
  function verdictOf(f) {
    if (f.parts && f.parts.length > 1) {   // 同じ所の変化をまとめた項目(文字・見た目・移動など)
      const prev = S.runMode === 'old' ? '前回' : '旧版', ps = partsOn(f), ks = [...new Set(ps.map(partK))].filter(Boolean);
      const nJ = ps.filter(p => p.cat === 'J').length, nNeed = ps.filter(p => p.cat === 'J' && p.level === 'need').length;
      return [`${prev}から変わった所（${ks.join('・') || 'まとめ'}）`, `同じ所の${nJ ? `変化と、成果物だけで見つけた確認事項 ${nJ}件（うち誤りの可能性 ${nNeed}件）` : '変化'}をまとめています（全部で ${ps.length}件。枠は変わった所ごと）。それぞれ、切り抜き（パタパタ・差分を赤で）で確認`];
    }
    if (f.merge) {   // 差し込み印刷(名刺など)の行ごとの照合
      const r = f.merge;
      if (r.kind === 'ok') return ['原稿の表と一致', `原稿の表の${r.rn}行目の${r.fields.join('・')}が、このページにあります（自動で確認済み）`];
      if (r.kind === 'field') return [`${r.field}が違う`, `原稿の表の${r.rn}行目の${r.field}「${r.want}」と違います`];
      if (r.kind === 'missing') return [`${r.field}が見当たらない`, `原稿の表の${r.rn}行目の${r.field}「${r.want}」が、この行のページ（表・裏）に見当たりません`];
      if (r.kind === 'common') return ['共通の値が違う', `原稿の表の${r.cell}の値「${r.want}」（会社名・住所・事業所の電話番号など、どのページにも載る値）と違います`];
      if (r.kind === 'commonMissing') return ['共通の値が見当たらない', `原稿の表の${r.cell}の値「${r.want}」（会社名・住所・事業所の電話番号など）が、同じ作りのほかのページで載っている所に見当たりません`];
    }
    if (f.rec) {   // 表(商品マスタなど)の商品ごとの照合
      const r = f.rec;
      if (r.kind === 'ok') return ['原稿の表と一致', `${r.n}件の商品の${r.fields.join('・')}が一致しています（自動で確認済み）`];
      if (r.kind === 'key') return [`${r.field}が違う？`, `原稿の「${r.want}」がそのままは見当たらず、1字違いの「${r.got}」があります`];
      if (r.kind === 'field') return [`${r.field}が違う`, r.got ? `品番「${r.key}」の${r.field}が原稿の表と違います` : `品番「${r.key}」の近くに、原稿の表の${r.field}「${r.want}」が見当たりません`];
      if (r.kind === 'missing') return ['成果物に見当たらない', `原稿の表の${r.field}${r.n > 1 ? `（${r.n}件）` : ''}が成果物に見当たりません。載せない商品なら OK にしてください`];
      if (r.kind === 'extra') return ['原稿の表にない', `${r.field}「${r.key}」が原稿の表にありません（成果物にだけあります）。表に足し忘れか、成果物の誤りかを確認`];
    }
    if (f.oldSame) return ['前回のまま', '原稿のない部分ですが、旧版と同じです'];
    if (f.ocr) return [f.fromOld ? (S.runMode === 'old' ? '前回から変わった？（OCR）' : '旧版と違う？（OCR）') : '原稿と違う？（OCR）', '文字データのない所（アウトライン化・画像の文字）をOCRで読んで比べました。読み違いのこともあるので、切り抜きで確かめてください'];
    if (f.shape) return [S.runMode === 'old' ? '前回から変わった（図形の文字）' : '旧版から変わった（図形の文字）', '文字が図形になっていて文字データのない所（ロゴなど）の見た目が変わっています。文字では比べられないので、切り抜きで確認'];
    if (f.fromOld === 'move') {   // 旧版から移動した所(動かした範囲1か所1件)
      const prev = S.runMode === 'old' ? '前回' : '旧版';
      return [`${prev}から移動した`, f.moveSame ? `動かした範囲です。中身は${prev}と同じです（${prev}の切り抜き・パタパタは、動かした元の所を重ねます）。範囲と動かした先が意図どおりか確認` : `動かした範囲です。範囲の中に${prev}と違う所があります（それぞれ別の項目）。範囲と動かした先が意図どおりか確認`];
    }
    if (f.fromOld === 'look' && f.replaced) return [S.runMode === 'old' ? '前回の中身が置き換わった' : '旧版の中身が置き換わった', `ここにあった${S.runMode === 'old' ? '前回' : '旧版'}の中身（写真・図・色・線など）が成果物になく、移ってきた中身（「移動した所」の項目）になっています。なくなってよいか確認`];
    if (f.fromOld === 'look' && f.inMove) return [S.runMode === 'old' ? '前回から移動した中の違い' : '旧版から移動した中の違い', '動かした範囲の中で、動かした元の所と重ねても違う所です。意図した変更か、切り抜き（パタパタ）で確認'];
    if (f.fromOld === 'look' && f.lookText) return [S.runMode === 'old' ? '前回から字の見た目が変わった' : '旧版から字の見た目が変わった', '字は同じで、色・太さ・書体などの見た目が変わっています。意図した変更か、切り抜き（パタパタ）で確認'];
    if (f.fromOld === 'look' && f.sorts && f.sorts.length) {   // 種類(見た目で決めたもの)。同じ所に別の種類もあれば、説明に並べる
      const prev = S.runMode === 'old' ? '前回' : '旧版', [t, m] = sortText(f.sorts[0], prev), more = f.sorts.slice(1).map(x => sortText(x, prev)[0]);
      return [t, `${m}${more.length ? `（同じ所で、ほかに：${more.join('・')}）` : ''}。意図した変更か、切り抜き（パタパタ）で確認`];
    }
    if (f.fromOld === 'look' && f.fill) return [S.runMode === 'old' ? '前回から色が変わった' : '旧版から色が変わった', '地や囲みの塗りの色が変わっています（枠の範囲。上の字・線のふちの色の変わり方も含みます）。意図した変更か、切り抜き（パタパタ）で確認'];
    if (f.fromOld === 'look' && f.fills && f.fills.length) return [S.runMode === 'old' ? '前回から見た目が変わった' : '旧版から見た目が変わった', '色・写真・図・線など、文字以外の見た目が変わっています（近い所の違いをまとめて1件。枠は違う所ごと）。意図した変更か、切り抜き（パタパタ）で確認'];
    if (f.fromOld === 'look') return [S.runMode === 'old' ? '前回から見た目が変わった' : '旧版から見た目が変わった', '写真・図・色・線など、文字以外の見た目が変わっています。意図した変更か、切り抜き（パタパタ）で確認'];
    if (f.fromOld === 'annot') {   // 旧版と成果物の注釈(コメント・図形などの書き込み)の違い
      const prev = S.runMode === 'old' ? '前回' : '旧版';
      return f.cat === 'W' ? [`成果物の注釈（${prev}にない）`, `成果物のPDFに、${prev}にない注釈（コメント・図形などの書き込み）が付いています。ページの中身とは別の書き込みです。内容を読んで確かめてください`]
        : [`${prev}の注釈（成果物にない）`, `${prev}のPDFに付いていた注釈（コメント・図形などの書き込み）が、成果物にはありません。直す指示なら、旧版を「原稿」の欄に入れると、指示どおりに直っているかを確かめられます`];
    }
    if (f.cat === 'U') return ['文字として確かめていない', UWHY[f.why] || UWHY.none];
    if (groupOf(f)?.key === 'OUT') return ['仕上がりの外の変化', '成果物の仕上がり枠の外にあります'];
    if (f.fromOld && f.para) return [S.runMode === 'old' ? '前回から変わった' : '指示にない変更（旧版から）', `同じ段落の中の違い ${+f.para}か所を、1件にまとめています（下に所ごとの旧→新。ページの枠は違う所ごと）。意図した変更か確認`];
    if (f.fromOld && f.cat === 'V') return ['書き方だけ変わった', `${S.runMode === 'old' ? '前回の成果物' : '旧版'}から、全角・半角などの書き方だけが変わっています。意図した変更か確認`];
    if (f.fromOld && S.runMode === 'old') return ['前回から変わった', f.fromOld === 'del' ? '前回の成果物にあった文字がなくなっています。意図した削除か確認' : (f.segs || []).some(g => g[0] === '-') ? '前回の成果物から変わっています。意図した変更か確認' : '前回の成果物にない文字があります。意図した追加か確認'];
    if (f.fromOld) return ['指示にない変更（旧版から）', f.fromOld === 'del' ? '旧版にあった文字がなくなっています（原稿のない部分）。意図した削除か確認' : (f.segs || []).some(g => g[0] === '-') ? '旧版から変わっています（原稿のない部分）。意図した変更か確認' : '旧版にない文字があります（原稿のない部分）。意図した変更か確認'];
    if (f.cat === 'J') return [JT[f.j.kind] || '成果物の確認', f.j.msg];
    if (f.auto === 'ok') return f.byInstr ? ['指示どおりの違い', `原稿の指示「${f.byInstr.replace(/\s+/g, ' ')}」のとおりに変わっています（自動で確認済み）`] : ['指示どおり', (f.check || '').includes('削除') ? '指示どおり消えています（自動で確認済み）' : '指示の文字が成果物にあります（自動で確認済み）'];
    if (f.auto === 'ng' && (f.check || '').includes('成果物「')) return ['指示どおりになっていない？', f.check];
    if (f.auto === 'ng') return ['指示どおりになっていない？', (f.check || '').includes('削除') ? '消す指示の文字が、成果物に残っている可能性があります' : '指示の文字が、成果物の該当箇所に見当たりません'];
    if (f.cat === 'B' || f.cat === 'B2') return isLight(f) ? ['直っていない？', (f.how || '').includes('引き出し線') ? '細い線なので、引き出し線かもしれません' : '前の赤字の続き（行の折り返しなど）の可能性。念のため確認'] : ['直っていない', '赤字が修正後に反映されていません'];
    if (f.textSame) return ['字形だけの違い', '文字データは同じです。字のまとまり方・位置が変わっただけのことが多いので、念のため切り抜きで確認'];
    if (f.cat === 'C2') return f.kind === 'layout' ? ['指示にない変更', '赤字がないのに、改行・段落が変わっています'] : ['指示にない変更', '赤字がないのに変わっています。意図した変更か確認'];
    if (f.cat === 'C3') return ['指示にない変更', '赤字がないのに、画像・色・位置が変わっています'];
    if (f.cat === 'E') return f.lint ? ['似た別の字？', `「${f.lint.c}」になっています。「${f.lint.want}」では？`] : ['文字だけ違う', '見た目は同じですが、文字データが違います（検索・テキストに影響）'];
    if (f.cat === 'A' || f.cat === 'A_IMG') return ['直ったか要確認', `${f.cat === 'A_IMG' ? '画像・図版が' : ''}赤字どおりに直ったとは限りません（直し忘れのこともあります）。赤字の内容と成果物を見比べて確認`];
    if (f.cat === 'F') return ['読み取れない赤字', 'どの文字への指示か読み取れませんでした。赤字を読んで確認'];
    if (f.cat === 'T') { const del = (f.segs || []).some(x => x[0] === '-'), ins = (f.segs || []).some(x => x[0] === '+'); return ['原稿と違う', del && ins ? '原稿の文字と違います' : del ? '原稿の文字が成果物にありません' : '原稿にない字が入っています']; }
    if (f.cat === 'N') return ['原稿にない文字', '原稿にない文字が成果物にあります。意図した追加か確認'];
    if (f.cat === 'V') return ['全角・半角など', '書き方（全角・半角・記号の形）だけが原稿と違います'];
    if (f.cat === 'I') return f.noSrc ? ['原稿なし', '成果物のこの部分に当たる原稿が見つかりません。原稿を確かめてください'] : ['原稿が画像', '原稿のこの部分は画像のため、文字では比べていません。目で確認'];
    if (f.cat === 'K') { const c = f.check || ''; return ['原稿の指示（人が確認）', /後送/.test(c) ? '後送の指示。素材が届いたら確認' : /素材/.test(c) ? '使う画像・素材の指定。目で確認' : '文字では判定できない指示（書式・配置・画像など）。目で確認']; }
    if (f.cat === 'W') return ['成果物の書き込み', 'アタリ・確認事項が残っています'];
    if (f.cat === 'C1') return ['全体・以下同様どおり', (f.how || '').startsWith('同じ変更') ? `赤字のない箇所ですが、同じ変更がほかにもあります（${f.how}）` : '全体指示・以下同様として変わっています'];
    if (f.cat === 'M') return ['ママ・イキ', '変更しない指示どおり、変わっていません'];
    if (f.cat === 'G') return ['全体指示の注記', ''];
    if (f.cat === 'F2') return ['引き出し線・注記', ''];
    if (f.cat === 'H') return ['赤以外の書き込み', ''];
    if (f.cat === 'D') {
      if (f.check === '未統一') return ['直し忘れ', (f.how || '').startsWith('同じ変更') ? `ほかでは「${f.to}」に直っています（${f.how}）` : '全体指示が反映されていません'];
      if (f.guess) return ['同じ語が他にもある（推定）', `直した語と同じ語が、このページに ${+f.spotN || 1}か所あり、変わっていません（枠）。以下同様の指示なら、ここも直す（指示に「以下同様」がないので推定）`];
      if (f.check.includes('漏れ')) return f.how === '同じ語の他の箇所（以下同様の候補）' ? ['同じ語が他にもある', '以下同様の指示なら、ここも直す'] : ['直し忘れ', '以下同様がここに反映されていません'];
      return ['要確認', '全体・以下同様の語が、別の形に変わっています'];
    }
    return [f.label || f.cat, ''];
  }

  // ---- 違う字だけを色で示す(同じ部分は前後の数字だけ残して省く) ----
  const CUT = 6, LONG = 40, MAXG = 4;
  const clipHead = s => { const a = [...s]; return a.length > CUT ? '…' + a.slice(-CUT).join('') : s; };
  const clipTail = s => { const a = [...s]; return a.length > CUT ? a.slice(0, CUT).join('') + '…' : s; };
  const clipMid = s => { const a = [...s]; return a.length > CUT * 2 + 1 ? a.slice(0, CUT).join('') + '…' + a.slice(-CUT).join('') : s; };
  const longCut = s => { const a = [...s]; return a.length > LONG ? `${a.slice(0, 16).join('')}…（${a.length}字）…${a.slice(-16).join('')}` : s; };
  // segs → [{t:'=', s} | {t:'x', del, ins}]
  function groupsOf(segs) {
    const G = [];
    for (const [t, s0] of segs) {
      const s = geta(s0);
      const g = G[G.length - 1];
      if (t === '=') { if (g && g.t === '=') g.s += s; else G.push({ t: '=', s }); }
      else { const h = g && g.t === 'x' ? g : (G.push({ t: 'x', del: '', ins: '' }), G[G.length - 1]); if (t === '-') h.del += s; else h.ins += s; }
    }
    return G;
  }
  //   maxg: 出す違いの所の数(それより多いと「ほか○か所」)。段落ごとにまとめた件は、すべて出す
  function diffRows(segs, from, maxg, f) {
    const G = groupsOf(PC.numberSegs(segs)), nx = G.filter(g => g.t === 'x').length, MAXG = maxg;
    let o = '', n = '', shown = 0;
    for (let i = 0; i < G.length; i++) {
      const g = G[i];
      if (g.t === '=') { const t = esc(i === 0 ? clipHead(g.s) : i === G.length - 1 || shown === MAXG ? clipTail(g.s) : clipMid(g.s)); o += t; n += t; continue; }
      if (shown === MAXG) {
        const remaining = G.map((g, j) => ({ g, j })).filter(x => x.g.t === 'x').slice(MAXG);
        const more = (bs, side) => {
          const available = side === 'L' ? S.imgs[f.page - 1]?.Lurl : S.imgs[f.page - 1]?.Rurl;
          const items = available && bs?.length === nx ? remaining.map(({ g, j }, k) => ({
            page: f.page, side, box: bs[MAXG + k], show: side === 'L' ? g.del : g.ins,
            ctx: [G[j - 1]?.s?.slice(-CUT), G[j + 1]?.s?.slice(0, CUT)],
          })) : [];
          return `<span class="more">…ほか${countHtml(`${nx - MAXG}か所`, items, side === 'L' ? from : '成果物')}</span>`;
        };
        o += more(f.pboxes, 'L'); n += more(f.pnboxes, 'R'); break;
      }
      o += g.del ? `<del>${esc(longCut(g.del))}</del>` : '<span class="mk" title="ここに入った">∧</span>';
      n += g.ins ? `<ins>${esc(longCut(g.ins))}</ins>` : '<span class="gap" title="ここにあった字が消えた"></span>';
      shown++;
    }
    return `<div class="rows"><span class="lb">${from}</span><span class="tx">${o}</span><span class="lb">成果物</span><span class="tx">${n}</span></div>`;
  }
  //   文字として確かめていない理由(項目の why)
  const UWHY = { src: '文字が図形になっていて文字データがないため、原稿とは文字で比べていません。目で確認', old: '文字が図形になっていて文字データがないため、成果物だけのチェックをしていません。旧版とはページの大きさ・位置がそろわず、見た目でも比べていません。目で確認', none: '文字が図形になっていて文字データがないため、成果物だけのチェック（表記・日付など）をしていません。目で確認' };
  // 件数だけを普段は表示し、開いたときに行を作る。
  const placeLists = { list: [], notes: [] };
  function countHtml(text, items, label = '', scope = 'list') {
    if (!items?.length) return esc(text);
    const index = placeLists[scope].push(items) - 1, id = `places-${scope}-${index}`;
    return `<button type="button" class="place-toggle" aria-expanded="false" aria-controls="${id}" aria-label="${esc(label ? label + ' ' + text : text)}" data-places="${index}">${esc(text)}</button><span class="place-list" id="${id}" hidden></span>`;
  }
  function countsHtml(text, groups) {
    let end = 0, html = '';
    for (const group of groups || []) {
      const count = group.count + 'か所', start = group.offset;
      if (start < end || !text.startsWith(count, start)) continue;
      html += esc(text.slice(end, start)) + countHtml(count, group.items, group.label);
      end = start + count.length;
    }
    return html + esc(text.slice(end));
  }
  for (const scope of ['list', 'notes']) $(scope).addEventListener('click', ev => {
    const toggle = ev.target.closest('.place-toggle');
    if (toggle) {
      const panel = toggle.nextElementSibling, index = +toggle.dataset.places;
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden && !panel.hasChildNodes()) panel.innerHTML = placeLists[scope][index].map((h, i) => {
        const [a, z] = h.ctx || [], page = (h.side === 'L' ? srcName(h.page) : newPlace(h.page)) || `${h.page}ページ目`;
        return `<button type="button" class="place-row" data-places="${index}" data-place="${i}"><span class="place-page">${esc(page)}</span>${esc(a || '')}<mark>${esc(h.show || '該当箇所')}</mark>${esc(z || '')}</button>`;
      }).join('');
      return;
    }
    const row = ev.target.closest('.place-row');
    if (row) {
      const place = placeLists[scope][+row.dataset.places][+row.dataset.place], item = row.closest('.item');
      if (S.flip) setFlip(false);
      select(item ? +item.dataset.id : null, false, false, place);
    }
  });
  function oneCountHtml(text, items, label, scope) {
    const match = /\d+\s*か所/.exec(text);
    if (!match) return esc(text);
    const { index } = match, count = match[0];
    return esc(text.slice(0, index)) + countHtml(count, items, label, scope) + esc(text.slice(index + count.length));
  }
  const rulePlacesOf = f => S.res.rulePlaces?.[f.rulePlace];
  function todoHtml(f, todo) {
    if (f.cat === 'J') return countsHtml(todo, f.j.groups);
    const items = f.cat === 'D' ? null : rulePlacesOf(f) || f.places?.paragraph;
    return oneCountHtml(todo, items);
  }
  // 項目の中身: 何が違うか(どの種類でも、なるべく短く)
  function whatHtml(f) {
    if (f.parts && f.parts.length > 1) return `<div class="parts">${partsOn(f).map(p => `<div class="part${p.cat === 'J' && p.level === 'need' ? ' need' : ''}"><span class="pk">${esc(partK(p))}</span>${p.cat === 'J' ? `<span class="pj">${esc((JT[p.j.kind] || '成果物の確認') + '：') + countsHtml(p.j.msg, p.j.groups)}</span>` : ''}${p.para && p.places?.paragraph ? `<span class="pj"> 同じ段落の中の違い ${countHtml(`${p.para}か所`, p.places.paragraph)}</span>` : ''}${whatHtml({ ...p, page: f.page, parts: null }) || `<div class="what">${esc(p.show || '')}</div>`}</div>`).join('')}</div>`;
    const q = s => `「${esc(clipMid(s || ''))}」`;
    if (f.cat === 'J') { const [a, z] = f.j.ctx.map(esc); return `<div class="rows"><span class="lb">成果物</span><span class="tx">${a}<mark>${esc(f.show)}</mark>${z}</span>${f.j.want ? `<span class="lb">候補</span><span class="tx">${a}<ins>${esc(f.j.want)}</ins>${z}</span>` : ''}</div>`; }
    if (f.lint) { const [a, z] = f.lint.ctx.map(esc); return `<div class="rows"><span class="lb">成果物</span><span class="tx">${a}<mark>${esc(f.lint.c)}</mark>${z}</span><span class="lb">候補</span><span class="tx">${a}<ins>${esc(f.lint.want)}</ins>${z}</span></div>`; }
    if (f.textSame) return '<div class="what">文字データに違いはありません（字のまとまり方・位置の違い）</div>';
    if (f.s3) {   // 紙の赤字原稿＋旧版: 赤字ごと・赤字のない所の見た目の変化
      if (f.s3.look) return '<div class="what">赤字のない所で、見た目（図版・色・大きさ・位置など）が旧版から変わっています。切り抜きで確認</div>';
      const at = f.show ? `赤字の箇所 ${q(f.show)}` : '赤字';
      if (f.s3.still) return `<div class="what">${at} → 近くは旧版から変わっていません。直す指示なら直っていません（見本・参考として書いた赤字なら問題ありません）${f.s3.far ? '。少し離れた所は変わっているので、赤字の指す先も確認' : ''}</div>`;
      const n = [f.s3.nt ? `文字 ${countHtml(`${+f.s3.nt}か所`, f.places?.text, '文字の変化')}` : '', f.s3.nr ? `見た目 ${countHtml(`${+f.s3.nr}か所`, f.places?.look, '見た目の変化')}` : ''].filter(Boolean).join('・');
      return `<div class="what">${at} → 近くが旧版から変わっています${n ? `（${n}）` : ''}。赤字どおりか、切り抜きで確認</div>`;
    }
    if (f.segs && !f.same) return diffRows(f.segs, f.fromOld ? '旧版' : '原稿', f.para ? Infinity : MAXG, f);
    if (f.same) return `<div class="what">文字は同じで、${f.color ? '色' : '見た目（書体・太さ・位置・色など）'}だけが違います</div>`;
    if (f.cat === 'B' || f.cat === 'B2') return f.ins ? `<div class="what">${q(geta(f.ins[0]))}と${q(geta(f.ins[1]))}の間に入れる赤字 → 修正後も何も入っていません</div>` : `<div class="what">${f.show ? '赤字の箇所 ' + q(geta(f.show)) : 'この位置の赤字'} → 修正後も変わっていません</div>`;
    if (f.cat === 'D') {   // 指示(全体指示・以下同様)と、修正後の状態を分けて示す
      const now = f.guess ? `<span class="tx">${q(f.frm)}のまま（このページに ${countHtml(`${+f.spotN || 1}か所`, f.places?.spots, f.frm)}）</span>` : f.check === '未統一' || f.check.includes('漏れ') ? `<span class="tx ng">${q(f.frm)}のまま</span>` : f.check.startsWith('展開済み') ? `<span class="tx okc">${q(f.to)}に直っている</span>` : '<span class="tx">別の形に変わっている（切り抜きで確認）</span>';
      return `<div class="rows"><span class="lb">${(f.how || '').startsWith('同じ変更') ? 'ほかの箇所' : '指示'}</span><span class="tx"><del>${esc(f.frm)}</del> → <ins>${esc(f.to || '')}</ins>${f.how ? `<span class="more">（${oneCountHtml(f.how === '同じ語の他の箇所（以下同様の候補）' ? '別の箇所の赤字' : f.how, rulePlacesOf(f))}）</span>` : ''}</span><span class="lb">ここ</span>${now}</div>`;
    }
    if (f.cat === 'M') return `<div class="what">${q(f.show)}</div>`;
    if (f.fromOld === 'annot') return `<div class="what">${esc(f.how)}${f.show ? `：「${esc(f.show.replace(/\s*\n\s*/g, ' ／ '))}」` : '（コメントなし）'}</div>`;   // 注釈の種類とコメントの文字(全文)
    if (f.cat === 'K') return '';   // 指示文は下の行に出す
    if (f.cat === 'W') return `<div class="what">${q(f.show)}</div>`;
    if (f.cat === 'I') return `<div class="what">成果物の文字：${esc(longCut(f.show))}</div>`;
    if (f.cat === 'U') return `<div class="what">このページで、文字が図形になっている所 ${countHtml(`${+f.spotN || 1}か所`, f.places?.spots, '図形になっている文字')}（ページの表示で枠を確認）</div>`;
    if (f.shape) return '<div class="what">見た目が変わっています（文字データがないため、切り抜きで確認）</div>';
    if (f.fromOld === 'move') {
      const moved = f.places?.moved, differences = f.places?.differences, split = f.show.indexOf('中身に違い');
      const text = split < 0 ? oneCountHtml(f.show, moved, '移動した所')
        : oneCountHtml(f.show.slice(0, split), moved, '移動した所') + oneCountHtml(f.show.slice(split), differences, '中身の違い');
      return `<div class="what">${text}</div>`;
    }
    if (f.fromOld === 'look' && f.replaced) return `<div class="what">前の中身がなく、${esc(f.show)}になっています</div>`;
    if (f.fromOld === 'look' && f.inMove) return '<div class="what">動かした範囲の中で、見た目（写真・図・色・線など）が違います</div>';
    if (f.fromOld === 'look' && f.lookText) return `<div class="what">${q(f.show)}の見た目（色・太さ・書体など）が変わっています（字は同じ）</div>`;
    if (f.fromOld === 'look' && f.sorts && f.sorts.length) {
      const cols = f.sorts.flatMap(x => x.cols || []), fc = cols.length ? cols : f.fills || [];
      return `<div class="what">${esc(f.sorts.map(x => sortText(x, S.runMode === 'old' ? '前回' : '旧版')[1]).join('。'))}${fc.length && f.sorts.some(x => x.k === 'color') ? `（色：${fc.map(c => `${swatch(c.o)} → ${swatch(c.n)}`).join('、')}）` : ''}</div>`;
    }
    if (f.fromOld === 'look' && f.fill) return `<div class="what">色が変わっています：${f.fills.map(c => `${swatch(c.o)} → ${swatch(c.n)}`).join('、')}</div>`;
    if (f.fromOld === 'look' && f.fills && f.fills.length) return `<div class="what">文字以外の見た目（写真・図・線など）と色が変わっています（色：${f.fills.map(c => `${swatch(c.o)} → ${swatch(c.n)}`).join('、')}）</div>`;
    if (f.fromOld === 'look') return '<div class="what">文字以外の見た目（写真・図・色・線など）が変わっています</div>';
    if (f.kind === 'layout' || f.kind === 'image') return `<div class="what">${esc(f.show.replace(/[（）]/g, ''))}</div>`;
    if (f.cat === 'C2' || f.cat === 'A' || f.cat === 'C1') return '<div class="what">見た目が変わっています（文字データがないため、切り抜きで確認）</div>';
    return f.show ? `<div class="what">${esc(clipMid(geta(f.show)))}</div>` : '';
  }
  //   旧版から見た目が変わった所の種類(analyze.js の lookSort): [見出し, 説明]
  function sortText(x, prev) {
    const w = (x.what || []).join('・') || '図形・線';
    if (x.k === 'img') return [`${prev}から画像が差し替わった`, '画像（写真・図）の中身が変わっています（差し替え・トリミング・大きさの変更など）'];
    if (x.k === 'redraw') return [`${prev}から囲み・図形が作り替えられた`, `${w}の形・大きさ・位置が変わっています`];
    if (x.k === 'swap') return [`${prev}の図・図形が置き換わった`, `${prev}の図・図形が、別の物に置き換わっています（図の差し替え、または囲み・図形の作り替え）`];
    if (x.k === 'add') return [`${prev}になかった${w}が足された`, `${prev}になかった${w}があります`];
    if (x.k === 'del') return [`${prev}の${w}がなくなった`, `${prev}にあった${w}がなくなっています`];
    if (x.k === 'color') return [`${prev}から${w}の色が変わった`, `${w}の色が変わっています`];
    return [`${prev}から見た目が変わった`, '文字以外の見た目が変わっています'];
  }
  //   色の見本(色が変わった所): 小さな四角と #rrggbb
  function hex(c) { return '#' + (c || [0, 0, 0]).map(v => Math.max(0, Math.min(255, +v || 0)).toString(16).padStart(2, '0')).join(''); }
  function swatch(c) { return `<span class="sw" style="background:${hex(c)}"></span>${hex(c)}`; }
  // CSV用の短い文: 「旧→新」をか所ごとに
  function diffText(f) {
    if (f.parts && f.parts.length > 1) return partsOn(f).map(p => `[${partK(p)}] ${diffText({ ...p, parts: null })}`).join(' ／ ');
    if (f.lint) return `${f.lint.ctx[0]}${f.lint.c}${f.lint.ctx[1]}（「${f.lint.want}」では？）`;
    if (f.textSame) return '文字データは同じ（字形・位置の違い）';
    if (f.cat === 'U') return `文字が図形の所 ${+f.spotN || 1}か所（文字として確かめていない）`;
    if (f.shape) return '見た目の変化（文字データのない文字・ロゴ）';
    if (f.fromOld === 'move') return `移動：${f.show}`;
    if (f.fromOld === 'look' && f.replaced) return `前の中身がなく、${f.show}になっている`;
    if (f.fromOld === 'look' && f.inMove) return '移動した範囲の中の見た目の違い（写真・図・色・線など）';
    if (f.fromOld === 'look' && f.lookText) return `「${f.show}」の見た目の変化（色・太さ・書体など。字は同じ）`;
    if (f.fromOld === 'look' && f.sorts && f.sorts.length) { const cols = f.sorts.flatMap(x => x.cols || []); return f.sorts.map(x => sortText(x, S.runMode === 'old' ? '前回' : '旧版')[0]).join('・') + (cols.length ? `：${cols.map(c => `${hex(c.o)}→${hex(c.n)}`).join('、')}` : ''); }
    if (f.fromOld === 'look' && f.fill) return `色の変化（地・塗り）：${f.fills.map(c => `${hex(c.o)}→${hex(c.n)}`).join('、')}`;
    if (f.fromOld === 'look' && f.fills && f.fills.length) return `見た目の変化（写真・図・線など）と色の変化：${f.fills.map(c => `${hex(c.o)}→${hex(c.n)}`).join('、')}`;
    if (f.fromOld === 'look') return '見た目の変化（写真・図・色・線など。文字以外）';
    if (f.fromOld === 'annot') return `${f.cat === 'W' ? '成果物だけの' : '旧版だけの'}${f.how}${f.show ? `「${f.show.replace(/\s*\n\s*/g, ' ／ ')}」` : ''}`;
    if (f.cat === 'J') return `${f.j.ctx[0]}【${f.show}】${f.j.ctx[1]}：${f.j.msg}${f.j.want ? `（候補「${f.j.want}」）` : ''}`;
    if (f.segs && !f.same) return groupsOf(PC.numberSegs(f.segs)).filter(g => g.t === 'x').map(g => `${g.del || '（挿入）'}→${g.ins || '（削除）'}`).join('／');
    if (f.same) return '見た目だけの違い';
    if (f.cat === 'D') return `${f.frm}→${f.to}`;
    if (f.ins) return `${f.ins[0]}｜${f.ins[1]}の間に挿入`;
    return geta(f.show || '');
  }
  // 自動確認の結果の文。指示の文字は見つかっても、1字だけの指示などで「自動で確認済み」にしなかった項目(auto が ok でない)には、
  //   確認済みと読める印を出さない(保存した結果を開いたときも同じ)
  const checkOf = f => { const c = f.check || ''; return f.auto === 'ok' ? c : c.replace('（自動確認OK）', '・直ったかは要確認'); };
  const markOf = f => {   // 指示文(注釈のコメント)と、自動確認の結果
    if (!f.note) return '';
    const c = checkOf(f), cls = c.includes('OK') ? 'okc' : c.includes('見当たらない') || c.includes('されていない') ? 'ng' : '';
    const res = c.includes('削除を確認') ? (c.includes('OK') ? '✔ 消えている' : c) : c.includes('OK') ? '✔ 成果物にある' : c.includes('見当たらない') ? '✖ 成果物に見当たらない' : c.includes('されていない') ? '✖ 削除されていない' : c ? c.replace(/（.*）/, '') : '';
    return `<div class="${f.cat === 'K' ? 'what' : 'meta'}">指示：「${esc(f.note)}」${res ? ` <span class="${cls}">${esc(res)}</span>` : ''}</div>`;
  };

  const geta = s => String(s ?? '').replace(/□/g, '〓');   // スキャンで読めなかった字は「〓」(ゲタ)で示す
  const S = { res: null, imgs: [], sel: null, page: 0, only: null, zoom: 1, vc: { L: null, R: null }, verdict: {}, key: '', lists: { marks: [], nw: [], old: [] }, loading: new Set(), flip: false, phase: 1, diff: false, diffs: new Map(), diffDone: new Map() };

  // ---- 入力: 各欄に複数のファイル。選んだときに中身を読み込んでおき(あとで元のファイルが変わっても照合できるように)、ページ数を数える ----
  const KIND = { marks: { input: 'fMarks', list: 'lMarks', tot: 'tMarks' }, nw: { input: 'fNew', list: 'lNew', tot: 'tNew' }, old: { input: 'fOld', list: 'lOld', tot: 'tOld' } };
  //   原稿の画像で読める形式(ブラウザの画像の読み込み createImageBitmap で開けるもの。Chromium で確かめた。.tif・.svg は開けない)
  const IMG_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif'];
  const extOf = f => { const m = /\.([a-z0-9]+)$/i.exec(f.name || ''); return m ? m[1].toLowerCase() : ''; };
  const isImg = f => IMG_EXTS.includes(extOf(f));
  //   読めない画像(.tif など)も受け付けて、選んだ時点で理由と直し方を出す(照合の途中で止まらないように)
  const accepts = (kind, f) => PC.isPdf(f) || (kind === 'marks' && (isImg(f) || /^image\//.test(f.type) || PC.dataKind(f) || PC.oldOffice(f)));
  const OLD_NAME = { '.xlsx': 'Excel ブック', '.docx': 'Word 文書', '.pptx': 'PowerPoint プレゼンテーション' };
  const byName = (a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true });
  const READ_ERR = '読み込めません。パソコン内（デスクトップなど）にコピーしてから、選び直してください。';
  async function load(e) {
    const old = PC.oldOffice(e);   // 古い形式(.xls・.doc・.ppt)は読めない: 新しい形式で保存し直してもらう
    if (old) { e.err = `古い形式のファイルは読めません。「名前を付けて保存」で「${OLD_NAME[old]}（${old}）」かPDFにしてから選んでください。`; return; }
    if (!PC.isPdf(e) && !PC.dataKind(e) && !isImg(e)) { const x = extOf(e); e.err = `この形式${x ? `（.${x}）` : ''}の画像は読めません。PDF か PNG・JPEG（.png・.jpg）に保存し直してから選んでください。`; return; }
    try { e.buf = await e.file.arrayBuffer(); } catch (err) { e.err = READ_ERR + '（' + (err && err.name || err) + '）'; return; }
    await countPages(e);
  }
  async function countPages(e) {
    if (!e.buf || e.pages != null || e.err) return;
    if (PC.dataKind(e)) {   // データファイル: 読み取って、照合に使うページの数を数える(読めないファイルはここで分かる)
      try { const pages = await PC.readDataFile(e); e.time = PC.timeData(pages); e.pages = pages.length; if (!e.pages) e.err = '文字が見つかりません（空のファイル、または文字のない内容です）。'; }
      catch (err) { e.err = (err && err.message || String(err)) + '。ファイルが壊れていないか、パスワードが付いていないか確かめてください。'; }
      return;
    }
    if (!PC.isPdf(e)) { e.pages = 1; return; }
    if (!PC.libsReady) return;   // 部品の準備ができたら数える
    try {
      const d = await PC.openPdf(e.buf.slice(0)), n = d.numPages;
      try { e.time = await PC.timePdf(d, e.list === 'marks'); }
      catch (err) { /* 目安に使う情報が読めないときは、ページ数で見積もる */ }
      finally { await d.destroy(); }
      e.pages = n;
    }
    catch (err) { e.err = /password/i.test(String(err && (err.name || '') + (err.message || err))) ? 'パスワード付きのPDFは使えません。パスワードを外したPDFを入れてください。' : 'PDFとして開けません。壊れているか、PDFではないファイルです。'; }
  }
  function add(kind, files) {
    const rf = [...files].find(isResultFile);
    if (rf) { openResult(rf); return; }
    const L = S.lists[kind], skipped = [];
    const fresh = [...files].filter(f => accepts(kind, f) || (skipped.push(f.name), false)).sort(byName);
    for (const f of fresh) {
      const e = { file: f, name: f.name, size: f.size, type: f.type, mtime: f.lastModified, buf: null, pages: null, err: null, list: kind };
      const same = L.findIndex(x => x.name === f.name);
      if (same >= 0 && L[same].size === f.size && L[same].mtime === f.lastModified && !L[same].err) continue;   // 同じファイルを二度は入れない
      if (same >= 0) L[same] = e; else L.push(e);   // 同じ名前で中身が違えば、新しいほうに置き換える
      const job = load(e).finally(() => { S.loading.delete(job); refresh(); });
      S.loading.add(job);
    }
    S.addMsg = skipped.length ? `追加できない種類のファイルは外しました：${skipped.join('、')}` : '';
    S.doneMsg = ''; $('pbar').style.width = '0'; refresh();
  }
  const move = (kind, i, d) => { const L = S.lists[kind], j = i + d; if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; S.doneMsg = ''; refresh(); };
  const removeAt = (kind, i) => { S.lists[kind].splice(i, 1); S.doneMsg = ''; refresh(); };
  const clearList = kind => { S.lists[kind] = []; S.doneMsg = ''; refresh(); };
  const total = kind => S.lists[kind].reduce((n, e) => n + (e.pages || 0), 0);
  const estimateSec = () => PC.estimateTime(S.lists);
  //   入れたファイルの組み合わせ(照合した時と比べて、変わったかを見る)
  const sigOf = () => Object.keys(KIND).map(k => S.lists[k].map(e => `${e.name}:${e.size}:${e.mtime}`).join('|')).join('/');
  // 新しい校正: 入れたファイルと結果を空にして、最初の状態に戻す(詳細設定・確認の記録(このブラウザに残るもの)はそのまま)
  function resetAll() {
    if (S.running) return;
    for (const k of Object.keys(KIND)) S.lists[k] = [];
    if (S.flip) setFlip(false);
    dropRes(); S.sel = null; S.doneMsg = ''; S.addMsg = ''; S.runSig = ''; S.opened = null;
    $('err').textContent = ''; $('pbar').style.width = '0';
    $('results').classList.add('hidden');
    refresh();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function renderFiles(kind) {
    const k = KIND[kind], L = S.lists[kind];
    const bad = L.some(e => e.err), box = document.querySelector(`.step[data-kind="${kind}"]`);   // 読めないファイルがあれば、緑のチェックでなく赤の印
    box.classList.toggle('has', L.length > 0 && !bad); box.classList.toggle('bad', bad);
    $(k.list).innerHTML = L.map((e, i) => `<li class="${e.err ? 'err' : ''}"><span class="nm">${esc(e.name)}</span><span class="pc">${e.err ? '読めません' : e.pages == null ? '読み込み中…' : PC.dataKind(e) ? `${PC.dataLabel(e)}・${e.pages}ページ` : e.pages + (PC.isPdf(e) ? 'ページ' : '枚')}</span>` +
      `<span class="ops"><button data-op="up" data-i="${i}" title="上へ" ${i === 0 ? 'disabled' : ''}>↑</button> <button data-op="down" data-i="${i}" title="下へ" ${i === L.length - 1 ? 'disabled' : ''}>↓</button> <button data-op="del" data-i="${i}" title="外す">×</button></span>` +
      (e.err ? `<div class="em">${esc(e.err)}</div>` : '') + '</li>').join('');
    $(k.list).querySelectorAll('button').forEach(b => b.onclick = () => { const i = +b.dataset.i; b.dataset.op === 'up' ? move(kind, i, -1) : b.dataset.op === 'down' ? move(kind, i, 1) : removeAt(kind, i); });
    $(k.tot).innerHTML = L.length > 1 ? `<span>合計 ${total(kind)}ページ（${L.length}ファイル）</span><button>すべて外す</button>` : '';
    const btn = $(k.tot).querySelector('button'); if (btn) btn.onclick = () => clearList(kind);
  }
  // 照合に渡すもの(選んだときに読み込んだ中身)
  const files = () => { const pick = kind => S.lists[kind].map(e => ({ name: e.name, size: e.size, type: e.type, buf: e.buf })); return { marks: pick('marks'), nw: pick('nw'), old: pick('old') }; };
  const refresh = () => {
    const all = [...S.lists.marks, ...S.lists.nw, ...S.lists.old];
    Object.keys(KIND).forEach(renderFiles);
    const bad = all.some(e => e.err), busy = all.some(e => e.pages == null && !e.err);
    const ready = PC.libsReady && S.lists.nw.length && !bad && !busy;   // 原稿はなくてもよい(成果物だけをチェックする)
    $('run').disabled = !ready || !!S.running;
    //   新しい校正: 入れたファイルか結果があるときだけ出す(照合中は代わりに「中止」)。照合のあとでファイルを変えたら、前回の結果だと分かるように薄くする
    $('reset').hidden = !!S.running || !(all.length || S.res); $('stop').hidden = !S.running;
    $('results').classList.toggle('stale', !!S.res && !S.running && sigOf() !== S.runSig);
    $('run').textContent = MODES[modeOf()].run;   // ボタンの名前は、入れたファイルの組み合わせで変わる
    if (S.running) return;
    let msg = !PC.libsReady ? '準備中…' : S.doneMsg;
    if (!msg) {
      if (bad) msg = '読めないファイルがあります';
      else if (busy) msg = '読み込み中…';
      else if (!ready) msg = '成果物を入れてください';
      else msg = `目安：${PC.timeLabel(estimateSec())}`;
      if (S.addMsg) msg += '　' + S.addMsg;
    }
    $('pmsg').textContent = msg;
  };
  //   入れられるファイルの形式を、拡張子で各欄に出し、ファイルを選ぶ画面にもその形式だけを出す(読み取りの処理と同じ一覧から作る)
  const EXTS = { marks: ['pdf', ...IMG_EXTS, ...PC.DATA_EXTS], nw: ['pdf'], old: ['pdf'] };
  //   欄ごとの1行の説明(何を入れるか)。入れられる形式(拡張子)の一覧は、その行にマウスを置くと出す(画面には並べない)
  const HINT = { marks: '赤字・指示を入れたもの（PDF・画像・Excel・Word など）', nw: '今回チェックするPDF', old: '前回の成果物のPDF（前回から変わった所も見ます）' };
  //   入れられる形式の一覧: 説明の行と「ファイルを選ぶ」にマウスを置く(キーで選ぶ)と、種類ごとの拡張子の一覧を出す(ブラウザの小さな説明だけでは、
  //   出るまで時間がかかり、「ファイルを選ぶ」の上では「ファイルが選択されていません」になって見えなかった)
  const KINDNAME = { pdf: 'PDF', ...Object.fromEntries(IMG_EXTS.map(x => [x, '画像'])), ...PC.DATA_KINDS };
  const extGroups = k => { const g = new Map(); for (const x of EXTS[k]) { const n = KINDNAME[x] || x.toUpperCase(); g.set(n, [...(g.get(n) || []), '.' + x]); } return [...g]; };
  document.querySelectorAll('.exts[data-kind]').forEach(el => {
    const k = el.dataset.kind, list = '入れられる形式：' + EXTS[k].map(x => '.' + x).join(' ');
    el.textContent = HINT[k];
    el.title = list + '。ここへドラッグしても入れられます';
    const inp = el.parentElement.querySelector('input[type=file]');
    if (inp) inp.title = list;   // 「ファイルを選ぶ」の上の小さな説明も、形式の一覧にする
    const pop = document.createElement('div');
    pop.className = 'extpop'; pop.setAttribute('role', 'tooltip');
    pop.innerHTML = '<b>入れられる形式</b><table>' + extGroups(k).map(([n, xs]) => `<tr><th>${esc(n)}</th><td>${esc(xs.join(' '))}</td></tr>`).join('') + '</table>' +
      (k === 'marks' ? `<div class="hint">${esc(PC.OLD_EXTS.map(x => '.' + x).join(' '))} は、新しい形式で保存し直してから入れてください</div>` : '') + '<div class="hint">ファイルは、この欄へドラッグしても入れられます</div>';
    el.parentElement.querySelector('.pickrow').appendChild(pop);
  });
  $('fMarks').accept = [...EXTS.marks.map(x => '.' + x), 'application/pdf', ...PC.OLD_EXTS.map(x => '.' + x)].join(',');   // 古い形式は、選ぶと直し方を知らせる
  $('fNew').accept = $('fOld').accept = '.pdf,application/pdf';
  Object.keys(KIND).forEach(kind => {
    const inp = $(KIND[kind].input);
    inp.addEventListener('change', () => { add(kind, inp.files); inp.value = ''; });   // 同じファイルを外したあとでも選び直せるように空にする
    const box = document.querySelector(`.step[data-kind="${kind}"]`);
    box.addEventListener('dragover', ev => { ev.preventDefault(); box.classList.add('over'); });
    box.addEventListener('dragleave', () => box.classList.remove('over'));
    box.addEventListener('drop', ev => { ev.preventDefault(); box.classList.remove('over'); add(kind, ev.dataTransfer.files); });
  });

  // ---- 照合の実行 ----
  const ETA = { t0: 0, prior: { lower: 0, upper: 0 }, msg: '', frac: 0, timer: null };
  const etaText = () => {
    if (S.abort || ETA.frac >= 1) return '';
    const r = PC.remainingTime(ETA.prior, (performance.now() - ETA.t0) / 1000, ETA.frac);
    return `（残りの目安：${PC.timeLabel(r)}）`;
  };
  const progress = (msg, frac) => {
    ETA.msg = msg; ETA.frac = frac;
    $('pmsg').textContent = msg + (S.running ? etaText() : ''); $('pbar').style.width = Math.round(frac * 100) + '%';
  };
  const ABORT = new Error('中止しました');
  async function run(f) {
    S.running = true; S.abort = false; $('run').disabled = true; $('reset').hidden = true; $('stop').hidden = false; $('stop').disabled = false;
    $('err').textContent = '';
    const runSig = sigOf();   // 照合したファイルの組み合わせ(照合の途中でファイルを変えても、照合したほうを覚える)
    Object.assign(ETA, { t0: performance.now(), prior: estimateSec() });
    progress('ファイルを開いています', 0);
    clearInterval(ETA.timer); ETA.timer = setInterval(() => { if (S.running) $('pmsg').textContent = ETA.msg + etaText(); }, 1000);
    const mode = f.marks && f.marks.length ? (f.old && f.old.length ? 'all' : 'marks') : f.old && f.old.length ? 'old' : 'new';
    const t0 = performance.now(), opened = [];
    try {
      const marks = await PC.markSource(f.marks); opened.push(...(marks.docs || []));
      const newDoc = await PC.openPdfs(f.nw); opened.push(newDoc);
      const oldDoc = f.old && f.old.length ? await PC.openPdfs(f.old) : null; if (oldDoc) opened.push(oldDoc);
      const res = await PC.analyze({ marks, newDoc, oldDoc, progress: (m, x) => { if (S.abort) throw ABORT; progress(m, x); } });
      S.opened = null;
      res.seconds = (performance.now() - t0) / 1000; res.markParts = marks.parts; res.newParts = newDoc.parts; res.oldParts = oldDoc ? oldDoc.parts : null; res.mode = mode;
      S.key = 'pc:' + [...f.marks, ...f.nw, ...(f.old || [])].map(x => x.name + ':' + x.size).join('|');
      try { S.verdict = JSON.parse(localStorage.getItem(S.key) || '{}'); } catch (e) { S.verdict = {}; }
      await show(res);
      S.doneMsg = `完了（${res.seconds.toFixed(1)}秒）`; progress(S.doneMsg, 1); S.runSig = runSig;
      $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });   // 結果へ動かす(下に出たことに気づくように)
      return res;
    } catch (e) {
      if (e === ABORT) { S.doneMsg = '中止しました'; $('pbar').style.width = '0'; return null; }
      console.error(e); $('err').textContent = '処理できませんでした：' + (e && e.message ? e.message : e); progress('エラー', 0);
      throw e;
    } finally {
      //   照合が終わったら(途中でやめたときも)、開いたPDFと文字を読む部品(OCR)を閉じて、メモリを手放す
      //   (結果の表示は縮めた画像で行うので、PDFは要らない。次の照合では、入れたファイルから開き直す)
      for (const d of opened) { try { await d.destroy(); } catch (e) { /* 閉じられなくても続ける */ } }
      if (PC.ocrRelease) { try { await PC.ocrRelease(); } catch (e) { /* 同上 */ } }
      S.running = false; S.abort = false; clearInterval(ETA.timer); ETA.t0 = 0; refresh();
    }
  }
  $('stop').onclick = () => { if (!S.running) return; S.abort = true; $('stop').disabled = true; ETA.msg = '中止しています…'; $('pmsg').textContent = ETA.msg; };
  $('run').onclick = () => run(files()).catch(() => {});
  $('reset').onclick = resetAll; $('reset2').onclick = resetAll;

  // ---- 結果の表示 ----
  const urlsOf = r => r ? [...(r.pages || []).flatMap(p => [p.left && p.left.url, p.right && p.right.url, p.base && p.base.url]), ...Array.from(r.oldPages || [], o => o && o.url)].filter(Boolean) : [];
  const dropRes = () => { for (const u of urlsOf(S.res)) URL.revokeObjectURL(u); S.res = null; $('printPages').innerHTML = ''; };
  async function show(res) {
    if (S.res && S.res !== res) dropRes();
    S.res = res; S.sel = null; S.place = null; S.page = 0; S.runMode = res.mode || 'marks';
    S.only = null; S.zoom = 1; S.vc = { L: null, R: null }; S.warned = false;   // 新しい結果は、絞り込み・拡大なしで出す
    S.imgs = res.pages.map(p => ({ L: null, R: null, A: null, Lurl: p.left ? p.left.url : null, Rurl: p.right ? p.right.url : null, lw: p.left ? p.left.w : 0, lh: p.left ? p.left.h : 0, rw: p.right ? p.right.w : 0, rh: p.right ? p.right.h : 0, region: p.region }));
    S.cache = new Map();
    if (S.imgs.length) await ensure(0);   // 成果物だけのチェックで項目がないときは、表示するページがない
    $('results').classList.remove('hidden');
    $('tabs').innerHTML = res.pages.map((_, i) => `<button class="btn small ${i === 0 ? 'on' : ''}" data-p="${i}" title="${esc(pageLabel(i + 1))}">${i + 1}</button>`).join('');
    $('tabs').querySelectorAll('button').forEach(b => b.onclick = () => { S.page = +b.dataset.p; S.place = null; S.vc = { L: null, R: null }; drawPage(); });
    //   パタパタ表示: 重ねて比べる相手(同じレイアウトの旧版・原稿)のあるページ・項目がなければ、ボタンを出さない
    const canFlip = res.pages.some((_, i) => pageFlip(i)) || res.findings.some(f => itemFlip(f));
    $('flipBtn').hidden = !canFlip; if (!canFlip && S.flip) setFlip(false);
    S.diffs = new Map(); S.diffDone = new Map(); $('diffBtn').hidden = !res.pages.some((_, i) => pageFlip(i)); if ($('diffBtn').hidden && S.diff) setDiff(false);
    renderAll();
  }
  const renderAll = () => { renderSummary(); renderList(); drawPage(); };
  // 結果の概要(詳細設定で外した項目は数えない)
  function renderSummary() {
    const res = S.res, F = res.findings.filter(enabled), ruleNote = res.rules.length ? '／全体の直し：' + res.rules.map(r => `「${r.frm}」→「${r.to}」`).join('、') : '';
    const nOff = res.findings.length - F.length;
    //   ページ数: 結果のページ(原稿のページごと)。成果物だけのチェックで項目がないときは、チェックした成果物のページ数
    const nNew = (res.newParts || []).reduce((n, x) => n + x.pages, 0);
    $('sumNote').textContent = res.pages.length ? res.pages.length + 'ページ' : `成果物 ${nNew}ページ`;
    placeLists.notes = [];
    const notes = [S.opened ? `保存した結果を開いています（${S.opened}）。照合し直してはいません` : '', ruleNote.replace(/^／/, ''), ...res.warn.map((text, i) => ({ text, places: res.warnPlaces?.[i] })), optOff.size ? `詳細設定で外した項目に当たる${nOff}件は出していません` : '', res.markParts && res.markParts.length ? 'ページの対応：' + mapSummary() : ''].filter(Boolean).map(note => typeof note === 'string' ? { text: note } : note);
    //   比べていない・確かめていない所の知らせ(ページが当たらない・文字データがないなど)は、見逃しにつながるので目立たせる
    const GAP = /比べていません|比べられませんでした|照合していません|見つかりませんでした|確かめていません|行っていません|うまく合いません/, gaps = notes.filter(n => GAP.test(n.text)).length;
    $('notes').innerHTML = notes.map(({ text, places }) => `<li${GAP.test(text) ? ' class="nocmp"' : ''}>${oneCountHtml(text, places, '', 'notes')}</li>`).join('');
    //   お知らせ: ふだんは畳んで件数だけ。項目が1件もないとき(なぜ0件かが分かるように)と、比べていない所の知らせがあるときは開いておく
    $('notesBox').hidden = !notes.length; $('notesSum').textContent = gaps ? `お知らせ ${notes.length}件（比べていない所があります）` : `お知らせ ${notes.length}件`;
    $('notesBox').classList.toggle('warn', gaps > 0);
    if ((!F.length || gaps) && notes.length) $('notesBox').open = true;
    //   2つのまとまり(直す必要がありそう・確認だけ)と、件数のある種類の札。見出しや札を押すと、それだけを一覧とページに出す(もう一度押すと全部に戻る)
    const need = GROUPS.filter(g => g.need), look = GROUPS.filter(g => !g.need && !g.minor), nOf = g => F.filter(f => groupOf(f) === g).length;
    const nNeed = F.filter(f => groupOf(f).need).length, nLook = F.filter(f => look.includes(groupOf(f))).length, nAuto = F.filter(f => groupOf(f).auto).length, nOut = F.filter(f => groupOf(f).key === 'OUT').length;
    const chips = gs => gs.filter(nOf).map(g => { const light = F.filter(f => groupOf(f) === g && isLight(f)).length; return `<button class="fchip ${S.only === g.key ? 'on' : ''}" data-f="${g.key}" title="${esc(g.label)}（押すとこの種類だけを表示。もう一度押すと全部に戻る）">${esc(short(g.label))}<b>${nOf(g)}</b>${light ? `<small>うち念のため${light}</small>` : ''}</button>`; }).join('');
    const head = (k, n) => `<button class="sumhd ${S.only === k ? 'on' : ''}" data-f="${k}" ${n ? '' : 'disabled'} title="押すとこのまとまりだけを表示（もう一度押すと全部に戻る）">${LV[k]}<b>${n}件</b></button>`;
    $('summary').classList.toggle('filtering', !!S.only);
    $('summary').innerHTML = (nNeed ? `<div class="sumgrp need" style="--c: var(--c-need)">${head('need', nNeed)}<div class="fchips">${chips(need)}</div></div>`
      : '<div class="sumgrp clear"><div class="sumhd" style="cursor:default">直す必要がありそう<b>0件</b></div><div class="clearmsg"><i>✓</i>直す必要がありそうな所は見つかりませんでした</div></div>') +
      `<div class="sumgrp look" style="--c: var(--c-look)">${head('look', nLook)}<div class="fchips">${nLook ? chips(look) : '<span class="hint">ありません</span>'}</div>` +
      (nAuto ? `<div class="hint sumtip" title="一覧には出していません。「参考も表示」で見られます">ほか、自動で確認済み ${nAuto}件</div>` : '') +
      (nOut ? `<div class="hint sumtip" title="印刷されない所なので数えていません。「参考も表示」で見られます">ほか、仕上がりの外（印刷されない所）の変化 ${nOut}件（数えていません）</div>` : '') + '</div>';
    $('summary').querySelectorAll('[data-f]').forEach(el => el.onclick = () => setOnly(S.only === el.dataset.f ? null : el.dataset.f));
  }
  //   絞り込み: need・look(まとまり)か、種類の key。null は全部
  function setOnly(k) { S.only = k; renderSummary(); renderList(); drawPage(); }
  const onlyLabel = k => LV[k] || short((GROUPS.find(g => g.key === k) || { label: '' }).label);

  // ページの画像は、表示するときに読み込む(大きなページが多いときに、一度に展開してメモリが足りなくならないように)
  const loadImg = url => { if (!url) return Promise.resolve(null); if (!S.cache.has(url)) { const im = new Image(); im.src = url; S.cache.set(url, im.decode().then(() => im)); } return S.cache.get(url); };
  //   A: パタパタ表示で成果物と交互に出す画像(旧版・原稿)。パタパタ表示のときだけ読み込む
  async function ensure(i) { const im = S.imgs[i], fl = S.flip && pageFlip(i); if (im.Lurl && !im.L) im.L = await loadImg(im.Lurl); if (im.Rurl && !im.R) im.R = await loadImg(im.Rurl); if (fl && !im.A) im.A = await loadImg(fl.url); }
  const ready = i => { const im = S.imgs[i]; return (!im.Lurl || im.L) && (!im.Rurl || im.R) && (!S.flip || im.A || !pageFlip(i)); };

  // ---- パタパタ表示(あおり): 旧版(なければ原稿)と成果物を、同じ所に重ねて交互に出す。変わった所だけが動いて見える ----
  //   ページの相手: 同じレイアウトの旧版のページ(M: 旧版の画素 → 成果物の画素)か、成果物に重ねて比べた原稿(注釈を消した描画。位置は同じ)
  const pageFlip = i => {
    const pg = S.res && S.res.pages[i], fl = pg && pg.flip; if (!fl) return null;
    if (fl.old != null) { const o = (S.res.oldPages || [])[fl.old]; return o && fl.M ? { url: o.url, w: o.w, h: o.h, M: fl.M, label: '旧版' } : null; }
    const im = pg.base || pg.left; return fl.src && im ? { url: im.url, w: im.w, h: im.h, M: fl.M || null, label: '原稿' } : null;
  };
  //   項目の相手: 項目に旧版の所があればその旧版のページ、なければページの相手
  const itemFlip = f => {
    if (f.old && f.old.M) { const o = (S.res.oldPages || [])[f.old.p]; if (o) return { url: o.url, w: o.w, h: o.h, M: f.old.M, label: '旧版' }; }
    return pageFlip(f.page - 1);
  };
  //   相手(旧版・原稿)の側の枠を、成果物の画素で: 旧版の所があれば位置合わせで写したもの、原稿と成果物の位置が同じページなら原稿の枠、
  //   どちらでもなければ成果物の枠(パタパタ表示で、旧版・原稿の場面には、その側の変わった所を囲む)
  const aBoxes = (f, A) => {
    if (f.old && f.old.box && f.old.M) return [PC.mapBox(f.old.M, f.old.box)];
    if (!A.M && !f.onNew && !f.newOnly) return [...marks(f, 'L'), ...(f.moreBoxes || [])];
    return [...marks(f, 'R'), ...(f.moreNboxes || [])];
  };
  //   相手の画像を、成果物の画素 (x, y) が画面の (ox + (x - x0) * s, oy + (y - y0) * s) に来るように描く
  const drawAligned = (ctx, img, A, s, x0, y0, ox, oy) => {
    const M = A.M || [1, 0, 0, 0, 1];
    ctx.save(); ctx.transform(s * M[0], s * M[1], -s * M[1], s * M[4], ox + s * (M[2] - x0), oy + s * (M[3] - y0)); ctx.drawImage(img, 0, 0, A.w, A.h); ctx.restore();
  };
  //   いま出している画像の札(左上。灰＝旧版・原稿、青＝成果物)
  const flipBadge = (ctx, x, y, isA, label) => {
    ctx.save(); ctx.font = 'bold 13px sans-serif';
    const t = isA ? label : '成果物', w = ctx.measureText(t).width + 18;
    ctx.fillStyle = isA ? '#5b6475' : '#2f6fdb'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, 22, 11) : ctx.rect(x, y, w, 22); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(t, x + 9, y + 11.5); ctx.restore();
  };
  // ---- 差分の赤い表示: 成果物のページの上に、相手(パタパタと同じ旧版・原稿)と色の違う所を赤く塗って出す(パタパタとは別の見方) ----
  //   違う所: どれかの色の差が 22 を超え、相手のまわり 5×5 画素の色の範囲(±22)にも入らない画素(2画素ほどのずれ・字のふちのぼかし・
  //   画像の圧縮のゆらぎは、違いにしない。照合の「見た目の違い」と同じ見方。表示用の画像は 55% に薄めてあるので、照合の 40 に当たる 22 で見る)。
  //   成果物は薄くし、違う画素を赤く(1画素ふくらませて)塗る。
  //   表示用の画像(ページの縮小画像)で、ページごとに1回だけ作る
  function setDiff(on) {
    S.diff = !!on;
    if (S.diff && S.flip) setFlip(false);
    $('diffBtn').classList.toggle('on', S.diff); $('diffBtn').textContent = S.diff ? '差分を消す' : '差分を赤で';
    drawPage();
  }
  function diffImage(i) {
    const im = S.imgs[i], A = pageFlip(i);
    if (!A || !im.R) return null;
    if (!S.diffs.has(i)) S.diffs.set(i, (async () => {
      const a = await loadImg(A.url), W = im.R.naturalWidth, H = im.R.naturalHeight, kk = W / im.rw;
      const canvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d', { willReadFrequently: true })]; };
      const [cn, xn] = canvas(), [, xo] = canvas();
      xn.drawImage(im.R, 0, 0, W, H); const N = xn.getImageData(0, 0, W, H).data;
      xo.fillStyle = '#fff'; xo.fillRect(0, 0, W, H); drawAligned(xo, a, A, kk, 0, 0, 0, 0); const O = xo.getImageData(0, 0, W, H).data;
      const T = 22, R = 2, m = new Uint8Array(W * H);   // 表示用の画像は 55% に薄めてあるので、照合の 40 に当たる差は 22
      const outside = (P, Q, x, y) => {   // P の (x, y) の色が、Q のまわり 5×5 の色の範囲の外か
        const p = 4 * (y * W + x);
        for (let c = 0; c < 3; c++) {
          let lo = 255, hi = 0;
          for (let yy = Math.max(0, y - R); yy <= Math.min(H - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(W - 1, x + R); xx++) { const v = Q[4 * (yy * W + xx) + c]; if (v < lo) lo = v; if (v > hi) hi = v; }
          if (P[p + c] < lo - T || P[p + c] > hi + T) return true;
        }
        return false;
      };
      let n = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const p = 4 * (y * W + x);
          if (Math.abs(N[p] - O[p]) <= T && Math.abs(N[p + 1] - O[p + 1]) <= T && Math.abs(N[p + 2] - O[p + 2]) <= T) continue;
          if (outside(N, O, x, y) || outside(O, N, x, y)) { m[y * W + x] = 1; n++; }
        }
        if (y % 64 === 63) await new Promise(r => setTimeout(r, 0));   // 画面が止まらないように
      }
      const out = xn.createImageData(W, H), D = out.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const p = 4 * (y * W + x);
        let hit = m[y * W + x];
        for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1) && !hit; yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1) && !hit; xx++) hit = m[yy * W + xx];
        if (hit) { D[p] = 230; D[p + 1] = 0; D[p + 2] = 0; }
        else for (let c = 0; c < 3; c++) D[p + c] = 255 - (255 - N[p + c]) * 0.3;
        D[p + 3] = 255;
      }
      xn.putImageData(out, 0, 0);
      return { canvas: cn, n, label: A.label };
    })());
    return S.diffs.get(i);
  }
  $('diffBtn').onclick = () => setDiff(!S.diff);
  const FLIP_MS = 650;
  function setFlip(on) {
    S.flip = !!on; S.phase = 1; clearInterval(S.flipT);
    if (S.flip && S.diff) { S.diff = false; $('diffBtn').classList.remove('on'); $('diffBtn').textContent = '差分を赤で'; }
    if (S.flip) S.flipT = setInterval(() => { if (document.hidden || !S.res) return; S.phase ^= 1; flipTick(); }, FLIP_MS);
    $('flipBtn').classList.toggle('on', S.flip); $('flipBtn').textContent = S.flip ? 'パタパタを止める' : 'パタパタ';
    document.querySelectorAll('.item').forEach(updFlipFig);
    drawPage();
  }
  function flipTick() {
    if ($('results').classList.contains('hidden')) return;
    if (pageFlip(S.page)) drawPage();
    const c = S.sel != null && document.querySelector('.item.sel .flipfig canvas'); if (c) drawFlip(c, S.res.findings[S.sel]);
  }
  //   選んだ項目の切り抜き: パタパタ表示のときは、旧版(原稿)と成果物の切り抜きの代わりに、交互に出す1枚にする
  function updFlipFig(el) {
    if (!S.res) return;
    const f = S.res.findings[+el.dataset.id], crops = el.querySelector('.crops'), on = S.flip && el.classList.contains('sel') && !!itemFlip(f);
    let fig = crops.querySelector('.flipfig');
    if (on && !fig) { crops.insertAdjacentHTML('afterbegin', `<figure class="flipfig"><canvas data-side="F" width="560" height="200"></canvas><figcaption>パタパタ：${esc(itemFlip(f).label)}と成果物を同じ所で交互に表示しています（動いて見える所が変わった所）</figcaption></figure>`); fig = crops.querySelector('.flipfig'); drawFlip(fig.querySelector('canvas'), f); }
    if (!on && fig) fig.remove();
    crops.classList.toggle('flipping', on);
    const b = el.querySelector('.flipb'); if (b) b.textContent = S.flip ? 'パタパタを止める' : 'パタパタで見る';
  }
  function drawFlip(c, f) {
    const A = itemFlip(f); if (!A || !ready(f.page - 1)) return;
    loadImg(A.url).then(img => {
      //   切り抜く範囲: 両方の側の変わった所を含む所(場面が変わっても動かさない)
      const rb = marks(f, 'R').length ? marks(f, 'R') : [f.nbox || f.box], ab = aBoxes(f, A);
      const im = S.imgs[f.page - 1], [x0, y0, x1, y1] = cropOf([...rb, ...ab]), w = x1 - x0, h = y1 - y0, ctx = c.getContext('2d');
      const W = c.width = 560, H = c.height = Math.max(90, Math.min(300, Math.round(W * h / w))), s = Math.min(W / w, H / h), ox = (W - w * s) / 2, oy = (H - h * s) / 2;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, w * s, h * s); ctx.clip();
      if (S.phase === 0) drawAligned(ctx, img, A, s, x0, y0, ox, oy);
      else if (im.R) { const kk = im.R.naturalWidth / im.rw; ctx.drawImage(im.R, x0 * kk, y0 * kk, w * kk, h * kk, ox, oy, w * s, h * s); }
      ctx.restore();
      //   変わった所の枠(いま出している側の枠を、線だけ。中の字が見えるように)
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue(f.id === S.sel ? '--sel' : '--c-' + colorOf(f)).trim(); ctx.lineWidth = 2;
      for (const b of (S.phase === 0 ? ab : marks(f, 'R'))) ctx.strokeRect(ox + (b[0] - x0 - 4) * s, oy + (b[1] - y0 - 4) * s, (b[2] - b[0] + 8) * s, (b[3] - b[1] + 8) * s);
      flipBadge(ctx, 6, 6, S.phase === 0, A.label);
    });
  }

  // ページの表示名: 原稿の何ページ目が、成果物のどのページ(のどちら側)に当たるか。ファイルが複数ならファイル名も示す
  const nm = (parts, x) => (parts || []).length > 1 ? `${x.name} の` : '';
  const newPlace = p => {   // 結果の p ページ目(原稿のページ)が当たる成果物の場所(「2ページ目・右側」)。なければ null
    const pg = S.res.pages[p - 1], im = S.imgs[p - 1], n = pg.q >= 0 ? PC.pageOf(S.res.newParts, pg.q) : null;
    if (!n) return null;
    const r = pg.region || (pg.crop && pg.crop.map(v => v * PC.S)), c = r && im && im.rw ? (r[0] + r[2]) / 2 / im.rw : 0.5, wide = r && im && im.rw && im.rw > im.rh && r[2] - r[0] < 0.7 * im.rw;   // 左右は、横長のページ(見開き)のときだけ
    return nm(S.res.newParts, n) + n.page + 'ページ目' + (wide ? (c < 0.4 ? '・左側' : c > 0.6 ? '・右側' : '') : '');
  };
  //   結果のページは原稿のページごと(データファイルのページは、載っている成果物のページごとに分かれることがある)
  const srcOf = p => { const pg = S.res.pages[p - 1]; return pg.kind === 'newonly' ? null : pg.src != null ? pg.src : p - 1; };   // 成果物だけのページは原稿なし
  const srcName = p => { const pg = S.res.pages[p - 1], o = PC.pageOf(S.res.markParts, srcOf(p)); return pg.label || (o ? nm(S.res.markParts, o) + o.page + 'ページ目' : ''); };
  const pageLabel = p => S.res.pages[p - 1].kind === 'newonly' ? `p.${p}（成果物 ${newPlace(p)} だけを確認）` : `p.${p}（原稿 ${srcName(p)} → 成果物 ${newPlace(p) || 'なし'}）`;
  // ページの対応の一覧(結果の概要に出す)。対応のない原稿のページが続くときはまとめる。同じデータファイルのページは1つにまとめる
  const mapSummary = () => {
    const out = [], P = S.res.pages;
    for (let p = 1; p <= P.length; p++) {
      const pg = P[p - 1], n = newPlace(p);
      if (pg.kind === 'newonly') continue;
      if (pg.label) {
        const prev = out[out.length - 1];
        if (prev && prev.label === pg.label) { if (n) prev.to.push(n); } else out.push({ label: pg.label, to: n ? [n] : [] });
        continue;
      }
      if (!n) { let e = p; while (e + 1 <= P.length && !P[e].label && !newPlace(e + 1)) e++; out.push(`原稿${srcOf(p) + 1}${e > p ? '〜' + (srcOf(e) + 1) : ''} → なし`); p = e; continue; }
      out.push(`原稿${srcOf(p) + 1} → 成果物 ${n}`);
    }
    return out.map(x => typeof x === 'string' ? x : `${x.label} → ${x.to.length ? '成果物 ' + x.to.join('・') : 'なし'}`).join('、');
  };;
  const visible = f => {
    if (!enabled(f)) return false;
    const g = groupOf(f);
    if (g.minor && !$('showMinor').checked) return false;
    if (S.only && !(S.only === 'need' ? g.need : S.only === 'look' ? !g.need && !g.minor : g.key === S.only)) return false;
    if ($('hideDone').checked && (S.verdict[f.id] || {}).v === 'ok') return false;
    return true;
  };
  const order = f => { const gi = GROUPS.indexOf(groupOf(f)); return [gi, f.check.includes('見当たらない') || f.cat === 'B' ? 0 : 1, (f.how || '').includes('引き出し線の可能性') ? 1 : 0, f.page, f.box[1], f.box[0]]; };
  const cmp = (a, b) => { const x = order(a), y = order(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  let observer = null;
  function renderList() {
    const F = S.res.findings.filter(visible).sort(cmp), list = $('list');
    placeLists.list = [];
    if (observer) observer.disconnect();
    //   絞り込み中は、そのことを一覧の上に示す(見落とさないように)。ページの枠の色の説明は、出ている色だけ
    $('fnote').hidden = !S.only;
    if (S.only) { $('fnote').innerHTML = `「${esc(onlyLabel(S.only))}」だけを表示しています <button class="btn small" id="fAll">全部を表示</button>`; $('fAll').onclick = () => setOnly(null); }
    renderLegend(F);
    renderProgress();
    if (!F.length) { list.innerHTML = '<div class="empty">表示する項目はありません</div>'; return; }
    list.innerHTML = F.map((f, k) => {
      const v = S.verdict[f.id] || {}, [title, todo] = verdictOf(f), description = todoHtml(f, todo);
      return `<div class="item ${S.sel === f.id ? 'sel' : ''} ${isLight(f) ? 'light' : ''}" data-id="${+f.id}" style="--c: var(--c-${colorOf(f)})">
        <div class="hd"><span class="pnum">${k + 1}</span><span class="selmark">選択中</span><span class="tag" title="${esc(todo)}">${esc(title)}</span><span class="todo ${f.cat === 'J' || f.rec || f.merge || description.includes('class="place-toggle"') ? 'keep' : ''}">${description}</span><span class="pg" title="${esc(pageLabel(f.page))}">p.${+f.page}${f.ref ? ' ' + esc(f.goneN && f.refs.length > 1 ? `${f.refs[0]}〜${f.refs[f.refs.length - 1]}` : f.refs ? f.refs.slice(0, 3).join('・') + (f.refs.length > 3 ? ' ほか' : '') : f.ref) : ''}</span></div>
        ${whatHtml(f)}${f.more ? `<div class="meta">同じ違いが全部で ${countHtml(`${+f.more} か所`, f.places?.repeated, '同じ違い')}あります（ページの表示で枠を確認）</div>` : ''}${f.vsOld && !f.fromOld ? `<div class="meta">旧版：${f.vsOld === 'same' ? (f.cat === 'T' ? '同じ（前回のまま。直っていない可能性）' : '同じ') : (f.cat === 'T' ? '旧版からも変わっています' : '旧版から変わっています（原稿にない変更）')}</div>` : ''}${f.goneN ? `<div class="meta" title="原稿のうち載せない部分なら OK にしてください">成果物に見当たらない${f.refs && f.refs.length ? '行' : 'まとまり'}が ${+f.goneN} 続いています${f.refs && f.refs.length ? `（${esc(f.refs[0])}〜${esc(f.refs[f.refs.length - 1])}）` : ''}</div>` : ''}${markOf(f)}
        ${itemFlip(f) ? `<div class="flipbar"><button class="btn small flipb" title="${esc(itemFlip(f).label)}と成果物を同じ所に重ねて、交互に表示します（キー：P）。ページの表示も同じように切り替わります">${S.flip ? 'パタパタを止める' : 'パタパタで見る'}</button></div>` : ''}
        <div class="crops">${f.old ? '<figure><canvas data-side="O" width="300" height="130"></canvas><figcaption>旧版</figcaption></figure>' : ''}${f.newOnly ? '' : '<figure><canvas data-side="L" width="300" height="130"></canvas><figcaption>原稿</figcaption></figure>'}<figure><canvas data-side="R" width="300" height="130"></canvas><figcaption>成果物${f.approx ? '（およその位置）' : ''}</figcaption></figure>${f.noteBox ? '<figure class="note"><canvas data-side="N" width="300" height="80"></canvas><figcaption>赤字の書き込み</figcaption></figure>' : ''}</div>
        <div class="judge"><button class="btn small ${v.v === 'ok' ? 'on' : ''}" data-v="ok">OK</button><button class="btn small ${v.v === 'fix' ? 'on' : ''}" data-v="fix">要修正</button><button class="btn small ${v.v === 'hold' ? 'on' : ''}" data-v="hold">保留</button><input placeholder="メモ" value="${esc(v.memo || '')}" title="キー：1 OK・2 要修正・3 保留／↑↓ 前後の項目${itemFlip(f) ? '／P パタパタ／D 差分を赤で' : ''}"></div>
      </div>`;
    }).join('');
    // 切り抜きは画面に入ったものから描く
    observer = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { drawCrops(e.target); observer.unobserve(e.target); } }), { rootMargin: '400px' });
    list.querySelectorAll('.item').forEach(el => {
      observer.observe(el);
      const id = +el.dataset.id;
      el.onclick = ev => { if (ev.target.closest('.judge, .place-toggle, .place-list')) return; if (ev.target.closest('.flipb')) { if (S.sel !== id) select(id, false); setFlip(!S.flip); return; } select(id, false); };
      if (S.sel === id) updFlipFig(el);
      el.querySelectorAll('.judge button').forEach(b => b.onclick = () => judge(id, b.dataset.v));
      el.querySelector('.judge input').oninput = e => { const v = S.verdict[id] || {}; v.memo = e.target.value; S.verdict[id] = v; save(); };
    });
  }
  //   ページの枠の色の説明: 出ている色だけ。項目を選んでいれば、その色(オレンジ)も
  function renderLegend(F = S.res.findings.filter(visible)) {
    const sf = S.sel != null ? S.res.findings[S.sel] : null;
    $('legend').innerHTML = Object.keys(LV).filter(l => F.some(f => f.cat !== 'F2' && colorOf(f) === l)).map(l => `<span style="--c: var(--c-${l})"><i></i>${LV[l]}</span>`).join('') +
      (sf && visible(sf) ? '<span class="selk" style="--c: var(--sel)"><i></i>選択中</span>' : '');
  }
  // 判定を付ける(同じものをもう一度押すと外す)。付けた判定を返す
  function judge(id, val) {
    const v = S.verdict[id] || {}; v.v = v.v === val ? '' : val; S.verdict[id] = v; save();
    const el = document.querySelector(`.item[data-id="${id}"]`);
    if (el) el.querySelectorAll('.judge button').forEach(x => x.classList.toggle('on', x.dataset.v === v.v));
    // 「確認済み（OK）を隠す」がオンなら、OKにした項目をすぐ一覧から外す(ほかの項目の位置はそのまま)
    if (el && v.v === 'ok' && $('hideDone').checked) { if (observer) observer.unobserve(el); el.remove(); if (S.sel === id) S.sel = null; if (!$('list').querySelector('.item')) $('list').innerHTML = '<div class="empty">表示する項目はありません</div>'; renderLegend(); drawPage(); }
    renderProgress();
    return v.v;
  }
  // 確認の進み具合: 一覧に出す項目(参考を除く)のうち、OK・要修正・保留を付けたもの
  function renderProgress() {
    if (!S.res) return;
    const T = S.res.findings.filter(f => enabled(f) && !groupOf(f).minor), V = T.map(f => (S.verdict[f.id] || {}).v || ''), n = T.length, done = V.filter(Boolean).length;
    const fix = V.filter(v => v === 'fix').length, hold = V.filter(v => v === 'hold').length;
    $('jprog').innerHTML = n ? `確認 ${done} / ${n}件<span class="bar"><i style="width:${Math.round(100 * done / n)}%"></i></span>${fix || hold ? `<span class="sub">要修正 ${fix}・保留 ${hold}</span>` : ''}` : '';
    $('nextU').hidden = !n;
  }
  // 一覧の中を移る: 前・次の項目、まだ判定を付けていない次の項目
  const shown = () => [...$('list').querySelectorAll('.item')];
  function stepItem(d) {
    const L = shown(); if (!L.length) return;
    const i = L.findIndex(el => +el.dataset.id === S.sel), j = i < 0 ? (d > 0 ? 0 : L.length - 1) : Math.min(L.length - 1, Math.max(0, i + d));
    select(+L[j].dataset.id, true);
  }
  function nextUnchecked() {
    const L = shown(); if (!L.length) return;
    const i = L.findIndex(el => +el.dataset.id === S.sel);
    for (let k = 1; k <= L.length; k++) { const id = +L[(i + k + L.length) % L.length].dataset.id; if (!(S.verdict[id] || {}).v) { select(id, true); return; } }
    $('jprog').insertAdjacentHTML('beforeend', '<span class="sub">（表示中の項目は、すべて確認しました）</span>');
  }
  $('nextU').onclick = nextUnchecked;
  //   キー操作(一覧の項目を選んでいるとき): ↑↓ 前・次の項目、1 OK・2 要修正・3 保留(付けたら次の項目へ)。文字を入れる欄では使わない
  document.addEventListener('keydown', ev => {
    if (!S.res || S.sel == null || $('results').classList.contains('hidden') || !$('savePop').hidden || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
    if (ev.target && ev.target.closest && ev.target.closest('input, textarea, select, [contenteditable="true"], .place-toggle, .place-row')) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); stepItem(ev.key === 'ArrowDown' ? 1 : -1); return; }
    const val = { 1: 'ok', 2: 'fix', 3: 'hold' }[ev.key];
    if (!val) return;
    ev.preventDefault();
    const cur = S.sel, L = shown(), i = L.findIndex(el => +el.dataset.id === cur), next = i >= 0 && L[i + 1] ? +L[i + 1].dataset.id : null;
    if (judge(cur, val) && next != null) select(next, true);
  });
  //   P: パタパタ表示の切り替え(項目を選んでいなくても使える)
  document.addEventListener('keydown', ev => {
    const k = ev.key === 'p' || ev.key === 'P' ? 'flip' : ev.key === 'd' || ev.key === 'D' ? 'diff' : null;
    if (!k) return;
    if (!S.res || $('results').classList.contains('hidden') || $(k + 'Btn').hidden || !$('savePop').hidden || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
    if (ev.target && ev.target.closest && ev.target.closest('input, textarea, select, [contenteditable="true"], .place-toggle, .place-row')) return;
    ev.preventDefault(); if (k === 'flip') setFlip(!S.flip); else setDiff(!S.diff);
  });
  $('flipBtn').onclick = () => setFlip(!S.flip);
  const save = () => { try { localStorage.setItem(S.key, JSON.stringify(S.verdict)); } catch (e) { /* 保存できない環境でも動作は続ける */ } };

  // 枠: 違う字が分かっていればその位置、なければ変わった範囲
  const marks = (f, side) => {
    if (side === 'L') return f.onNew ? [] : (f.pboxes && f.pboxes.length && !f.same ? f.pboxes : [f.box]);
    return f.pnboxes && f.pnboxes.length && !f.same ? f.pnboxes : f.nbox ? [f.nbox] : [];   // 見た目の違いは、まとめた所ごとの枠をすべて描く
  };
  // 切り抜きの範囲: 違う字のまわりに、字の大きさに合わせた余白を付ける(小さい字は大きく写るように、狭めに切る)
  function cropBox(f, side) { const bs = marks(f, side); return cropOf(bs.length ? bs : [side === 'R' && f.nbox ? f.nbox : f.box]); }
  function cropOf(bs) {
    const b = PC.union(bs), hs = bs.map(x => x[3] - x[1]).sort((p, q) => p - q), ch = Math.max(10, hs[hs.length >> 1]);
    const m = Math.min(60, Math.max(12, 1.5 * ch)), minW = Math.min(360, Math.max(160, 14 * ch));
    let [x0, y0, x1, y1] = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
    if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }   // 小さい違いは少し広めに(前後の文脈が見えるように)
    return [x0, y0, x1, y1];
  }
  // 旧版の切り抜き(旧版から変わった所の項目)
  async function drawOld(c, f, col) {
    const pg = S.res.oldPages && S.res.oldPages[f.old.p];
    if (!pg || !f.old.box) return;
    const im = await loadImg(pg.url), b = f.old.box, m = 40;
    const [x0, y0, x1, y1] = [b[0] - m, b[1] - m, Math.max(b[2] + m, b[0] + 200), b[3] + m], w = x1 - x0, h = y1 - y0, ctx = c.getContext('2d');
    const W = c.width = 360, H = c.height = Math.max(60, Math.min(220, Math.round(W * h / w))), sc = Math.min(W / w, H / h), ox = (W - w * sc) / 2, oy = (H - h * sc) / 2, kk = im.naturalWidth / pg.w;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(im, x0 * kk, y0 * kk, w * kk, h * kk, ox, oy, w * sc, h * sc);
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash([5, 3]); ctx.strokeRect(ox + (b[0] - x0 - 3) * sc, oy + (b[1] - y0 - 3) * sc, (b[2] - b[0] + 6) * sc, (b[3] - b[1] + 6) * sc); ctx.setLineDash([]);
  }
  //   枠の色: 選んだ項目はオレンジ(ページの表示の枠と同じ色)、ほかは項目の色
  function drawCrops(el) {
    const f0 = S.res.findings[+el.dataset.id];
    if (!ready(f0.page - 1)) { ensure(f0.page - 1).then(() => drawCrops(el)); return; }
    el.dataset.drawn = '1';
    const f = f0, im = S.imgs[f.page - 1], col = getComputedStyle(document.documentElement).getPropertyValue(f.id === S.sel ? '--sel' : '--c-' + colorOf(f)).trim();
    el.querySelectorAll('canvas').forEach(c => {
      if (c.dataset.side === 'O') { drawOld(c, f, col); return; }
      if (c.dataset.side === 'F') { drawFlip(c, f); return; }
      const side = c.dataset.side, [x0, y0, x1, y1] = side === 'N' ? [f.noteBox[0] - 15, f.noteBox[1] - 15, f.noteBox[2] + 15, f.noteBox[3] + 15] : cropBox(f, side), w = x1 - x0, h = y1 - y0, ctx = c.getContext('2d');
      const W = c.width = 360, H = c.height = Math.max(60, Math.min(220, Math.round(W * h / w)));
      const s = Math.min(W / w, H / h), ox = (W - w * s) / 2, oy = (H - h * s) / 2;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      const src = side === 'R' ? im.R : im.L;
      if (!src) return;
      const kk = src.naturalWidth / (side === 'R' ? im.rw : im.lw);   // 表示用に縮めた画像の倍率
      ctx.drawImage(src, x0 * kk, y0 * kk, w * kk, h * kk, ox, oy, w * s, h * s);
      if (side === 'N') return;   // 書き込みには枠を付けない
      for (const b of marks(f, side)) {
        const r = [ox + (b[0] - x0 - 3) * s, oy + (b[1] - y0 - 3) * s, (b[2] - b[0] + 6) * s, (b[3] - b[1] + 6) * s];
        ctx.globalAlpha = 0.18; ctx.fillStyle = col; ctx.fillRect(...r); ctx.globalAlpha = 1;
        ctx.strokeStyle = col; ctx.lineWidth = 2; if (f.approx && side === 'R') ctx.setLineDash([5, 3]); ctx.strokeRect(...r); ctx.setLineDash([]);
      }
    });
  }

  function select(id, fromViewer, keepView, place = null) {
    const prev = S.sel; S.sel = id; S.place = place; const f = S.res.findings[id];
    document.querySelectorAll('.item').forEach(el => el.classList.toggle('sel', +el.dataset.id === id));
    //   切り抜きの枠の色を変える(前に選んでいた項目は項目の色に戻す)。まだ描いていないものは、画面に入ったときに描く
    for (const x of new Set([prev, id])) { const el = x != null && document.querySelector(`.item[data-id="${x}"]`); if (el) updFlipFig(el); if (el && el.dataset.drawn) drawCrops(el); }
    renderLegend();
    if (fromViewer) { const el = document.querySelector(`.item[data-id="${id}"]`); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    const page = (place || f).page - 1;
    if (S.page !== page) S.vc = { L: null, R: null };
    S.page = page;
    if (place) { const center = mid([place.box]); S.vc = { L: center, R: center }; }
    else if (S.zoom > 1 && !keepView) centerOn(f);
    drawPage(true);
  }
  //   拡大したときの中心(ページの画素): 項目の枠の真ん中。片側に枠がなければ、もう片側と同じ所
  const mid = bs => { const b = PC.union(bs); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  function centerOn(f) { const L = marks(f, 'L'), R = marks(f, 'R'), cl = L.length ? mid(L) : null, cr = R.length ? mid(R) : null; S.vc = { L: cl || cr, R: cr || cl }; }

  // ページ表示: 左に原稿、右に成果物(それぞれ半分の幅に合わせる)。判定の枠を重ね、内容で照合したページは対応する範囲を点線で示す
  //   拡大(＋・－、Ctrl＋ホイール): 原稿と成果物の同じ所を並べて大きく出す。ドラッグ・ホイールで動かすと両方が一緒に動き、項目を選ぶとその所へ寄る
  const ZL = [1, 1.5, 2, 3, 4, 6];
  let geo = null;
  const viewMaxH = () => { const v = parseFloat(getComputedStyle($('vscroll')).maxHeight); return isFinite(v) && v > 100 ? v : Math.max(300, window.innerHeight - 130); };
  function drawPage(scrollToSel) {
    if (!S.res) return;
    if (!S.imgs.length) { $('pinfo').textContent = '表示するページはありません'; const c = $('vcanvas'); c.width = c.height = 0; c.style.height = '0px'; geo = null; return; }
    if (!ready(S.page)) { ensure(S.page).then(() => drawPage(scrollToSel)); return; }
    $('tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.p === S.page));
    //   パタパタ表示: 成果物の位置に旧版(原稿)を重ね、1つの表示で交互に出す(相手のないページは、ふつうに並べる)
    const im = S.imgs[S.page], fl = S.flip && im.R ? pageFlip(S.page) : null;
    //   差分の赤い表示: 作ってあれば成果物の代わりに出す(まだなら作ってから描き直す)
    let dimg = null;
    if (S.diff && im.R && pageFlip(S.page)) {
      const pr = diffImage(S.page), done = S.diffDone || (S.diffDone = new Map());
      if (done.has(S.page)) dimg = done.get(S.page);
      else { const pg = S.page; pr.then(r => { done.set(pg, r); if (S.page === pg && S.diff) drawPage(); }); }
    }
    $('pinfo').textContent = S.flip && !fl ? 'このページはパタパタできません（重ねる旧版・原稿がありません）'
      : S.diff && !pageFlip(S.page) ? 'このページは差分を出せません（重ねる旧版・原稿がありません）'
      : S.diff && !dimg ? '差分を作っています…'
      : dimg ? `赤：${dimg.label}と色の違う所（成果物は薄く表示）${dimg.n ? '' : '。違う所はありません'}` : '';
    //   原稿の画像がないページ(成果物だけ・旧版との比べ合わせ)は、成果物を幅いっぱいに出す
    const one = (!im.L && !!im.R) || !!fl, gap = 16, cw = $('vscroll').clientWidth - 2, dpr = window.devicePixelRatio || 1, half = one ? cw : (cw - gap) / 2;
    $('vcap').classList.toggle('one', one);
    const nP = esc(newPlace(S.page + 1) || ''), sP = esc(srcName(S.page + 1) || '');   // 見出しに、どのページかを添える(ページの対応の一行の代わり)
    $('vcap').innerHTML = fl ? `<div class="flipcap"><span class="${S.phase ? '' : 'on'}">${esc(fl.label)}</span>⇄<span class="${S.phase ? 'on' : ''}">成果物</span></div>` : one ? `<div>成果物 ${nP}</div>` : `<div>原稿 ${sP}</div><div>成果物 ${nP}</div>`;
    const sR0 = im.R ? half / im.rw : 1, sL0 = im.L && !fl ? half / im.lw : sR0, ox = one ? 0 : half + gap, Z = S.zoom;
    const fitH = Math.max(im.L && !fl ? im.lh * sL0 : 60, im.R ? im.rh * sR0 : 0), H = Z > 1 ? Math.min(viewMaxH(), fitH * Z) : fitH;
    //   片側の見える範囲: ページの画素で (x0, y0) から、倍率 s。拡大していないときはページ全体
    const view = (k, w, h, s0, x) => {
      const s = s0 * Z, vw = half / s, vh = H / s; let x0 = 0, y0 = 0;
      if (Z > 1) {
        const c = S.vc[k] || [w / 2, vh / 2];
        x0 = w <= vw ? (w - vw) / 2 : Math.min(Math.max(0, c[0] - vw / 2), w - vw);
        y0 = h <= vh ? (h - vh) / 2 : Math.min(Math.max(0, c[1] - vh / 2), h - vh);
        S.vc[k] = [x0 + vw / 2, y0 + vh / 2];   // 端で止まった所を中心として覚える(ドラッグで戻すときに遅れないように)
      }
      return { k, s, x0, y0, ox: x, w: half };
    };
    const VL = im.L && !fl ? view('L', im.lw, im.lh, sL0, 0) : null, VR = im.R ? view('R', im.rw, im.rh, sR0, ox) : null;
    const c = $('vcanvas'), ctx = c.getContext('2d');
    c.classList.toggle('zoomed', Z > 1);
    c.style.width = cw + 'px'; c.style.height = Math.round(H) + 'px'; c.width = Math.round(cw * dpr); c.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#eef1f6'; ctx.fillRect(0, 0, cw, H);
    const clip = (V, fn) => { ctx.save(); ctx.beginPath(); ctx.rect(V.ox, 0, V.w, H); ctx.clip(); fn(); ctx.restore(); };
    const rectOf = (V, b) => [V.ox + (b[0] - V.x0) * V.s - 3, (b[1] - V.y0) * V.s - 3, (b[2] - b[0]) * V.s + 6, (b[3] - b[1]) * V.s + 6];
    const label = (t, x) => { ctx.fillStyle = '#5b6475'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(t, x, 40); ctx.textAlign = 'start'; };
    if (VL) clip(VL, () => ctx.drawImage(im.L, VL.ox - VL.x0 * VL.s, -VL.y0 * VL.s, im.lw * VL.s, im.lh * VL.s));
    else if (!one) label('原稿なし（成果物だけを確認）', half / 2);
    if (VR) clip(VR, () => {
      if (fl && S.phase === 0 && im.A) { ctx.fillStyle = '#fff'; ctx.fillRect(VR.ox, 0, VR.w, H); drawAligned(ctx, im.A, fl, VR.s, VR.x0, VR.y0, VR.ox, 0); }
      else ctx.drawImage(dimg ? dimg.canvas : im.R, VR.ox - VR.x0 * VR.s, -VR.y0 * VR.s, im.rw * VR.s, im.rh * VR.s);
    });
    else label('対応する成果物のページなし', ox + half / 2);
    const css = getComputedStyle(document.documentElement), boxes = [];
    if (im.region && VR) clip(VR, () => { ctx.setLineDash([6, 4]); ctx.strokeStyle = css.getPropertyValue('--accent'); ctx.lineWidth = 1.5; const r = rectOf(VR, im.region); ctx.strokeRect(r[0] + 3, r[1] + 3, r[2] - 6, r[3] - 6); ctx.setLineDash([]); });
    //   枠を描き(draw)、押せる範囲(見えている部分だけ)を覚える
    const put = (V, id, b, draw) => { const r = rectOf(V, b); draw(r); const x0 = Math.max(r[0], V.ox), x1 = Math.min(r[0] + r[2], V.ox + V.w), y0 = Math.max(r[1], 0), y1 = Math.min(r[1] + r[3], H); if (x1 > x0 && y1 > y0) boxes.push([id, x0, y0, x1, y1]); };
    const FS = S.res.findings.filter(f => f.page === S.page + 1 && visible(f) && f.cat !== 'F2'), sf = FS.find(f => f.id === S.sel);
    //   選んだ項目がこのページにあれば、ほかの項目の枠は薄くし、選んだ項目の枠をオレンジで太く、上に重ねる
    //   (同じ違いのほかの所・推定のほかの所の枠は点線)
    const plain = r => ctx.strokeRect(...r);
    //   パタパタ表示の旧版・原稿の場面では、成果物の側の枠の代わりに、その側の枠(成果物の画素に写したもの)を出す
    const rside = f => (fl && S.phase === 0 ? aBoxes(f, fl) : [...marks(f, 'R'), ...(f.moreNboxes || [])]);
    for (const f of FS) {
      if (f === sf) continue;
      ctx.globalAlpha = sf || dimg ? 0.4 : 1; ctx.strokeStyle = css.getPropertyValue('--c-' + colorOf(f)); ctx.lineWidth = 1.5;   // 差分の赤い表示では、赤い所が見えるように薄く
      if (VL) clip(VL, () => { for (const b of [...marks(f, 'L'), ...(f.moreBoxes || [])]) put(VL, f.id, b, plain); });
      if (VR) clip(VR, () => { for (const n of rside(f)) put(VR, f.id, n, plain); });
    }
    ctx.globalAlpha = 1;
    const place = S.place;
    if (sf || place) {
      const SEL = css.getPropertyValue('--sel').trim();
      const hi = dash => r => {
        ctx.save(); ctx.strokeStyle = ctx.fillStyle = SEL;
        ctx.globalAlpha = 0.3; ctx.lineWidth = 9; ctx.strokeRect(...r);   // まわりのにじみ(小さい枠でも目に入るように)
        if (!fl && !dimg) { ctx.globalAlpha = 0.16; ctx.fillRect(...r); }   // パタパタ表示・差分の赤い表示では塗らない(中の変わり方が見えるように)
        ctx.globalAlpha = 1; ctx.lineWidth = 2.5; if (dash) ctx.setLineDash([5, 3]); ctx.strokeRect(...r);
        ctx.restore();
      };
      if (place) {
        const view = place.side === 'L' ? VL : VR;
        if (view) clip(view, () => hi(false)(rectOf(view, place.box)));
      } else {
        if (VL) clip(VL, () => { for (const b of marks(sf, 'L')) put(VL, sf.id, b, hi(false)); for (const b of sf.moreBoxes || []) put(VL, sf.id, b, hi(true)); });
        if (VR && fl && S.phase === 0) clip(VR, () => { for (const n of aBoxes(sf, fl)) put(VR, sf.id, n, hi(false)); });
        else if (VR) clip(VR, () => { for (const n of marks(sf, 'R')) put(VR, sf.id, n, hi(!!sf.approx)); for (const n of sf.moreNboxes || []) put(VR, sf.id, n, hi(true)); });
      }
    }
    if (fl && VR) flipBadge(ctx, VR.ox + 8, 8, S.phase === 0, fl.label);
    geo = { boxes, VL, VR, H };
    if (Z > 1) $('vscroll').scrollTop = 0;
    else if (scrollToSel && place) {
      const scale = place.side === 'L' ? sL0 : sR0;
      $('vscroll').scrollTo({ top: Math.max(0, mid([place.box])[1] * scale - $('vscroll').clientHeight / 2), behavior: 'smooth' });
    } else if (scrollToSel && S.sel !== null && sf) $('vscroll').scrollTo({ top: Math.max(0, sf.box[1] * sL0 - 150), behavior: 'smooth' });
    $('zLbl').textContent = Z > 1 ? Math.round(Z * 100) + '%' : '全体'; $('zOut').disabled = Z <= 1; $('zIn').disabled = Z >= ZL[ZL.length - 1];
  }
  //   拡大・縮小。at: Ctrl＋ホイールのときのポインタの位置(その下の所を動かさない)
  function setZoom(z, at) {
    if (!S.res || !S.imgs.length || !geo) return;
    z = Math.min(ZL[ZL.length - 1], Math.max(1, z));
    if (z === S.zoom) return;
    if (S.zoom === 1) {   // 拡大を始めるとき: 選んだ項目がこのページにあればそこ、なければ今見えている所を中心にする
      const f = S.sel != null ? S.res.findings[S.sel] : null;
      if (f && f.page === S.page + 1 && !at) centerOn(f);
      else { const st = $('vscroll').scrollTop, vh = Math.min($('vscroll').clientHeight || geo.H, geo.H); for (const V of [geo.VL, geo.VR]) if (V) S.vc[V.k] = [V.x0 + V.w / V.s / 2, (st + vh / 2) / V.s]; }
    }
    if (at) for (const V of [geo.VL, geo.VR]) {
      if (!V || !S.vc[V.k]) continue;
      const px = V.x0 + (at.x - at.ox) / V.s, py = V.y0 + at.y / V.s, c = S.vc[V.k];
      S.vc[V.k] = [px + (c[0] - px) * S.zoom / z, py + (c[1] - py) * S.zoom / z];
    }
    S.zoom = z; drawPage();
  }
  const zstep = d => { const i = ZL.indexOf(S.zoom); return ZL[Math.min(ZL.length - 1, Math.max(0, (i < 0 ? 0 : i) + d))]; };
  $('zIn').onclick = () => setZoom(zstep(1));
  $('zOut').onclick = () => setZoom(zstep(-1));
  const cv = $('vcanvas'); let pan = null;
  //   ポインタの下の枠(重なっていれば小さいほう)
  const hitAt = ev => {
    if (!geo) return null;
    const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    return geo.boxes.filter(b => x >= b[1] && x <= b[3] && y >= b[2] && y <= b[4]).sort((p, q) => (p[3] - p[1]) * (p[4] - p[2]) - (q[3] - q[1]) * (q[4] - q[2]))[0] || null;
  };
  cv.addEventListener('click', ev => {
    if (!geo) return;
    if (S.dragged) { S.dragged = false; return; }   // 動かしたあとは、枠を押したことにしない
    const hit = hitAt(ev);
    if (hit) select(hit[0], true, true);
  });
  //   枠の上では、押せることが分かるように指の形にし、項目の結論を出す
  cv.addEventListener('mousemove', ev => {
    if (pan) return;
    const hit = hitAt(ev), id = hit ? hit[0] : null;
    if (id === S.hov) return;
    S.hov = id; cv.classList.toggle('onbox', id != null);
    cv.title = id != null ? `${verdictOf(S.res.findings[id])[0]}（押すと一覧のこの項目を選びます）` : '';
  });
  cv.addEventListener('mouseleave', () => { S.hov = null; cv.classList.remove('onbox'); cv.title = ''; });
  //   拡大中のドラッグ: 原稿と成果物を一緒に動かす
  cv.addEventListener('pointerdown', ev => {
    if (S.zoom <= 1 || !geo || ev.button !== 0) return;
    pan = { x: ev.clientX, y: ev.clientY, vc: { L: S.vc.L && [...S.vc.L], R: S.vc.R && [...S.vc.R] }, moved: false };
    cv.setPointerCapture(ev.pointerId);
  });
  cv.addEventListener('pointermove', ev => {
    if (!pan) return;
    const dx = ev.clientX - pan.x, dy = ev.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 4) return;
    pan.moved = true; cv.classList.add('panning');
    for (const V of [geo.VL, geo.VR]) if (V && pan.vc[V.k]) S.vc[V.k] = [pan.vc[V.k][0] - dx / V.s, pan.vc[V.k][1] - dy / V.s];
    if (!S.raf) S.raf = requestAnimationFrame(() => { S.raf = 0; drawPage(); });
  });
  const endPan = () => { if (!pan) return; S.dragged = pan.moved; cv.classList.remove('panning'); pan = null; };
  cv.addEventListener('pointerup', endPan); cv.addEventListener('pointercancel', endPan);
  //   ホイール: Ctrl を押しながらで拡大・縮小、拡大中は動かす(拡大していないときは、ふつうにスクロール)
  cv.addEventListener('wheel', ev => {
    if (!geo || !S.imgs.length) return;
    const k = ev.deltaMode === 1 ? 16 : 1;
    if (ev.ctrlKey) {
      ev.preventDefault();
      const now = performance.now(); if (now - (S.zt || 0) < 180) return; S.zt = now;   // タッチパッドで一度に何段も変わらないように
      const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
      const V = [geo.VL, geo.VR].find(V => V && x >= V.ox && x <= V.ox + V.w) || geo.VR || geo.VL;
      setZoom(zstep(ev.deltaY < 0 ? 1 : -1), { x, y, ox: V.ox });
      return;
    }
    if (S.zoom <= 1) return;
    ev.preventDefault();
    const dx = (ev.shiftKey ? ev.deltaY : ev.deltaX) * k, dy = (ev.shiftKey ? 0 : ev.deltaY) * k;
    for (const V of [geo.VL, geo.VR]) if (V && S.vc[V.k]) S.vc[V.k] = [S.vc[V.k][0] + dx / V.s, S.vc[V.k][1] + dy / V.s];
    drawPage();
  }, { passive: false });
  window.addEventListener('resize', () => drawPage());
  $('hideDone').onchange = () => { renderList(); drawPage(); };
  $('showMinor').onchange = () => { renderList(); drawPage(); };

  // ---- 出力 ----
  const okToExport = what => {
    if (S.warned) return true;
    const n = S.res.findings.filter(f => enabled(f) && !groupOf(f).minor && !(S.verdict[f.id] || {}).v).length;
    if (!n) return true;
    const ok = confirm(`まだ OK・要修正・保留を付けていない項目が ${n}件あります。\nこのまま${what}しますか？`);
    if (ok) S.warned = true;
    return ok;
  };
  $('csv').onclick = () => {
    closeMenu();
    if (!okToExport('CSVで保存')) return;
    const V = { ok: 'OK', fix: '要修正', hold: '保留' }, q = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
    const rows = [['No.', 'ページ', '原稿のファイル', '原稿のページ', '成果物のファイル', '成果物のページ', '区分', '結論', 'すること', '違い（原稿→成果物）', '指示', '自動確認', '確認', 'メモ', '補足', '位置（原稿・200dpi）']];
    S.res.findings.filter(f => f.cat !== 'F2' && enabled(f)).sort(cmp).forEach((f, i) => {
      const v = S.verdict[f.id] || {}, pg = S.res.pages[f.page - 1], nq = pg.q, o = (srcOf(f.page) != null && PC.pageOf(S.res.markParts, srcOf(f.page))) || {}, n = (nq >= 0 && PC.pageOf(S.res.newParts, nq)) || {}, [title, todo] = verdictOf(f);
      rows.push([i + 1, f.page, o.name, [(pg.label && pg.label.replace(o.name, '').trim()) || o.page, f.refs ? f.refs.join('・') : f.ref].filter(Boolean).join(' '), n.name, n.page, groupOf(f).need ? '直す必要がありそう' : groupOf(f).auto ? '自動で確認済み' : groupOf(f).minor ? '参考' : '確認だけ', title, todo, diffText(f) + (f.more ? `（同じ違い 全${f.more}か所）` : '') + (f.goneN ? `（ほか${f.goneN - 1}つ続けて成果物にない）` : ''), f.note, checkOf(f), V[v.v] || '', v.memo || '', [f.how, f.oldSame || f.vsOld === 'same' ? '旧版と同じ' : f.vsOld === 'changed' && !f.fromOld ? '旧版から変わった' : ''].filter(Boolean).join('／'), f.box.join(' ')]);
    });
    const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '校正結果.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  //   印刷用のページ全体: 項目のある結果のページごとに、原稿と成果物を1面ずつ別の紙に載せ、項目の枠(項目の色)と一覧の番号を付ける(画面には出さない)。
  //   紙で読めるように: 原寸の7割以上の大きさで載せ(A4 なら約9割)、用紙に収まらない分(見開き・縦に長いページ)は少し重ねて分ける。
  //   表示用の画像は薄めてある(元の55%＋白45%)ので、元の濃さに戻して描く
  //   1枚に載せる大きさ(mm。A4 の縦・横で、余白10mm と見出しの分を引いたもの)・最小の倍率・重ね(mm)
  const PRINT = { paper: { port: { w: 180, h: 240 }, land: { w: 267, h: 160 } }, min: 0.7, lap: 8, dpi: PC.DPI };
  //   載せる倍率と分け方: 幅は、原寸の7割以上で収まる列の数に分ける。高さまで1枚に収めても7割以上なら1枚に(A4 など)、
  //   そうでなければ幅に合わせた倍率(原寸まで)で、用紙に収まる行に分ける(縦に長いページ)
  const tilePlan = (physW, physH, P) => {
    const cols = Math.max(1, Math.ceil(physW * PRINT.min / P.w - 1e-9)), tileW = physW / cols;
    const scaleW = Math.min(1, P.w / (tileW + (cols > 1 ? PRINT.lap : 0))), scaleOne = Math.min(scaleW, P.h / physH);
    const scale = scaleOne >= PRINT.min ? scaleOne : scaleW, tileH = P.h / scale;
    const rows = scaleOne >= PRINT.min ? 1 : Math.max(1, Math.ceil((physH - PRINT.lap) / (tileH - PRINT.lap) - 1e-9));
    return { cols, rows, scale, tileW, tileH, n: cols * rows };
  };
  async function buildPrintPages() {
    const box = $('printPages'); box.innerHTML = '';
    const F = S.res.findings.filter(visible).sort(cmp), num = new Map(F.map((f, k) => [f.id, k + 1]));
    const css = getComputedStyle(document.documentElement), color = f => css.getPropertyValue('--c-' + colorOf(f)).trim();
    const mm = px => px / PRINT.dpi * 25.4, blocks = [];
    for (let i = 0; i < S.imgs.length; i++) {
      const FS = F.filter(f => f.page === i + 1 && f.cat !== 'F2');
      if (!FS.length) continue;
      await ensure(i);
      const im = S.imgs[i], sides = [];
      if (im.L) sides.push({ k: 'L', img: im.L, w: im.lw, h: im.lh, cap: `原稿 ${srcName(i + 1)}` });
      if (im.R) sides.push({ k: 'R', img: im.R, w: im.rw, h: im.rh, cap: `成果物 ${newPlace(i + 1) || ''}` });
      for (const x of sides) {
        //   画像の画素で描く(枠は元の画素の座標なので、s 倍して重ねる)
        const W = x.img.naturalWidth, H = x.img.naturalHeight, s = W / x.w;
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.drawImage(x.img, 0, 0, W, H);
        const id = ctx.getImageData(0, 0, W, H), d = id.data;
        for (let j = 0; j < d.length; j += 4) for (let q = 0; q < 3; q++) d[j + q] = Math.max(0, Math.min(255, Math.round((d[j + q] - 114.75) / 0.55)));
        ctx.putImageData(id, 0, 0);
        if (x.k === 'R' && im.region) { ctx.setLineDash([10, 6]); ctx.strokeStyle = css.getPropertyValue('--accent').trim(); ctx.lineWidth = 2; ctx.strokeRect(im.region[0] * s, im.region[1] * s, (im.region[2] - im.region[0]) * s, (im.region[3] - im.region[1]) * s); ctx.setLineDash([]); }
        //   紙の向き: 縦・横のうち、枚数の少ないほう(同じなら大きく載るほう、それも同じなら縦)
        const physW = mm(x.w), physH = mm(x.h), pp = tilePlan(physW, physH, PRINT.paper.port), pl = tilePlan(physW, physH, PRINT.paper.land);
        const land = pl.n < pp.n || (pl.n === pp.n && pl.scale > pp.scale + 1e-6), { cols, rows, scale, tileW, tileH } = land ? pl : pp;
        //   線の太さ・番号の字の大きさは、紙の上の大きさで決める(線 0.4mm・番号の字 2.3mm。ページの大きさや倍率で変わらない)
        const pxmm = W / physW, lw = Math.max(1, Math.round(0.4 * pxmm / scale)), fs = Math.max(10, Math.round(2.3 * pxmm / scale));
        ctx.font = `bold ${fs}px sans-serif`; ctx.textBaseline = 'middle';
        const placed = [], hits = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
        for (const f of FS) {
          const bs = x.k === 'L' ? [...marks(f, 'L'), ...(f.moreBoxes || [])] : [...marks(f, 'R'), ...(f.moreNboxes || [])];
          if (!bs.length) continue;
          const col = color(f); ctx.strokeStyle = col; ctx.lineWidth = lw;
          const rs = bs.map(b => [b[0] * s - lw - 1, b[1] * s - lw - 1, (b[2] - b[0]) * s + 2 * lw + 2, (b[3] - b[1]) * s + 2 * lw + 2]);
          for (const r of rs) ctx.strokeRect(...r);
          const t = String(num.get(f.id)), tw = ctx.measureText(t).width + fs * 0.6, th = fs * 1.3;
          let lx = Math.min(Math.max(0, rs[0][0]), W - tw); const ly = Math.max(0, rs[0][1] - th);
          for (let k = 0; k < 8 && placed.some(p => hits(p, [lx, ly, tw, th])); k++) lx = Math.min(W - tw, Math.max(...placed.filter(p => hits(p, [lx, ly, tw, th])).map(p => p[0] + p[2])) + 2);   // ほかの番号と重なるときは右へずらす
          placed.push([lx, ly, tw, th]);
          ctx.fillStyle = col; ctx.fillRect(lx, ly, tw, th); ctx.fillStyle = '#fff'; ctx.fillText(t, lx + fs * 0.3, ly + th / 2 + 1);
        }
        const parts = [];
        for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
          const x0 = Math.max(0, (q * tileW - (q ? PRINT.lap : 0)) * pxmm), x1 = Math.min(W, ((q + 1) * tileW + (q < cols - 1 ? PRINT.lap : 0)) * pxmm);
          const y0 = Math.max(0, r * (tileH - PRINT.lap) * pxmm), y1 = Math.min(H, y0 + tileH * pxmm);
          const t = document.createElement('canvas'); t.width = Math.round(x1 - x0); t.height = Math.round(y1 - y0);
          t.getContext('2d').drawImage(c, x0, y0, x1 - x0, y1 - y0, 0, 0, t.width, t.height);
          parts.push({ url: t.toDataURL('image/jpeg', 0.9), wmm: (x1 - x0) / pxmm * scale });
        }
        const n = parts.length, pos = k => n === 1 ? '' : `（${k + 1}/${n}${cols > 1 ? (k % cols === 0 ? '・左' : k % cols === cols - 1 ? '・右' : '') : ''}）`;
        blocks.push(parts.map((u, k) => `<div class="ppage${land ? ' land' : ''}"><h3>p.${i + 1} ${esc(x.cap)}${pos(k)}<small>${Math.round(scale * 100)}%</small></h3><img src="${u.url}" style="width:${u.wmm.toFixed(1)}mm" alt=""></div>`).join(''));
        await PC.tick();
      }
    }
    box.innerHTML = blocks.join('');
    //   最初のページの上に、枠の色と番号の見方
    if (box.firstElementChild) box.firstElementChild.insertAdjacentHTML('afterbegin', '<p class="pplegend">ページ全体（枠の色：赤＝直す必要がありそう／青緑＝確認だけ／灰＝参考。枠の番号は一覧の番号。％は原寸に対する大きさ）</p>');
  }
  //   印刷では、選んだ項目の色(オレンジ)を使わない(報告書には、項目の色だけを出す)。withPages: ページ全体も出す
  const doPrint = async withPages => {
    closeMenu(); if (!okToExport('印刷')) return; if (S.only) setOnly(null);
    for (let i = 0; i < S.imgs.length; i++) await ensure(i);
    document.body.style.cursor = 'wait';
    try { if (withPages) await buildPrintPages(); else $('printPages').innerHTML = ''; } finally { document.body.style.cursor = ''; }
    const keep = S.sel; S.sel = null; document.querySelectorAll('.item').forEach(drawCrops); S.sel = keep;
    const nb = $('notesBox'), wasOpen = nb.open; nb.open = true;
    window.print();
    nb.open = wasOpen;
    const el = keep != null && document.querySelector(`.item[data-id="${keep}"]`); if (el) drawCrops(el);
  };
  $('print').onclick = () => doPrint(true);
  $('printList').onclick = () => doPrint(false);

  // ---- 結果の保存と、保存した結果を開く ----
  //   ファイル(.kousei): 1行目「KOUSEI-TOOL-RESULT 1」(1は版)、2行目に JSON のバイト数、続けて JSON(UTF-8)、そのあとに表示用の画像をそのままつなげる
  //   JSON: { format, version, saved, key, res(表示用の画像は images の番号), verdict(判定・メモ), images: [{ type, size }] }
  //   開くと、照合し直さずに、保存したときの結果・判定・メモに戻る。中身は信用せず、形と数を確かめてから使う
  const RES_MAGIC = 'KOUSEI-TOOL-RESULT', RES_VER = 1, RES_EXT = '.kousei';
  function isResultFile(f) { return /\.kousei$/i.test(f.name || ''); }
  const two = n => String(n).padStart(2, '0'), stamp = d => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
  const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  const pop = $('savePop'), sbtn = $('saveBtn');
  function closeMenu() { pop.hidden = true; sbtn.setAttribute('aria-expanded', 'false'); }
  sbtn.onclick = ev => { ev.stopPropagation(); const open = pop.hidden; pop.hidden = !open; sbtn.setAttribute('aria-expanded', String(open)); };
  document.addEventListener('click', ev => { if (!pop.hidden && !ev.target.closest('#saveMenu')) closeMenu(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !pop.hidden) { closeMenu(); sbtn.focus(); } });
  $('saveRes').onclick = async () => {
    closeMenu();
    const res = S.res; if (!res) return;
    const urls = [], at = new Map();
    const ref = x => { if (!x || !x.url) return null; if (!at.has(x.url)) { at.set(x.url, urls.length); urls.push(x.url); } return { img: at.get(x.url), w: x.w, h: x.h }; };
    const pages = res.pages.map(pg => ({ ...pg, left: ref(pg.left), right: ref(pg.right), base: ref(pg.base) })), oldPages = Array.from(res.oldPages || [], ref);
    const label = sbtn.innerHTML; sbtn.disabled = true; sbtn.textContent = '保存しています…';
    try {
      const blobs = []; for (const u of urls) blobs.push(await (await fetch(u)).blob());
      const head = { format: RES_MAGIC, version: RES_VER, saved: new Date().toISOString(), key: S.key, res: { ...res, pages, oldPages }, verdict: S.verdict, images: blobs.map(b => ({ type: b.type || 'image/jpeg', size: b.size })) };
      const json = new TextEncoder().encode(JSON.stringify(head)), base = (((res.newParts || [])[0] || {}).name || '成果物').replace(/\.[^.]+$/, '');
      const name = `校正結果_${base.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)}_${stamp(new Date())}${RES_EXT}`;
      download(new Blob([`${RES_MAGIC} ${RES_VER}\n${json.length}\n`, json, ...blobs], { type: 'application/octet-stream' }), name);
    } catch (e) { console.error(e); $('err').textContent = '結果を保存できませんでした：' + (e && e.message ? e.message : e); }
    finally { sbtn.disabled = false; sbtn.innerHTML = label; }
  };
  //   保存した結果の中身の形をそろえる(壊れた・作り変えたファイルでも、画面が止まったり、中の文字が動いたりしないように)
  const num = v => (typeof v === 'number' && isFinite(v) ? v : 0), str = v => (v == null ? '' : String(v)), int = v => (Number.isInteger(v) ? v : null);
  const box4 = b => (Array.isArray(b) && b.length >= 4 && b.slice(0, 4).every(v => typeof v === 'number' && isFinite(v)) ? b.slice(0, 4) : null);
  const pair = a => (Array.isArray(a) ? [str(a[0]), str(a[1])] : ['', '']);
  function cleanRes(r, urls) {
    const img = x => (x && int(x.img) != null && urls[x.img] ? { url: urls[x.img], w: num(x.w), h: num(x.h) } : null);
    //   位置合わせ(パタパタ表示): 5つの数 [a, b, tx, ty, ay]。形が違えば使わない
    const m5 = M => (Array.isArray(M) && M.length === 5 && M.every(v => typeof v === 'number' && isFinite(v)) ? M.slice() : null);
    const flipOf = fl => (fl && typeof fl === 'object' ? (int(fl.old) != null ? { old: int(fl.old), M: m5(fl.M) } : fl.src ? { src: true } : null) : null);
    const pages = r.pages.map(pg => { pg = pg && typeof pg === 'object' ? pg : {}; return { kind: str(pg.kind), q: int(pg.q) ?? -1, src: int(pg.src), label: pg.label == null ? null : str(pg.label), crop: box4(pg.crop), region: box4(pg.region), left: img(pg.left), right: img(pg.right), base: img(pg.base), flip: flipOf(pg.flip) }; });
    const P = Math.max(1, pages.length);
    const cleanPlaces = items => Array.isArray(items) ? items.flatMap(h => {
      const page = int(h?.page), box = box4(h?.box), side = h?.side === 'L' ? 'L' : 'R', pg = pages[page - 1];
      return box && (side === 'L' ? pg?.left : pg?.right) ? [{ page, box, side, show: str(h.show), ctx: pair(h.ctx) }] : [];
    }) : [];
    const cleanGroups = groups => Array.isArray(groups) ? groups.filter(g => g && int(g.count) > 0 && Number.isInteger(g.offset) && g.offset >= 0)
      .map(g => ({ count: g.count, offset: g.offset, label: str(g.label), items: cleanPlaces(g.items) })) : [];
    //   (同じ所をまとめた項目の中の項目(parts)も、同じようにそろえる。中の項目の中には入れない)
    const clean = (f0, i, deep) => {
      const f = f0 && typeof f0 === 'object' ? f0 : {}, g = { ...f, id: i, page: Math.min(P, Math.max(1, Math.round(num(f.page)) || 1)), cat: str(f.cat), label: str(f.label), box: box4(f.box) || [0, 0, 0, 0], nbox: box4(f.nbox), show: str(f.show), how: str(f.how), note: str(f.note), check: str(f.check) };
      for (const k of ['pboxes', 'pnboxes', 'moreBoxes', 'moreNboxes']) if (k in f) g[k] = Array.isArray(f[k]) ? f[k].map(box4).filter(Boolean) : [];
      for (const k of ['frm', 'to', 'byInstr', 'ref', 'dropText']) if (k in f) g[k] = str(f[k]);
      for (const k of ['more', 'goneN', 'spotN']) if (k in f) g[k] = num(f[k]);
      if ('why' in f) g.why = str(f.why);
      if ('shape' in f) g.shape = !!f.shape;
      if ('guess' in f) g.guess = !!f.guess;
      if ('noteBox' in f) g.noteBox = box4(f.noteBox);
      if ('segs' in f) g.segs = Array.isArray(f.segs) ? f.segs.filter(x => Array.isArray(x) && ['=', '-', '+'].includes(x[0])).map(x => [x[0], str(x[1])]) : [];
      if ('refs' in f) g.refs = Array.isArray(f.refs) ? f.refs.map(str) : [];
      if ('ins' in f) g.ins = Array.isArray(f.ins) ? pair(f.ins) : null;
      if (f.j || g.cat === 'J') { const j = f.j && typeof f.j === 'object' ? f.j : {}; g.j = { ...j, kind: str(j.kind), msg: str(j.msg), want: str(j.want), ctx: pair(j.ctx), groups: cleanGroups(j.groups) }; }
      if ('rulePlace' in f) g.rulePlace = int(f.rulePlace);
      if (f.places && typeof f.places === 'object') g.places = Object.fromEntries(Object.entries(f.places).map(([k, items]) => [k, cleanPlaces(items)]));
      else delete g.places;
      if (f.lint) g.lint = { c: str(f.lint.c), want: str(f.lint.want), ctx: pair(f.lint.ctx) };
      if (f.s3) g.s3 = { still: !!f.s3.still, far: !!f.s3.far, look: !!f.s3.look, nt: num(f.s3.nt), nr: num(f.s3.nr) };
      if (f.old) g.old = { p: int(f.old.p) ?? -1, box: box4(f.old.box), M: m5(f.old.M) };
      //   色が変わった所の色(旧版・成果物。0〜255 の3つの数)
      const rgb = c => (Array.isArray(c) ? [0, 1, 2].map(t => Math.max(0, Math.min(255, Math.round(num(c[t]) || 0)))) : [0, 0, 0]);
      if ('fill' in f) g.fill = f.fill && typeof f.fill === 'object' ? { o: rgb(f.fill.o), n: rgb(f.fill.n) } : null;
      if ('fills' in f || g.fill) g.fills = Array.isArray(f.fills) ? f.fills.slice(0, 3).map(x => ({ o: rgb(x && x.o), n: rgb(x && x.n) })) : g.fill ? [g.fill] : [];
      for (const k of ['merge', 'rec']) if (f[k]) g[k] = typeof f[k] === 'object' ? { ...f[k], kind: str(f[k].kind), fields: Array.isArray(f[k].fields) ? f[k].fields.map(str) : [] } : null;
      delete g.parts; delete g.kinds;
      if (deep && Array.isArray(f.parts)) g.parts = f.parts.map((p, k) => clean(p, k, false));
      if (deep && Array.isArray(f.kinds)) g.kinds = f.kinds.map(str).filter(k => ['add', 'look', 'move', 'shape', 'J'].includes(k));
      if ('level' in f) g.level = f.level === 'need' ? 'need' : 'look';
      for (const k of ['fromOld', 'para']) if (k in f) g[k] = k === 'para' ? num(f[k]) : str(f[k]);
      return g;
    };
    const findings = r.findings.map((f0, i) => clean(f0, i, true));
    const parts = a => (Array.isArray(a) ? a.map(x => ({ name: str(x && x.name), start: num(x && x.start), pages: num(x && x.pages) })) : null);
    return {
      findings, pages, oldPages: Array.isArray(r.oldPages) ? r.oldPages.map(img) : [],
      rules: Array.isArray(r.rules) ? r.rules.map(x => ({ frm: str(x && x.frm), to: str(x && x.to), how: str(x && x.how) })) : [],
      rulePlaces: Array.isArray(r.rulePlaces) ? r.rulePlaces.map(cleanPlaces) : [],
      warn: Array.isArray(r.warn) ? r.warn.map(str) : [],
      warnPlaces: Object.fromEntries(Object.entries(r.warnPlaces || {}).map(([i, items]) => [i, cleanPlaces(items)])), seconds: num(r.seconds), mode: MODES[r.mode] ? r.mode : 'marks',
      markParts: parts(r.markParts) || [], newParts: parts(r.newParts) || [], oldParts: parts(r.oldParts),
    };
  }
  async function openResult(file) {
    if (S.running) return;
    const urls = [], fail = m => { throw new Error(m); };
    $('err').textContent = ''; $('pmsg').textContent = '保存した結果を開いています…';
    try {
      const u8 = new Uint8Array(await file.arrayBuffer()), dec = new TextDecoder();
      const n1 = u8.indexOf(10), n2 = n1 < 0 ? -1 : u8.indexOf(10, n1 + 1), l1 = n1 > 0 && n1 < 64 ? dec.decode(u8.subarray(0, n1)) : '';
      if (!l1.startsWith(RES_MAGIC + ' ')) fail('このツールの「結果を保存」で保存したファイルではありません');
      const ver = parseInt(l1.slice(RES_MAGIC.length + 1), 10);
      if (!(ver >= 1)) fail('ファイルが壊れています');
      if (ver > RES_VER) fail('新しい版のツールで保存した結果です。新しい版のツール（Web版など）で開いてください');
      const len = n2 > n1 && n2 - n1 < 16 ? parseInt(dec.decode(u8.subarray(n1 + 1, n2)), 10) : NaN, j0 = n2 + 1;
      if (!(len > 0) || j0 + len > u8.length) fail('ファイルが壊れています（途中までしかありません）');
      let head = null; try { head = JSON.parse(dec.decode(u8.subarray(j0, j0 + len))); } catch (e) { /* 下で知らせる */ }
      const r = head && head.res;
      if (!head || head.format !== RES_MAGIC || !r || !Array.isArray(r.findings) || !Array.isArray(r.pages) || !Array.isArray(head.images)) fail('ファイルが壊れています');
      let off = j0 + len;
      for (const im of head.images) {
        const size = im && Number.isInteger(im.size) ? im.size : -1, type = im && /^image\/(jpeg|png)$/.test(im.type) ? im.type : '';
        if (size < 0 || !type || off + size > u8.length) fail('ファイルが壊れています（画像を読めません）');
        urls.push(URL.createObjectURL(new Blob([u8.subarray(off, off + size)], { type }))); off += size;
      }
      const res = cleanRes(r, urls);
      for (const k of Object.keys(KIND)) S.lists[k] = [];   // 開いた結果だけにする(入れていたファイルは外す)
      S.addMsg = ''; S.sel = null;
      S.key = typeof head.key === 'string' && head.key ? head.key : 'pc:result:' + str(head.saved);
      S.verdict = {};
      if (head.verdict && typeof head.verdict === 'object') for (const [k, x] of Object.entries(head.verdict)) {
        const i = +k; if (!Number.isInteger(i) || i < 0 || i >= res.findings.length || !x || typeof x !== 'object') continue;
        const v = ['ok', 'fix', 'hold'].includes(x.v) ? x.v : '', memo = str(x.memo).slice(0, 2000);
        if (v || memo) S.verdict[i] = { v, memo };
      }
      save();   // 保存したときの判定とメモで開く(このブラウザにも残す)
      const when = new Date(str(head.saved));
      S.opened = `${isNaN(when) ? '' : `${when.toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}に保存・`}${file.name}`;
      await show(res);
      S.doneMsg = '保存した結果を開きました'; S.runSig = sigOf(); $('pbar').style.width = '0';
      refresh();
      $('results').scrollIntoView({ behavior: 'smooth' });
    } catch (e) {
      for (const u of urls) if (!S.res || !urlsOf(S.res).includes(u)) URL.revokeObjectURL(u);
      console.error(e); $('err').textContent = '結果を開けませんでした：' + (e && e.message ? e.message : e); refresh();
    }
  }
  $('fRes').addEventListener('change', () => { const f = $('fRes').files[0]; $('fRes').value = ''; if (f) openResult(f); });
  //   ページのどこにファイルを落としても、ブラウザがそのファイルを開いて画面が切り替わらないようにする(結果のファイルなら開く)
  document.addEventListener('dragover', ev => ev.preventDefault());
  document.addEventListener('drop', ev => {
    if (ev.defaultPrevented) return;   // ファイルの欄で受け取ったもの
    ev.preventDefault();
    const f = [...((ev.dataTransfer && ev.dataTransfer.files) || [])].find(isResultFile);
    if (f) openResult(f);
  });

  // ---- 詳細設定の画面 ----
  function renderOpts() {
    //   項目が2つ以上ある見出しには、見出しの項目をまとめて選ぶ・外すチェックを付ける(一部だけ選んでいるときは「－」の表示)
    const onIn = xs => xs.filter(([k]) => !optOff.has(k)).length;
    $('optList').innerHTML = OPTS.map(([sec, xs], si) => `<div class="sec">${xs.length > 1 ? `<label class="secall" title="「${esc(sec)}」の項目をまとめて選ぶ・外す"><input type="checkbox" data-sec="${si}" ${onIn(xs) === xs.length ? 'checked' : ''}><b>${esc(sec)}</b></label>` : `<b>${esc(sec)}</b>`}<div class="grid">${xs.map(([k, label]) => `<label><input type="checkbox" data-k="${k}" ${optOff.has(k) ? '' : 'checked'}>${esc(label)}</label>`).join('')}</div></div>`).join('');
    $('optList').querySelectorAll('input[data-k]').forEach(el => el.onchange = () => { el.checked ? optOff.delete(el.dataset.k) : optOff.add(el.dataset.k); optChanged(); });
    $('optList').querySelectorAll('input[data-sec]').forEach(el => {
      const xs = OPTS[+el.dataset.sec][1], n = onIn(xs);
      el.indeterminate = n > 0 && n < xs.length;
      el.onchange = () => { xs.forEach(([k]) => (el.checked ? optOff.delete(k) : optOff.add(k))); optChanged(); };
    });
    $('optNote').textContent = optOff.size ? `${optOff.size}項目を外しています` : '';
  }
  function optChanged() {
    try { localStorage.setItem(OPT_KEY, JSON.stringify([...optOff])); } catch (e) { /* 保存できない環境でも、この画面の間は使える */ }
    renderOpts();
    if (S.res) renderAll();
  }
  $('optAll').onclick = () => { optOff.clear(); optChanged(); };
  $('optNone').onclick = () => { OPT_ALL.forEach(o => optOff.add(o[0])); optChanged(); };
  renderOpts();

  // ---- 起動 ----
  PC.ready = async () => {
    PC.libsReady = true;
    // 部品の準備より先に選ばれていたファイルのページ数を数える
    await Promise.all([...S.lists.marks, ...S.lists.nw, ...S.lists.old].map(countPages)); refresh();
  };
  refresh();
  // 自動テスト用の入口(画面操作と同じ処理を呼ぶ。f を省くと画面で選んだファイルを使う)
  const settled = async () => { while (S.loading.size) await Promise.all([...S.loading]); };
  window.__pc = { run: async f => { await settled(); return run(f || files()); }, settled, files, add, estimateSec, get state() { return S; } };
})();
