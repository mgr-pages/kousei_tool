// 自動テスト: ビルドしたHTMLをfile://で開き、画面と同じ処理で照合して結果をJSONに書き出す
//   node test/run.js 赤字原稿 修正後.pdf 出力.json   (原稿なしで成果物だけをチェックするときは、赤字原稿を「-」にする)
//   ファイルが複数あるときは , でつなぐ(画面と同じく、名前の順に並べて追加される)。旧版(任意)は環境変数 OLD=旧版.pdf で渡す
//   出力.pages.json に、原稿の各ページが成果物のどのページ・範囲に当たったかを書き出す
//   環境変数 DEBUG=1 で、ページごとの字形の数・差分の数なども 出力.json と同じ場所に書き出す
//   環境変数 DLINES=1 で、行の照合の行ごとの判定(.lines.json)・画像で確認にした項目の経路(.ev.json)・行の外の紙の字形の説明できないインクの画素数(.out.json)も書き出す
//   環境変数 HTML=別の版のHTML で、ビルドした版の代わりにそのHTMLを使う(直す前の版と比べるとき)
'use strict';
const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
(async () => {
  const [marks, newPdf, out] = process.argv.slice(2);
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const logs = [];
  p.on('console', m => { if (m.type() === 'error') logs.push(m.text()); });
  p.on('pageerror', e => logs.push('pageerror: ' + e.message));
  await p.goto('file://' + path.resolve(process.env.HTML || path.resolve(__dirname, '../dist/校正ツール.html')));   // 環境変数 HTML で、別の版のHTML(直す前の版など)を使える
  await p.waitForFunction(() => window.PC && PC.libsReady, null, { timeout: 120000 });
  const many = s => s.split(',').map(x => path.resolve(x));
  if (marks !== '-') await p.setInputFiles('#fMarks', many(marks));   // 「-」は原稿なし(成果物だけをチェック)
  await p.setInputFiles('#fNew', many(newPdf));
  if (process.env.OLD) await p.setInputFiles('#fOld', many(process.env.OLD));   // 旧版(任意)は環境変数 OLD で渡す
  const t0 = Date.now();
  const res = await p.evaluate(async ([debug, lines]) => {
    await window.__pc.settled();
    const estimate = window.__pc.estimateSec?.();
    window.__pcDebug = debug;
    window.__pcDebugLines = lines;
    const r = await window.__pc.run();   // 画面で選んだファイル(リストの順)で照合する
    const dbg = debug ? PC._last.map(d => ({ kind: d.kind, ot: d.ot.length, nt: d.nt.length, ch: d.ch.length, an: d.an.length, matched: d.matched, sg: d.sp && d.sp.sg, gm: d.sp && d.sp.gm,
      changes: d.ch.map(c => ({ oi: c.oi, nj: c.nj, obox: c.obox, nbox: c.nbox, before: c.before, after: c.after, status: c.status })), removed: d.removed })) : null;
    const pages = r.pages.map(p => ({ kind: p.kind, q: p.q, src: p.src, label: p.label || null, region: p.region && p.region.map(Math.round), crop: p.crop && p.crop.map(Math.round), w: p.right ? p.right.w : 0 }));
    return { estimate, findings: r.findings, seconds: r.seconds, warn: r.warn, rules: r.rules, pages, dbg: dbg && { pages: dbg, ctx: PC._ctx }, lines: lines ? PC._lvLines : null, confirm: lines ? PC._confirmDbg : null, ev: lines ? PC._evDbg : null, out: lines ? PC._outDbg : null };
  }, [!!process.env.DEBUG, !!process.env.DLINES]);
  if (res.confirm) fs.writeFileSync(out.replace(/\.json$/, '') + '.confirm.json', JSON.stringify(res.confirm));
  if (res.out) fs.writeFileSync(out.replace(/\.json$/, '') + '.out.json', JSON.stringify(res.out));
  if (res.ev) fs.writeFileSync(out.replace(/\.json$/, '') + '.ev.json', JSON.stringify(res.ev));
  if (res.lines) fs.writeFileSync(out.replace(/\.json$/, '') + '.lines.json', JSON.stringify(res.lines));   // 環境変数 DLINES=1 で、行の照合の行ごとの判定
  fs.writeFileSync(out, JSON.stringify(res.findings, null, 1));
  fs.writeFileSync(out.replace(/\.json$/, '') + '.pages.json', JSON.stringify(res.pages));   // 原稿の各ページが成果物のどのページ・範囲に当たったか
  if (res.dbg) fs.writeFileSync(out.replace(/\.json$/, '') + '.debug.json', JSON.stringify({ rules: res.rules, ctx: res.dbg.ctx, pages: res.dbg.pages }, null, 1));
  if (process.env.SHOT) { await p.waitForTimeout(1500); await p.screenshot({ path: process.env.SHOT, fullPage: false }); }   // 切り抜き(画面に入ってから描く)を待つ
  if (res.estimate != null) {
    const { lower, upper } = typeof res.estimate === 'number' ? { lower: res.estimate, upper: res.estimate } : res.estimate;
    console.log(`時間の検証: ${JSON.stringify({ case: path.basename(out, '.json'), lower, upper, measured: res.seconds })}`);
  }
  console.log(`${res.findings.length}件 ${res.seconds.toFixed(1)}秒 (全体 ${((Date.now() - t0) / 1000).toFixed(1)}秒)`, res.warn.join(' '), res.rules.length ? '全体の直し: ' + res.rules.map(r => `${r.frm}→${r.to}(${r.how})`).join(' ') : '', logs.length ? '\nconsole: ' + logs.slice(0, 5).join('\n') : '');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
