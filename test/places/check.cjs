// 架空の複数ページを成果物だけで照合し、件数から開く位置と保存結果の読み戻しを確かめる。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

global.window = global;
const root = process.env.SOURCE_ROOT || path.resolve(__dirname, '../..');
const source = name => fs.readFileSync(path.join(root, 'src/js', name + '.js'), 'utf8');
for (const name of ['util', 'content', 'layout', 'vision', 'pdfio', 'jcheck', 'analyze']) {
  vm.runInThisContext(source(name), { filename: name + '.js' });
}
const ui = source('ui');
const countsHtml = vm.runInThisContext(`(() => {
  const esc = PC.esc;
  ${ui.slice(ui.indexOf('  const placeLists ='), ui.indexOf("  for (const scope of ['list', 'notes'])"))}
  return countsHtml;
})()`);
const cleanRes = vm.runInThisContext(`(() => {
  const MODES = { new: {} };
  ${ui.slice(ui.indexOf('  const num ='), ui.indexOf('  async function openResult'))}
  return cleanRes;
})()`);

// PDFの文字抽出・画像化を模擬する。照合と結果ページの割り当ては製品と同じ処理を通す。
global.ImageData = class {};
global.createImageBitmap = async () => ({ close() {} });
global.document = { createElement: () => ({
  getContext: () => ({ fillRect() {}, drawImage() {} }),
  toBlob: fn => fn(new Blob()),
}) };
const texts = [
  ['保守はサーバの点検', '問い合わせはこちら', 'ＡＢＣの案内', '受付は，予約制', 'ZK-1200は4,800円', 'フローリンク対応', '本を読む'],
  ['ZK-1200は5,800円', '問い合わせを受け付けます', 'フローリングの説明'],
  [],
  ['予備のサーバーを設置', '本を探す'],
  ['新しいサーバーを設置', '問合せはこちら', 'ABCの案内', '受付は、予約制', 'ZK-1200は4800円', 'フローリング対応', 'ホンを読む'],
  ['受付（予約制'],
  [],
];
const pages = texts.map(lines => {
  const items = lines.map((s, i) => {
    const y = 20 + 30 * i;
    return { s, box: [20, y, 20 + s.length * 10, y + 10], size: 10, bl: y + 10 };
  });
  const chars = items.flatMap(({ s, box }, it) => [...s].map((c, x) =>
    ({ c, k: c, it, box: [20 + x * 10, box[1], 30 + x * 10, box[3]] })));
  return { items, chars, w: 300, h: 250 };
});
PC.pageText = async (_, q) => pages[q];
PC.vectorSpots = async () => [];
PC.tokenizer = async () => ({
  tokenize(text) {
    const match = /^(本|ホン)(.*)$/.exec(text);
    if (!match) return [{ surface_form: text }];
    const [, word, rest] = match;
    const noun = { surface_form: word, basic_form: word, pos: '名詞', pos_detail_1: '一般', word_type: 'KNOWN', reading: 'ホン' };
    return rest ? [noun, { surface_form: rest }] : [noun];
  },
});
PC.renderPage = async (_, q) => ({
  w: Math.round(pages[q].w * PC.S), h: Math.round(pages[q].h * PC.S), d: new Uint8ClampedArray(),
});

async function check() {
  const newDoc = {
    numPages: pages.length,
    parts: [{ name: '架空A.pdf', start: 0, pages: 3 }, { name: '架空B.pdf', start: 3, pages: 4 }],
    getPage: async () => ({ getViewport: () => ({ width: 300, height: 250 }) }),
  };
  const result = await PC.analyze({ marks: { numPages: 0, parts: [] }, newDoc });
  const cases = [
    [/「本」.*「ホン」/, { 本: [1, 4], ホン: [5] }, 5],
    [/サーバ.*サーバー/, { サーバ: [1], サーバー: [4, 5] }, 1],
    [/「問い合わせ」/, { 問い合わせ: [1, 2], 問合せ: [5] }, 5],
    [/1字だけ違うカタカナ語/, { フローリンク: [1], フローリング: [2, 5] }, 1],
    [/桁区切り/, { 桁区切りあり: [1, 2], 桁区切りなし: [5] }, 5],
    [/句読点/, { '、。': [5], '，．': [1] }, 1],
    [/全角と半角/, { 'ＡＢＣ': [1], ABC: [5] }, 1],
    [/同じ品番/, { '4,800円': [1, 5], '5,800円': [2] }, 2],
  ];
  const verify = res => {
    for (const [pattern, expected, representative] of cases) {
      const f = res.findings.find(x => pattern.test(x.j?.msg || ''));
      assert.ok(f, String(pattern));
      assert.equal(res.pages[f.page - 1].q + 1, representative, f.j.msg);
      const got = {};
      for (const group of f.j.groups) {
        assert.equal(group.count, group.items.length, group.label);
        assert.ok(f.j.msg.startsWith(group.count + 'か所', group.offset), group.label);
        got[group.label] = group.items.map(h => res.pages[h.page - 1].q + 1);
        for (const h of group.items) {
          const q = res.pages[h.page - 1].q, line = Math.round((h.box[1] / PC.S - 20) / 30);
          const x = Math.round((h.box[0] / PC.S - 20) / 10);
          const text = texts[q][line];
          assert.equal(h.show, text.slice(x, x + h.show.length), group.label);
          assert.equal(h.ctx[0], text.slice(Math.max(0, x - 8), x), group.label);
          assert.equal(h.ctx[1], text.slice(x + h.show.length, x + h.show.length + 8), group.label);
          assert.deepEqual(h.box, [20 + x * 10, 20 + line * 30, 20 + (x + h.show.length) * 10, 30 + line * 30].map(v => v * PC.S));
        }
      }
      assert.deepEqual(got, expected, f.j.msg);
      const html = countsHtml(f.j.msg, f.j.groups);
      assert.equal([...html.matchAll(/aria-expanded="false"/g)].length, f.j.groups.length);
      for (const [label, hits] of Object.entries(expected)) {
        assert.ok(html.includes(`aria-label="${PC.esc(label)} ${hits.length}か所"`), label);
      }
    }
  };
  const verifyNewOnly = res => {
    assert.deepEqual(res.pages.map(pg => pg.q), [0, 1, 2, 3, 4, 5, 6]);
    assert.ok(res.pages.every(pg => pg.right));
    const findingsOn = new Set(res.findings.map(f => f.page));
    assert.ok(findingsOn.has(1));
    assert.ok(findingsOn.has(6));
    assert.ok(!findingsOn.has(4)); // 位置一覧でだけ使うページ
    assert.ok(!findingsOn.has(3)); // 指摘も位置一覧もないページ
    const paren = res.findings.find(f => f.j?.kind === 'paren');
    assert.equal(paren.page, 6);
    verify(res);
  };
  const reload = res => {
    const saved = JSON.parse(JSON.stringify(res));
    for (const pg of saved.pages) for (const side of ['left', 'right']) if (pg[side]) pg[side].img = 0;
    return cleanRes(saved, ['blob:synthetic']);
  };
  verifyNewOnly(result);
  verifyNewOnly(reload(result));

  // 成果物7 → 対応なし → 成果物3 の原稿順を保ち、追加ページだけを成果物順にする。
  const srcDoc = {};
  const marks = {
    numPages: 3, parts: [], page: p => ({ doc: srcDoc, i: p }),
    label: () => null, kind: async () => 'content',
  };
  const region = [0, 0, 300, 250], T = [1, 0, 0, 0, 1];
  PC.pairPages = async () => [6, -1, 2].map(q => ({ q, same: false, region, T }));
  PC.pageText = async (doc, q) => pages[doc === srcDoc ? 2 : q];
  PC.annotations = PC.imageBoxes = async () => [];
  PC.snapChars = () => {};
  PC.designerNotes = () => new Set();
  const paired = await PC.analyze({ marks, newDoc });
  for (const res of [paired, reload(paired)]) {
    assert.deepEqual(res.pages.map(pg => [pg.src, pg.q]), [
      [0, 6], [1, -1], [2, 2], [null, 0], [null, 1], [null, 3], [null, 4], [null, 5],
    ]);
    verify(res);
  }
  const old = cleanRes({ pages: [{}], findings: [{ cat: 'J', j: { msg: '2か所' } }] }, []);
  assert.deepEqual(old.findings[0].j.groups, []);
  for (const res of [result, paired]) for (const pg of res.pages) {
    for (const thumb of [pg.left, pg.right]) if (thumb) URL.revokeObjectURL(thumb.url);
  }
  console.log('OK');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
