// 開始前の処理時間。PC.COST は照合中のバーの配分に使う。この表は一式の実測から待ち時間を見積もるためのもの。
'use strict';
(() => {
  const A4 = 595 * 842;
  // 検証環境の秒数を積み上げたあとで、余裕を1.5倍取る。
  const MARGIN = 1.5;
  // 面積は全ページ、描画命令と文字・注釈は先頭・中央・末尾のページを調べる。
  PC.timePdf = async (doc, marks) => {
    const n = doc.numPages, sample = new Set([1, Math.ceil(n / 2), n]);
    let area = 0, large = 0, chars = 0, paths = 0, counted = 0, mk = marks ? 'annot' : null;
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i), vp = page.getViewport({ scale: 1 });
      const a = vp.width * vp.height;
      area += a / A4;
      large += Math.max(0, (a - PC.MEM.px / PC.S ** 2) / A4);
      if (!sample.has(i)) continue;
      try {
        const text = await PC.textChars(doc, i - 1);
        let pathCount = 0;
        if (!marks) {
          const { fnArray } = await page.getOperatorList();
          for (const op of fnArray) if (op === pdfjsLib.OPS.constructPath) pathCount++;
          page.cleanup();
        } else if (mk !== 'scan') {
          const boxes = await PC.imageBoxes(doc, i - 1);
          const ann = await PC.annotations(doc, i - 1);
          if (!(ann.length && text.length)) {
            mk = boxes.some(b => (b[2] - b[0]) * (b[3] - b[1]) >= 0.7 * a) ? 'scan' : 'digital';
          }
        }
        chars += text.length;
        paths += pathCount;
        counted++;
      } catch (err) {
        if (marks) mk = 'scan';
      }
    }
    const scale = counted ? n / counted : 0;
    return { area, large, chars: counted ? chars * scale : undefined, paths: paths * scale, mk };
  };

  PC.timeData = pages => {
    const sheets = new Set(pages.map(p => p.sheet).filter(Boolean));
    return {
      chars: pages.reduce((n, p) => n + p.text.chars.length, 0),
      rows: [...sheets].reduce((n, s) => n + s.rows.length, 0),
    };
  };

  PC.timeFeatures = ({ marks, nw, old }) => {
    const sum = (files, value) => files.reduce((n, e) => n + value(e), 0);
    const pages = files => sum(files, e => e.pages || 0);
    const area = files => sum(files, e => e.time?.area ?? e.pages ?? 1);
    const chars = files => sum(files, e => e.time?.chars ?? 0);
    const data = marks.filter(e => PC.dataKind(e)), pdf = marks.filter(e => !PC.dataKind(e));
    const annot = pdf.filter(e => e.time?.mk === 'annot');
    const digital = pdf.filter(e => e.time?.mk === 'digital');
    const scan = pdf.filter(e => !e.time?.mk || e.time.mk === 'scan');
    const nNew = pages(nw), newChars = chars(nw);

    const digitalArea = digital.length && nNew ? area(digital) / pages(digital) : 0;
    const newArea = nNew ? area(nw) / nNew : 0;
    // 紙の原稿は成果物の頁の枠に位置を合わせてから比べるので、手間は紙の大きさではなく成果物の頁の大きさで決まる
    // （A3 の紙を A4 の成果物と比べると、位置合わせが A4 の紙の約1.3倍で、そのあとは A4 と同じだった）。
    const scanArea = nNew ? pages(scan) * newArea : area(scan);
    const oldText = old.filter(e => e.time?.chars !== 0), oldChars = chars(old);
    return [
      // 校正チェック、ページの対応、大判の超過面積。
      1, nNew, nNew * pages(marks), sum([...nw, ...old, ...pdf], e => e.time?.large ?? 0),
      // 注釈と描画、注釈のないPDFの紙面寸法の近さと字数、紙スキャンの描画面積（成果物の頁の大きさで数える）。
      Number(!!annot.length), area(annot),
      digitalArea && newArea ? Math.min(digitalArea, newArea) / Math.max(digitalArea, newArea) : 0,
      nNew ? chars(digital) / 1000 : 0, scanArea,
      // データ原稿の字と表の行、成果物の図形と字。
      chars(data) / 1000, sum(data, e => e.time?.rows ?? 0) / 100,
      data.length ? Math.log1p(sum(nw, e => e.time?.paths ?? 0)) : 0, data.length ? newChars / 1000 : 0,
      // 旧版の文字照合と、片方だけにある字のOCRの負荷。
      Number(!!oldText.length), area(oldText),
      oldText.length ? Math.abs(oldChars - newChars) / Math.max(1, oldChars, newChars) : 0,
      // 旧版のない紙の原稿を、成果物の行ごとに紙の上で探して確かめる負荷。測ると、行を探す時間は行数に比例するが
      // （1行あたり約25ms）、大半は違いの候補を描いて読む時間で、紙の頁ごとにほぼ一定だった（表の多い頁は字数が多くても
      // 行が短く、字数に比例させると4倍ほど多く見積もった）。照合の前に行数は正しく数えられない（縦組みなど）ので、紙の面積に比例させる。
      // 成果物に字のデータがなければ、行の照合はしない。
      scan.length && !old.length && newChars > 0 ? scanArea : 0,
    ];
  };

  const UPPER = [
    5.5794, 0.755101, 0.14305, 21.065849,
    12.636287, 1.140965, 27.993372, 9.847429, 17.661948,
    0.004902, 0.723179, 6.010623, 0.182509,
    9.351701, 0.3364, 10.608335,
    16.947163,
  ];
  // 2回の実測の平均を、上限と同じ特徴量で50%分位点回帰した係数。
  // 最後の係数（旧版のない紙の原稿の面積）は 12/17 に、ほかの係数を変えずに同じ決まりで求めた（紙の試験9件・静かな2回の実測）。
  const LOWER = [
    2.470991, 0.055059, 0.006363, 0.0,
    0.0, 5.568794, 20.455515, 2.167537, 16.899047,
    0.624529, 0.79896, 4.225322, 0.127999,
    0.0, 1.78039, 6.842661,
    15.770353,
  ];
  PC.estimateTime = lists => {
    const x = PC.timeFeatures(lists);
    const sec = coeff => PC.roundTime(MARGIN * coeff.reduce((n, c, i) => n + c * x[i], 0));
    const upper = sec(UPPER);
    return { lower: Math.min(upper, sec(LOWER)), upper };
  };

  PC.roundTime = sec => {
    const step = sec <= 30 ? 1 : sec <= 120 ? 5 : sec <= 600 ? 15 : 60;
    return step * Math.ceil(sec / step);
  };

  const duration = sec => {
    const min = Math.floor(sec / 60), rest = sec % 60;
    return `${min ? min + '分' : ''}${rest || !min ? rest + '秒' : ''}`;
  };
  PC.timeLabel = estimate => {
    const scalar = typeof estimate === 'number';
    const upper = PC.roundTime(scalar ? estimate : estimate.upper);
    if (upper === 0) return 'まもなく終わります';
    if (scalar) return `約${duration(upper)}`;
    const lower = Math.min(upper, PC.roundTime(estimate.lower));
    if (lower === 0) return `約${duration(upper)}以内`;
    return upper <= 1.25 * lower ? `約${duration(upper)}` : `約${duration(lower)}〜${duration(upper)}`;
  };
  PC.remainingTime = (prior, elapsed, frac) => {
    const floor = Math.max(0, prior.lower - elapsed);
    const ceiling = Math.max(0, prior.upper - elapsed);
    if (frac < 0.1) return { lower: floor, upper: ceiling };
    const projected = MARGIN * elapsed * (1 - frac) / frac;
    return Math.max(floor, ceiling > 0 ? Math.min(projected, ceiling) : projected);
  };
})();
