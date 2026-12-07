// 開始前の処理時間。PC.COST は照合中のバーの配分に使う。この表は一式の実測から待ち時間を多めに見積もるためのもの。
'use strict';
(() => {
  const A4 = 595 * 842;
  // 同じような入力でも利用者のPCでは約1.3倍かかった。検証環境向けの積み上げに、PCの速さの余裕として1.5倍を掛ける。
  const MARGIN = 1.5;
  // PDFのページ寸法は全ページを読む。画像・注釈は描画命令などの読み取りが重いので、先頭・中央・末尾だけ調べる。
  PC.timePdf = async (doc, marks) => {
    const n = doc.numPages, sample = new Set([1, Math.ceil(n / 2), n]);
    let area = 0, large = 0, images = 0, mk = marks ? 'annot' : null;
    for (let i = 1; i <= n; i++) {
      const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
      const a = vp.width * vp.height;
      area += Math.max(0.5, a / A4);
      large += Math.max(0, (a - PC.MEM.px / PC.S ** 2) / A4);
      if (!sample.has(i)) continue;
      try {
        const boxes = await PC.imageBoxes(doc, i - 1);
        images = Math.max(images, boxes.length);
        if (marks && mk !== 'scan') {
          const ann = await PC.annotations(doc, i - 1);
          if (ann.length && (await PC.textChars(doc, i - 1)).length) continue;
          mk = boxes.some(b => (b[2] - b[0]) * (b[3] - b[1]) >= 0.7 * a) ? 'scan' : 'digital';
        }
      } catch (err) {
        if (marks) mk = 'scan';
      }
    }
    return { area, large, images: images * n, mk };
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
    const pdfCost = (e, draw) => {
      const m = e.time || {};
      // 描画の画素数、上限を超える大きなページ、配置画像、圧縮された画像などの読み込み。
      return draw * (m.area ?? e.pages ?? 1) + 2 * (m.large || 0) + 0.15 * (m.images || 0) + (e.size || 0) / 2e6;
    };
    const nNew = pages(nw), nOld = pages(old), nMarks = pages(marks);
    // 辞書などの準備と、成果物の描画・チェック・結果のまとめ。
    let t = 6 + nw.reduce((s, e) => s + pdfCost(e, 3), 0);
    if (nMarks || nOld) {
      // 文字データがあるPDFでも、一部の文字が図形や画像の場合は OCR に進む。開始前には分からないので余裕を取る。
      t += 7 + nw.reduce((s, e) => s + 6 * (e.time?.area ?? e.pages ?? 1), 0);
    }
    for (const e of marks) {
      if (PC.dataKind(e)) {
        // 表・索引・差し込み印刷では、仮想ページ数のほか、表の行や字の数でも手間が増える。
        t += 2 * e.pages + (e.time?.rows || 0) / 40 + (e.time?.chars || 0) / 2500;
      } else {
        // スキャンは300dpiで読み、位置合わせなど画素を扱う段階が多い。
        const draw = { annot: 6, digital: 18, scan: 22 }[e.time?.mk || 'scan'];
        t += 2 * e.pages + pdfCost(e, draw);
      }
    }
    // 旧版は文字と見た目の両方を比べる。ページの対応では組み合わせも調べる。
    t += old.reduce((s, e) => s + 3 * e.pages + pdfCost(e, 7), 0);
    t += 0.002 * nNew * (nMarks + nOld);
    return t * MARGIN;
  };

  PC.timeLabel = sec => sec <= 60 ? '1分以内' : `約${Math.ceil(sec / 60)}分`;
  PC.remainingTime = (prior, elapsed, frac) => {
    const rate = frac >= 0.1 ? MARGIN * elapsed / frac : 0;
    // バーの配分と実際の時間にはずれがある。先に出した目安の残りと、進み具合から求めた残りの長い方を使う。
    return Math.max(prior - elapsed, Math.max(prior, rate) * (1 - frac));
  };
})();
