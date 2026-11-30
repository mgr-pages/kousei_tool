# 索引・価格表の組み方の一覧(自動テストの合格の基準。品番はすべて架空)
#   python3 test/index/variants.py 出力フォルダ [変え方 ...]    (変え方を省くと、すべて作る)
#   変え方ごとに 出力フォルダ/変え方/ に index.pdf(成果物)・index_err.xlsx(原稿。誤りを5か所入れた表)・gt_err.json(正解)を作る
#   どの変え方も、表に誤りを5か所入れる: 掲載ページ(価格)の違い2・品番の1字違い・表から消した行(成果物にだけある品番)・成果物にない行
#   採点は test/index/evaluate_variants.py(見逃し0・余分な検出0・一致した品番の数が正解どおりで合格)
#
#   変え方(組み方の違い):
#     base     いまの試験と同じ組み方(品番は「頭・数字・色」を別々の文字の並びで置き、掲載ページは段の右に右揃え。段の頭に大きな頭文字)
#     seed2・seed3  base と同じ組み方で、品番の並びと誤りの入れ方だけを変えたもの(並びによる偶然の合格・不合格をなくすため)
#     leader   品番と掲載ページの間に点線の字
#     space    品番と掲載ページを1つの文字列にし、空白1つで区切る
#     narrow   space と同じで、空白を狭くする(字の大きさの 0.18倍)
#     before   掲載ページを品番の前に置く
#     multi    1つの品番に掲載ページが2つ(「12, 186」)
#     range    掲載ページが範囲(「12-15」)
#     twoline  掲載ページを次の行に置く
#     small    品番40件・3ページ
#     onepage  品番294件・1ページ
#     order    表の並びを掲載ページの順にする(成果物は品番の順)
#     extracol 表に成果物に載らない列(商品名)を足し、列の名前の行をなくす
#     gutter   段の間を詰める(掲載ページのすぐ右に次の段の品番)
#     kana     品番の1割をカタカナの名前で始まるものにし、名前と型番の間を少し空ける
#     price    価格表(「¥12,800」。表は数値 12800)
import sys, os, json, random
from openpyxl import Workbook
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ALL = ['base', 'seed2', 'seed3', 'leader', 'space', 'narrow', 'before', 'multi', 'range', 'twoline', 'small', 'onepage', 'order', 'extracol', 'gutter', 'kana', 'price']
pdfmetrics.registerFont(TTFont('G', '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'))
HEADS = ['JKW-', 'QXA-', 'QZ-', 'VKO-', 'XEN-', 'ZUV-', 'ZYRA-']
COLORS = ['', 'A', 'BK', 'WH', 'NA/BK', 'GY/WH', 'BR/NA', 'BK/WH', 'S', 'OAK/WH']
KANA = ['ミント', 'ルピナ', 'ソレイユ', 'カノン']


def make(out, var):
    os.makedirs(out, exist_ok=True)
    rnd = random.Random({'seed2': 2, 'seed3': 3}.get(var, 20271130))
    N = {'small': 40, 'onepage': 300}.get(var, 700)
    rows, seen, per = [], set(), max(6, N // len(HEADS))
    for h in HEADS:
        n = rnd.randint(30, 140)
        for i in range(per):
            n += rnd.randint(1, 9)
            code = f'{h}{n}{COLORS[(i * 7 + len(h)) % len(COLORS)]}'
            if var == 'kana' and i % 10 == 3: code = f'{KANA[i % len(KANA)]}{n}{COLORS[i % 4 + 1]}'
            if code in seen: continue
            seen.add(code)
            p = rnd.randint(12, 380)
            val = f'{p}, {rnd.randint(12, 380)}' if var == 'multi' else f'{p}-{p + rnd.randint(1, 4)}' if var == 'range' else rnd.randint(8, 98) * 400 if var == 'price' else p
            rows.append([h[0], code, val, f'架空の商品{len(rows) + 1}'])
    rows = rows[:N]

    # ---- 成果物: 横置き・仕上がり 842×620pt・裁ち落とし・外側の余白 37pt ----
    TW, TH, SL, BL = 842, 620, 37, 8.5
    W, H = TW + 2 * SL, TH + 2 * SL
    FS, LH = 7, 7.7
    wide = var in ('multi', 'range', 'price')
    COLW = 84 if var == 'gutter' else 112 if wide else 100
    NCOL = 9 if var == 'gutter' else 7 if wide else 8
    PR = 100 if wide else 80          # 掲載ページの右端(段の左から)
    X0, TOP, BOTTOM = SL + 22, SL + TH - 70, SL + 46
    RPC = 12 if var == 'small' else int((TOP - BOTTOM) / LH)
    c = canvas.Canvas(os.path.join(out, 'index.pdf'), pagesize=(W, H))
    show = (lambda v: f'¥{v:,}') if var == 'price' else str

    def marks(page):
        c.setTrimBox((SL, SL, SL + TW, SL + TH)); c.setBleedBox((SL - BL, SL - BL, SL + TW + BL, SL + TH + BL))
        c.setFont('G', 6); c.setFillColorRGB(0, 0, 0); c.drawString(SL + 20, SL - 20, f'sakuin_var.indd   {page}')

    def code_at(x, y, code):
        #   頭(英字と-、またはカタカナの名前)・数字・色を、別々の文字の並びとして置く。カタカナの名前のあとは少し空ける
        i = code.index('-') + 1 if '-' in code else next(k for k, ch in enumerate(code) if ch.isdigit())
        j = i
        while j < len(code) and code[j].isdigit(): j += 1
        for t, f in ((code[:i], 'Helvetica-Bold' if code[:i].isascii() else 'G'), (code[i:j], 'Helvetica'), (code[j:], 'Helvetica')):
            if not t: continue
            fs = FS if f != 'G' else 6.4
            c.setFont(f, fs); c.setFillColorRGB(0, 0, 0); c.drawString(x, y, t)
            x += pdfmetrics.stringWidth(t, f, fs) + (0.45 * FS if f == 'G' else 0)
        return x

    def entry(x, y, code, val):
        v = show(val)
        if var in ('space', 'narrow'):
            t = c.beginText(x, y); t.setFont('Helvetica', FS)
            if var == 'narrow': t.setWordSpace(-0.7)          # 空白の幅 1.95pt → 1.25pt
            t.textOut(f'{code} {v}'); c.drawText(t); return 1
        if var == 'before':
            c.setFont('Helvetica', FS); c.drawRightString(x + 14, y, v); code_at(x + 20, y, code); return 1
        if var == 'twoline':
            code_at(x, y, code); c.setFont('Helvetica', FS); c.drawRightString(x + PR, y - LH, v); return 2
        e = code_at(x, y, code)
        if var == 'leader':
            c.setFont('Helvetica', FS); w = pdfmetrics.stringWidth(v, 'Helvetica', FS); d = pdfmetrics.stringWidth('.', 'Helvetica', FS)
            c.drawString(e + 2, y, '.' * max(2, int((x + PR - w - 2 - e - 2) / d)))
        c.setFont('Helvetica', FS); c.drawRightString(x + PR, y, v); return 1

    page, col, line, prev = 1, 0, 0, None

    def new_page():
        marks(page); c.setFont('G', 14); c.drawString(X0, SL + TH - 48, '品番さくいん' if page == 1 else '')
        c.setFont('Helvetica', 7); c.drawCentredString(SL + TW / 2, SL + 14, str(197 + page))

    new_page()
    for head, code, val, _ in rows:
        need = 2 if var == 'twoline' else 1
        if head != prev:
            if line + 2 + need > RPC: col += 1; line = 0
            if col >= NCOL or (var == 'small' and col >= 2): c.showPage(); page += 1; col = 0; line = 0; new_page()
            c.setFont('Helvetica-Bold', 14); c.drawString(X0 + col * COLW, TOP - line * LH - 9, head); line += 2; prev = head
        if line + need > RPC: col += 1; line = 0
        if col >= NCOL or (var == 'small' and col >= 2): c.showPage(); page += 1; col = 0; line = 0; new_page()
        line += entry(X0 + col * COLW, TOP - line * LH, code, val)
    c.showPage(); c.save()

    # ---- 原稿: 誤りを5か所入れた表 ----
    err = [list(r) for r in rows]
    ids = rnd.sample(range(5, len(rows) - 5), 4)
    expect = []
    for i in ids[:2]:   # 掲載ページ(価格)の違い: 最初の数を変える
        v = rows[i][2]
        if isinstance(v, int): nv = v + (800 if var == 'price' else 8)
        else: head, rest = v.split(',' if var == 'multi' else '-', 1); nv = f'{int(head) + 8}{"," if var == "multi" else "-"}{rest}'
        err[i][2] = nv
        expect.append({'id': f'X{len(expect) + 1}', 'what': '掲載ページ(価格)の違い', 'rec': 'field', 'key': rows[i][1]})
    code = rows[ids[2]][1]; dg = max(j for j, ch in enumerate(code) if ch.isdigit()); bad = code[:dg] + str((int(code[dg]) + 3) % 10) + code[dg + 1:]
    assert bad not in seen
    err[ids[2]][1] = bad; expect.append({'id': 'X3', 'what': '品番の1字違い', 'rec': 'key', 'want': bad, 'got': code})
    expect.append({'id': 'X4', 'what': '表にない品番(表から消した行)', 'rec': 'extra', 'key': rows[ids[3]][1]})
    err = [r for k, r in enumerate(err) if k != ids[3]]
    err.append(['Z', 'ZYRA-999WH', 210 if var != 'price' else 12000, '架空の商品X']); expect.append({'id': 'X5', 'what': '成果物にない品番(表にだけ足した行)', 'rec': 'missing', 'n': 1})
    if var == 'order': err.sort(key=lambda r: int(str(r[2]).split(',')[0].split('-')[0]))
    wb = Workbook(); ws = wb.active; ws.title = 'さくいん'
    if var != 'extracol': ws.append(['品番', '価格' if var == 'price' else '掲載ページ'])
    prevh = None
    for head, cd, val, name in err:
        if var != 'order' and head != prevh: ws.append([head] + [None] * (2 if var == 'extracol' else 1)); prevh = head
        ws.append([cd, name, val] if var == 'extracol' else [cd, val])
    wb.save(os.path.join(out, 'index_err.xlsx'))
    json.dump({'note': f'test/index/variants.py の {var}(品番はすべて架空)', 'expect': expect, 'ok': len(rows) - 4}, open(os.path.join(out, 'gt_err.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return len(rows), page


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'testdata/index/variants'
    for v in sys.argv[2:] or ALL:
        n, pages = make(os.path.join(out, v), v)
        print(f'{v}: 品番 {n}件・{pages}ページ')
