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

  PC.estimateTime = ({ marks, nw, old }) => {
    const sum = (files, value) => files.reduce((n, e) => n + value(e), 0);
    const pages = files => sum(files, e => e.pages || 0);
    const area = files => sum(files, e => e.time?.area ?? e.pages ?? 1);
    const chars = files => sum(files, e => e.time?.chars ?? 0);
    const data = marks.filter(e => PC.dataKind(e)), pdf = marks.filter(e => !PC.dataKind(e));
    const annot = pdf.filter(e => e.time?.mk === 'annot');
    const digital = pdf.filter(e => e.time?.mk === 'digital');
    const scan = pdf.filter(e => !e.time?.mk || e.time.mk === 'scan');
    const nNew = pages(nw), newChars = chars(nw);

    // 校正チェックは成果物の全ページに行い、ページの対応探しは原稿と成果物の組を調べる。
    let t = 5.5794 + 0.755101 * nNew + 0.14305 * nNew * pages(marks);
    t += 21.065849 * sum([...nw, ...old, ...pdf], e => e.time?.large ?? 0);
    // 注釈PDFは注釈を指示として読み、注釈を消した描画も比べる。
    if (annot.length) t += 12.636287 + 1.140965 * area(annot);
    // 注釈なしのPDFは、対応先とレイアウトがそろうと画素で、異なるときは主に文字で照合する。
    if (digital.length && nNew) {
      const src = area(digital) / pages(digital), dst = area(nw) / nNew;
      t += 27.993372 * Math.min(src, dst) / Math.max(src, dst) + 9.847429 * chars(digital) / 1000;
    }
    // 紙スキャンは300dpiの描画と位置合わせ、文字認識を行う。
    t += 17.661948 * area(scan);
    // データ原稿は文字・表の行で対応を取り、成果物の文字が足りない箇所は図形にされた字をOCRで読む。
    if (data.length) {
      t += 0.004902 * chars(data) / 1000 + 0.723179 * sum(data, e => e.time?.rows ?? 0) / 100;
      t += 6.010623 * Math.log1p(sum(nw, e => e.time?.paths ?? 0)) + 0.182509 * newChars / 1000;
    }
    // 旧版に文字があれば字の対応を取り、片方にしかない字の周辺はOCRで調べる。文字がなければ画像で位置を合わせる。
    const oldText = old.filter(e => e.time?.chars !== 0);
    if (oldText.length) {
      const oldChars = chars(old);
      const gap = Math.abs(oldChars - newChars) / Math.max(1, oldChars, newChars);
      t += 9.351701 + 0.3364 * area(oldText) + 10.608335 * gap;
    }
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
