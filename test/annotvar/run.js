// 画面と同じ照合を動かし、表示に使う位置合わせも記録する。
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const [data, out] = process.argv.slice(2);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto('file://' + path.resolve(process.env.HTML || 'dist/校正ツール.html'));
    await page.waitForFunction(() => window.PC && PC.libsReady, null, { timeout: 120000 });
    await page.setInputFiles('#fMarks', path.join(data, 'genko.pdf'));
    await page.setInputFiles('#fNew', path.join(data, 'seika.pdf'));
    const result = await page.evaluate(async () => {
      await window.__pc.settled();
      const estimate = window.__pc.estimateSec?.();
      const { findings, pages, seconds } = await window.__pc.run();
      return { estimate, seconds, findings, pages: pages.map(({ kind, crop, flip }) => ({ kind, crop, flip })) };
    });
    const { estimate, seconds, ...report } = result;
    fs.writeFileSync(out, JSON.stringify(report));
    if (estimate != null) {
      const { lower, upper } = typeof estimate === 'number' ? { lower: estimate, upper: estimate } : estimate;
      console.log(`時間の検証: ${JSON.stringify({ case: path.basename(out, '.json'), lower, upper, measured: seconds })}`);
    }
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
