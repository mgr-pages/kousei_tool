# 旧版から見た目が変わった所の種類(追加・削除・画像の差し替え・囲みの作り替え・色の変化・移動。色が変わった面の上でほかの物も変わる所)の組み方の一覧(自動テストの合格の基準。架空)
#   python3 test/lookkind/make.py 出力フォルダ   → old.pdf(旧版)・new.pdf(成果物)、正解は test/lookkind/gt.json
#   変化の種類 × 背景(白地・色の地・グラデーションの地・写真の上)を、ます目に1つずつ置く(ます目の間は 40pt 以上空ける)
#   種類(正解): add 足された / del なくなった / img 画像の差し替え / redraw 囲み・図形の作り替え(形・大きさ・位置) / color 色の変化 / move 移動
import sys, os, json, random
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image

out = sys.argv[1] if len(sys.argv) > 1 else 'testdata/lookkind'
os.makedirs(out, exist_ok=True)
rnd = random.Random(20271201)

def photo(seed, w=160, h=120):
    #   写真のような画像(なめらかな色の変化に細かいざらつき。架空)
    r = random.Random(seed); im = Image.new('RGB', (w, h)); px = im.load()
    a, b, c = [r.randint(40, 215) for _ in range(3)], [r.uniform(-1, 1) for _ in range(3)], [r.uniform(-1, 1) for _ in range(3)]
    for y in range(h):
        for x in range(w):
            px[x, y] = tuple(max(0, min(255, int(a[k] + 60 * b[k] * x / w + 60 * c[k] * y / h + r.randint(-18, 18)))) for k in range(3))
    path = os.path.join(out, f'_photo{seed}.png'); im.save(path); return path

W, H = 842, 1190                     # A3縦(pt)
CW, CH, GX, GY = 150, 130, 45, 45    # ます目の大きさと間
BGS = ['white', 'flat', 'grad', 'photo']
CHANGES = [
    ('add_shape', 'add'), ('del_shape', 'del'), ('add_line', 'add'), ('del_line', 'del'),
    ('img_swap', 'img'), ('img_resize', 'img'), ('shape_resize', 'redraw'), ('frame_rework', 'redraw'),
    ('shape_recolor', 'color'),
]
cells, gt = [], []
for ci, (ch, want) in enumerate(CHANGES):
    for bi, bg in enumerate(BGS):
        if bg == 'photo' and ch in ('img_swap', 'img_resize'): continue   # 写真の上の写真の差し替えは組まない(見分けの対象外)
        cells.append((ch, want, bg))
cols, rows = 4, 6                   # 1ページに 4×6 のます目(足りなければ次のページ)
def page_of(i): return i // (cols * rows)
def cell_xy(i): j = i % (cols * rows); return 40 + (j % cols) * (CW + GX), H - 60 - (j // cols + 1) * (CH + GY)
#   地の色の変化(背景そのものの色を変える)と、移動は、別のます目に置く
EXTRA = [('bg_recolor_flat', 'color', 'flat'), ('bg_recolor_grad', 'color', 'grad'), ('block_move', 'move', 'white')]
#   色が変わった面の上で、ほかの物も変わる所(面の違う画素が、上の物の違いとつながって1つの塊になる。正解は、いちばん多い面の色の変化):
#     panel_recolor_mix  グラデーションのパネルの色が変わり、その上の小さな写真の差し替えと、白い札の追加が同時に起きる
#     panel_recolor_band 平らなパネルの色が変わり、その上に見出しの帯が足される
EXTRA += [('panel_recolor_mix', 'color', 'white'), ('panel_recolor_band', 'color', 'white')]
cells += [(ch, want, bg) for ch, want, bg in EXTRA]

def draw(c, ver, pg):
    for i, (ch, want, bg) in enumerate(cells):
        if page_of(i) != pg: continue
        x, y = cell_xy(i)
        # 背景
        if bg == 'flat' or ch == 'bg_recolor_flat':
            col = (0.85, 0.92, 0.97) if not (ch == 'bg_recolor_flat' and ver == 'new') else (0.97, 0.93, 0.80)
            c.setFillColorRGB(*col); c.rect(x, y, CW, CH, stroke=0, fill=1)
        elif bg == 'grad' or ch == 'bg_recolor_grad':
            c1, c2 = ((0.55, 0.75, 0.95), (0.95, 0.97, 1.0)) if not (ch == 'bg_recolor_grad' and ver == 'new') else ((0.97, 0.85, 0.40), (1.0, 0.98, 0.90))
            p = c.beginPath(); p.rect(x, y, CW, CH); c.saveState(); c.clipPath(p, stroke=0, fill=0)
            c.linearGradient(x, y, x + CW, y + CH, (c1, c2), extend=False); c.restoreState()
        elif bg == 'photo':
            c.drawImage(ImageReader(photo(1000 + i)), x, y, CW, CH)
        cx, cy = x + CW / 2, y + CH / 2
        c.setLineWidth(1.5)
        if ch == 'add_shape' and ver == 'new': c.setFillColorRGB(0.85, 0.2, 0.25); c.circle(cx, cy, 22, stroke=0, fill=1)
        if ch == 'del_shape' and ver == 'old': c.setFillColorRGB(0.2, 0.55, 0.3); c.rect(cx - 25, cy - 18, 50, 36, stroke=0, fill=1)
        if ch == 'add_line' and ver == 'new': c.setStrokeColorRGB(0.1, 0.1, 0.1); c.line(x + 15, cy, x + CW - 15, cy)
        if ch == 'del_line' and ver == 'old': c.setStrokeColorRGB(0.1, 0.1, 0.1); c.line(cx, y + 15, cx, y + CH - 15)
        if ch == 'img_swap': c.drawImage(ImageReader(photo(10 + i if ver == 'old' else 500 + i, 120, 90)), cx - 50, cy - 38, 100, 76)
        if ch == 'img_resize':
            if ver == 'old': c.drawImage(ImageReader(photo(20 + i, 120, 90)), cx - 40, cy - 30, 80, 60)
            else: c.drawImage(ImageReader(photo(700 + i, 120, 90)), cx - 60, cy - 45, 120, 90)
        if ch == 'shape_resize':
            c.setFillColorRGB(0.25, 0.45, 0.8); hh = 40 if ver == 'old' else 70; c.rect(cx - 12, y + 20, 24, hh, stroke=0, fill=1)
        if ch == 'frame_rework':
            c.setStrokeColorRGB(0.8, 0.3, 0.1)
            if ver == 'old': c.rect(cx - 45, cy - 30, 90, 60, stroke=1, fill=0)
            else: c.roundRect(cx - 55, cy - 38, 110, 76, 18, stroke=1, fill=0)
        if ch == 'shape_recolor':
            c.setFillColorRGB(*((0.3, 0.6, 0.9) if ver == 'old' else (0.95, 0.55, 0.15))); c.rect(cx - 30, cy - 22, 60, 44, stroke=0, fill=1)
        if ch == 'block_move':
            dx = 0 if ver == 'old' else 30
            c.setFillColorRGB(0.5, 0.3, 0.7); c.rect(x + 20 + dx, cy - 15, 40, 30, stroke=0, fill=1)
        if ch == 'panel_recolor_mix':
            px0, py0, pw, ph = x + 10, y + 10, CW - 20, CH - 20
            g1, g2 = ((0.55, 0.75, 0.95), (0.92, 0.96, 1.0)) if ver == 'old' else ((0.20, 0.42, 0.72), (0.55, 0.75, 0.92))
            p = c.beginPath(); p.rect(px0, py0, pw, ph); c.saveState(); c.clipPath(p, stroke=0, fill=0)
            c.linearGradient(px0, py0, px0 + pw, py0 + ph, (g1, g2), extend=False); c.restoreState()
            c.drawImage(ImageReader(photo((30 if ver == 'old' else 800) + i, 60, 45)), px0 + 6, py0 + ph - 40, 46, 34)   # 小さな写真の差し替え
            if ver == 'new': c.setFillColorRGB(1, 1, 1); c.rect(px0 + pw - 76, py0 + 6, 70, 36, stroke=0, fill=1)   # 白い札を足す
        if ch == 'panel_recolor_band':
            px0, py0, pw, ph = x + 10, y + 10, CW - 20, CH - 20
            c.setFillColorRGB(*((0.85, 0.92, 0.97) if ver == 'old' else (0.62, 0.78, 0.92))); c.rect(px0, py0, pw, ph, stroke=0, fill=1)
            if ver == 'new': c.setFillColorRGB(0.10, 0.25, 0.55); c.rect(px0, py0 + ph - 16, pw, 16, stroke=0, fill=1)   # 見出しの帯を足す
            c.setFillColorRGB(0.15, 0.15, 0.15); c.rect(px0 + 20, py0 + 30, 60, 6, stroke=0, fill=1)   # パネルの上の物(変わらない)
        if ch in ('bg_recolor_flat', 'bg_recolor_grad'):
            c.setFillColorRGB(0.15, 0.15, 0.15); c.rect(cx - 20, cy - 3, 40, 6, stroke=0, fill=1)   # 背景の上の物(変わらない)

for ver in ('old', 'new'):
    c = canvas.Canvas(os.path.join(out, f'{ver}.pdf'), pagesize=(W, H))
    for pg in range(page_of(len(cells) - 1) + 1):
        c.setFont('Helvetica', 9); c.drawString(40, H - 40, f'Look kinds test (fictional) {pg + 1}')
        draw(c, ver, pg); c.showPage()
    c.save()
for i, (ch, want, bg) in enumerate(cells):
    x, y = cell_xy(i)
    #   正解の所: ます目の範囲(成果物の pt。左上が原点)
    gt.append({ 'id': f'K{i + 1}', 'page': page_of(i) + 1, 'change': ch, 'bg': bg, 'want': want, 'box': [x, H - (y + CH), x + CW, H - y] })
here = os.path.dirname(os.path.abspath(__file__))
json.dump({ 'note': 'test/lookkind/make.py で作った old.pdf → new.pdf の、ます目ごとの変化の種類(架空)', 'cells': gt }, open(os.path.join(here, 'gt.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for f in os.listdir(out):
    if f.startswith('_photo'): os.remove(os.path.join(out, f))
print('ます目', len(gt))
