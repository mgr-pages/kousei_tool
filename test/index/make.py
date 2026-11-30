# 品番の索引(品番と掲載ページを多段に並べたページ)と、その元の表(Excel)の模擬データを作る(自動テスト用。品番はすべて架空)
#   python3 test/index/make.py 出力フォルダ
#   → index.pdf(成果物 2ページ・横置き・8段・トンボと仕上がりの範囲つき)
#     index.xlsx(原稿。誤りなし)、index_err.xlsx(原稿に誤りを5か所入れたもの。正解は test/index/gt_err.json)
#   索引の組み方: 品番は「頭(英字と-)・数字・色(英字と/)」を別々の文字の並びで置き、掲載ページは段の右に右揃えで置く
#   (品番とページ番号のあいだに空白の字がない。ページ番号のすぐ右に次の段の品番がある)。段の頭に頭文字の見出し(大きい字)、
#   ページの下にノンブル(索引のページ番号)と注記を置く。表は1列目が品番・2列目が掲載ページで、頭文字の見出しの行(ページなし)を含む。
#   表の最後の行は、カタカナで始まる品番
import sys, os, json, random
from openpyxl import Workbook
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

out = sys.argv[1] if len(sys.argv) > 1 else 'testdata/index'
os.makedirs(out, exist_ok=True)
pdfmetrics.registerFont(TTFont('G', '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'))
rnd = random.Random(20271130)

# ---- 品番(架空)と掲載ページ ----
#   頭ごとに数字を増やし、色はいくつかの形を順に使う。同じ数字で色なし・色ありの両方がある品番(「QXA-72BR」と「QXA-72BR/NA」など)も入れる
HEADS = ['JKW-', 'QXA-', 'QZ-', 'VKO-', 'XEN-', 'ZUV-', 'ZYRA-']
COLORS = ['', 'A', 'BK', 'WH', 'NA/BK', 'GY/WH', 'BR/NA', 'BK/WH', 'S', 'OAK/WH']
rows, seen = [], set()
for h in HEADS:
    n = rnd.randint(30, 140)
    for i in range(rnd.randint(70, 110)):
        n += rnd.randint(1, 9)
        col = COLORS[(i * 7 + len(h)) % len(COLORS)]
        codes = [f'{h}{n}{col}']
        if i % 23 == 5:   # 色なしと色ありの両方
            codes = [f'{h}{n}BR', f'{h}{n}BR/NA']
        for c in codes:
            if c in seen: continue
            seen.add(c)
            rows.append((h[0], c, rnd.randint(12, 380)))
#   表の最後の行は、カタカナで始まる品番(品番の形の行の範囲の外になる行。照合から漏れないか。成果物では名前と型番の間が少し空く)
rows.append(('Z', f'ミント{n + 4}TX/VO', rnd.randint(12, 380)))

# ---- 成果物: 索引のページ(仕上がり 842×620pt・裁ち落とし 3mm・外側の余白 37pt) ----
TW, TH, SL, BL = 842, 620, 37, 8.5
W, H = TW + 2 * SL, TH + 2 * SL
FS, LH, COLW, NCOL = 7, 7.7, 100, 8           # 字の大きさ・行の送り・段の幅・段の数
X0, TOP, BOTTOM = SL + 22, SL + TH - 70, SL + 46
ROWS_PER_COL = int((TOP - BOTTOM) / LH)
c = canvas.Canvas(os.path.join(out, 'index.pdf'), pagesize=(W, H))

def marks(page):
    c.setTrimBox((SL, SL, SL + TW, SL + TH)); c.setBleedBox((SL - BL, SL - BL, SL + TW + BL, SL + TH + BL))
    c.setLineWidth(0.3); c.setStrokeColorRGB(0, 0, 0)
    for x in (SL, SL + TW):
        for y in (SL, SL + TH):
            dx = -1 if x == SL else 1; dy = -1 if y == SL else 1
            c.line(x + dx * BL, y, x + dx * (SL - 2), y); c.line(x, y + dy * BL, x, y + dy * (SL - 2))
    c.setFont('G', 6); c.setFillColorRGB(0, 0, 0)
    c.drawString(SL + 20, SL - 20, f'sakuin_test.indd   {page}')       # 印刷用の情報(仕上がりの外)
    c.drawString(SL + TW - 120, SL - 20, '2027/03/15   10:00')

def code_at(x, y, code):
    #   頭(英字と-)・数字・色を、別々の文字の並びとして続けて置く(実際の索引の組み方に合わせる)
    i = code.index('-') + 1 if '-' in code else next(k for k, ch in enumerate(code) if ch.isdigit())
    j = i
    while j < len(code) and code[j].isdigit(): j += 1
    parts = [(code[:i], 'Helvetica-Bold' if code[:i].isascii() else 'G', (0, 0, 0)), (code[i:j], 'Helvetica', (0, 0, 0)), (code[j:], 'Helvetica', (0.25, 0.25, 0.25))]
    for t, f, rgb in parts:
        if not t: continue
        fs = FS if f != 'G' else 6.4          # カタカナの名前は少し小さい字で、型番との間を少し空ける(実際の索引の組み方に合わせる)
        c.setFont(f, fs); c.setFillColorRGB(*rgb); c.drawString(x, y, t)
        x += pdfmetrics.stringWidth(t, f, fs) + (0.45 * FS if f == 'G' else 0)

where = {}    # 品番 → (ページ, 段, 行)
page, col, line, k, prev = 1, 0, 0, 0, None

def new_page():
    marks(page)
    c.setFont('G', 14); c.setFillColorRGB(0, 0, 0)
    if page == 1: c.drawString(X0, SL + TH - 48, '品番さくいん')
    c.setFont('G', 6); c.setFillColorRGB(0.3, 0.3, 0.3)
    c.drawString(X0, SL + 26, '※ 掲載ページは本誌のページです。品番・色はすべて架空のものです。')
    c.setFont('Helvetica', 7); c.setFillColorRGB(0, 0, 0)
    c.drawCentredString(SL + TW / 2, SL + 14, str(197 + page))       # ノンブル(索引のページ番号)

new_page()
for head, code, pg in rows:
    if head != prev:   # 頭文字の見出し(2行ぶん)
        if line + 3 > ROWS_PER_COL: col += 1; line = 0
        if col >= NCOL: c.showPage(); page += 1; col = 0; line = 0; new_page()
        c.setFont('Helvetica-Bold', 14); c.setFillColorRGB(0, 0, 0)
        c.drawString(X0 + col * COLW, TOP - line * LH - 9, head)
        line += 2; prev = head
    if line >= ROWS_PER_COL: col += 1; line = 0
    if col >= NCOL: c.showPage(); page += 1; col = 0; line = 0; new_page()
    x, y = X0 + col * COLW, TOP - line * LH
    code_at(x, y, code)
    c.setFont('Helvetica', FS); c.setFillColorRGB(0, 0, 0); c.drawRightString(x + 80, y, str(pg))
    where[code] = (page, col, line)
    line += 1
c.showPage(); c.save()
assert page == 2, f'2ページに収まらない({page}ページ)'

# ---- 原稿: 表(1列目 品番・2列目 掲載ページ。頭文字の見出しの行はページなし) ----
def book(rs, name):
    wb = Workbook(); ws = wb.active; ws.title = 'さくいん'
    ws.append(['品番', '掲載ページ'])
    prev = None
    for head, code, pg in rs:
        if head != prev: ws.append([head, None]); prev = head
        ws.append([code, pg])
    wb.save(os.path.join(out, name))

book(rows, 'index.xlsx')
#   誤りを入れた表: ページ番号の違い2か所(1ページ目の途中・2ページ目の最初の段)、品番の1字違い1か所、
#   表から消えた行1か所(成果物にだけある品番)、成果物にない行1か所(表にだけある品番)
err = [list(r) for r in rows]
p1 = [i for i, r in enumerate(rows) if where[r[1]][0] == 1 and where[r[1]][1] == 3 and where[r[1]][2] == 20][0]
p2 = [i for i, r in enumerate(rows) if where[r[1]][0] == 2 and where[r[1]][1] == 0 and where[r[1]][2] == 4][0]
kc = [i for i, r in enumerate(rows) if where[r[1]][0] == 1 and where[r[1]][1] == 6 and where[r[1]][2] == 30][0]
dl = [i for i, r in enumerate(rows) if where[r[1]][0] == 2 and where[r[1]][1] == 2 and where[r[1]][2] == 12][0]
expect = []
for i, d in ((p1, 8), (p2, 100)):
    expect.append({'id': f'X{len(expect) + 1}', 'what': f'掲載ページの違い（{rows[i][1]}：表 {rows[i][2] + d}・成果物 {rows[i][2]}）', 'rec': 'field', 'key': rows[i][1], 'field': '掲載ページ', 'got': str(rows[i][2])})
    err[i][2] = rows[i][2] + d
code = rows[kc][1]
digit = max(j for j, ch in enumerate(code) if ch.isdigit())
bad = code[:digit] + str((int(code[digit]) + 3) % 10) + code[digit + 1:]
assert bad not in seen
err[kc][1] = bad
expect.append({'id': 'X3', 'what': f'品番の1字違い（表 {bad}・成果物 {code}）', 'rec': 'key', 'want': bad, 'got': code})
expect.append({'id': 'X4', 'what': f'表にない品番（{rows[dl][1]}。表から消した行）', 'rec': 'extra', 'key': rows[dl][1]})
del err[dl]
add = ('Z', 'ZYRA-999WH', 210)
assert add[1] not in seen
err.append(list(add))
expect.append({'id': 'X5', 'what': f'成果物にない品番（{add[1]}。表にだけ足した行）', 'rec': 'missing', 'n': 1})
book([tuple(r) for r in err], 'index_err.xlsx')
#   正解(誤りを入れた表 × 成果物)。一致する品番の数 = すべて − ページ違い2 − 品番違い1 − 消した行1
gt = {'note': 'test/index/make.py で作った index_err.xlsx × index.pdf の正解(品番はすべて架空)', 'expect': expect, 'ok': len(rows) - 4}
here = os.path.dirname(os.path.abspath(__file__))
json.dump(gt, open(os.path.join(here, 'gt_err.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump({'note': 'test/index/make.py で作った index.xlsx × index.pdf の正解(品番はすべて架空)。誤りはない', 'expect': [], 'ok': len(rows)}, open(os.path.join(here, 'gt.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f'品番 {len(rows)}件・2ページ・1段 {ROWS_PER_COL}行')
