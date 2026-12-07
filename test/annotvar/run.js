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
      const { findings, pages } = await window.__pc.run();
      return { findings, pages: pages.map(({ kind, crop, flip }) => ({ kind, crop, flip })) };
    });
    fs.writeFileSync(out, JSON.stringify(result));
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
