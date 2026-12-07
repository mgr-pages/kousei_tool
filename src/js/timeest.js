// 開始前の処理時間。PC.COST は照合中のバーの配分に使う。この表は一式の実測から待ち時間を見積もるためのもの。
'use strict';
(() => {
  const A4 = 595 * 842;
  // 検証環境の秒数を積み上げたあとで、余裕を1.5倍取る。
  const MARGIN = 1.5;
  // PDFのページ寸法は全ページを読む。画像・注釈は描画命令などの読み取りが重いので、先頭・中央・末尾だけ調べる。
  PC.timePdf = async (doc, marks) => {
    const n = doc.numPages, sample = new Set([1, Math.ceil(n / 2), n]);
    let area = 0, large = 0, images = 0, counted = 0, mk = marks ? 'annot' : null;
    for (let i = 1; i <= n; i++) {
      const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
      const a = vp.width * vp.height;
      area += Math.max(0.5, a / A4);
      large += Math.max(0, (a - PC.MEM.px / PC.S ** 2) / A4);
      if (!sample.has(i)) continue;
      try {
        const boxes = await PC.imageBoxes(doc, i - 1);
        images += boxes.length;
        counted++;
        if (marks && mk !== 'scan') {
          const ann = await PC.annotations(doc, i - 1);
          if (ann.length && (await PC.textChars(doc, i - 1)).length) continue;
          mk = boxes.some(b => (b[2] - b[0]) * (b[3] - b[1]) >= 0.7 * a) ? 'scan' : 'digital';
        }
      } catch (err) {
        if (marks) mk = 'scan';
      }
    }
    return { area, large, images: counted ? images * n / counted : 0, mk };
  };

  PC.timeData = pages => {
    const sheets = new Set(pages.map(p => p.sheet).filter(Boolean));
    return {
      chars: pages.reduce((n, p) => n + p.text.chars.length, 0),
      rows: [...sheets].reduce((n, s) => n + s.rows.length, 0),
    };
  };

  PC.estimateTime = ({ marks, nw, old }) => {
    const pages = L => L.reduce((n, e) => n + (e.pages || 0), 0);
    const area = L => L.reduce((n, e) => n + (e.time?.area ?? e.pages ?? 1), 0);
    const nNew = pages(nw), nOld = pages(old), nMarks = pages(marks), newArea = area(nw);
    const data = marks.filter(e => PC.dataKind(e)), pdf = marks.filter(e => !PC.dataKind(e));
    const groups = kind => pdf.filter(e => (e.time?.mk || 'scan') === kind);
    const annot = groups('annot'), digital = groups('digital'), scan = groups('scan');
    // 成果物だけのチェックにも、辞書の準備とページごとの処理がある。
    let t = nMarks ? 2.6 + 1.25 * newArea
      : nOld ? 18.6 + 0.5 * newArea
      : Math.min(6.9, 0.35 + 3.25 * nNew) + 0.14 * newArea;
    for (const e of [...nw, ...old, ...pdf]) {
      t += 1.5 * (e.time?.large || 0) + 0.041 * (e.time?.images || 0) + (e.size || 0) / 10e6;
    }
    if (annot.length) t += 9.45 + 4.4 * area(annot);
    if (digital.length) {
      // 紙面の大きさが離れていれば、ページ全体を重ねる照合よりも内容照合に進みやすい。
      const srcArea = area(digital) / pages(digital), dstArea = newArea / nNew;
      t += Math.max(srcArea, dstArea) > 1.5 * Math.min(srcArea, dstArea)
        ? 5.8 + 1.4 * area(digital) : 22.5 + 5.7 * pages(digital);
    }
    // 紙スキャンは300dpiの描画と文字認識に時間がかかる。
    if (scan.length) t += 8 + 26 * area(scan);
    if (data.length) {
      const rows = data.reduce((n, e) => n + (e.time?.rows || 0), 0);
      const chars = data.reduce((n, e) => n + (e.time?.chars || 0), 0);
      // 小さい面を多数並べる差し込み印刷は、面数に比べ描画の画素数が少ない。
      const smallPages = nNew >= 4 && newArea / nNew <= 0.55;
      if (rows && smallPages) t += 3 + 0.24 * nNew + rows / 100;
      else if (rows) t += 6.2 + rows / 42 + 7.5 / data.length;
      else {
        // 1面では字の一部が図形の場合にも読み取りを始める時間がかかる。
        t += (nNew === 1 ? 12.2 : 3.5) + chars / 5000;
      }
    }
    if (nOld) {
      // 成果物の下調べは原稿との照合でも行う。
      t += (nMarks ? 2.4 : 0) + (nMarks ? 1.3 : 0.5) * area(old);
    }
    t += 0.002 * nNew * (nMarks + nOld);
    return PC.roundTime(t * MARGIN);
  };

  PC.roundTime = sec => {
    const step = sec <= 30 ? 1 : sec <= 120 ? 5 : sec <= 600 ? 15 : 60;
    return step * Math.ceil(sec / step);
  };

  PC.timeLabel = sec => {
    const rounded = PC.roundTime(sec), min = Math.floor(rounded / 60), rest = rounded % 60;
    return `約${min ? min + '分' : ''}${rest || !min ? rest + '秒' : ''}`;
  };
  PC.remainingTime = (prior, elapsed, frac) => {
    const rate = frac >= 0.1 ? MARGIN * elapsed / frac : 0;
    // バーの配分と実際の時間にはずれがある。先に出した目安の残りと、進み具合から求めた残りの長い方を使う。
    return Math.max(prior - elapsed, Math.max(prior, rate) * (1 - frac));
  };
})();
