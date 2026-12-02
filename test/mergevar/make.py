# 差し込み印刷の組み方の一覧(自動テストの合格の基準。会社・人・住所などはすべて架空): 名刺(test/merge/make.py)の字の書き方・並べ方を変える
#   python3 test/mergevar/make.py 出力フォルダ [種の数(既定 3)] [最初の種(既定 1)] [変え方 ...]
#   出力フォルダ/変え方/v{種}/ に meishi.xlsx(原稿)・seika.pdf(誤りを4か所入れた成果物)・truth.json。変え方ごとに clean/ に誤りのない成果物
#   採点は test/merge/evaluate.py(見つけた誤りと余分な検出)
#   変え方(見た目は同じで、PDFの中の書き方だけを変えるもの):
#     base      test/merge/make.py と同じ
#     char      1字ずつ、位置を決めて書く
#     chunk     1行を2〜5字ずつに分けて書く
#     space     chunk と同じで、まとまりの切れ目ごとに幅のない空白だけの文字列を置く
#     shuffle   ページの中で書く順をばらばらにする(行ごと)
#     charshuf  1字ずつ書き、書く順をばらばらにする
#   変え方(並べ方を変えるもの):
#     reverse   ページの順を、表の行の順と逆にする(人ごとの表裏はそのまま)
import sys, os, json, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'merge'))
import make as M
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics

ALL = ['base', 'char', 'chunk', 'space', 'shuffle', 'charshuf', 'reverse']

class Rec:
    """beginText の代わり: 書く文字列・書体・字の間を覚える"""
    def __init__(self, x, y): self.x, self.y, self.f, self.cs, self.s = x, y, None, 0, ''
    def setFont(self, f, s, leading=None): self.f = (f, s)
    def setCharSpace(self, v): self.cs = v
    def textOut(self, s): self.s += s

def VarCanvas(var, rnd):
    class C(canvas.Canvas):
        def __init__(self, *a, **k): super().__init__(*a, **k); self._ops = []; self._fnt = None
        def setFont(self, f, s, leading=None): self._fnt = (f, s); super().setFont(f, s)
        def drawString(self, x, y, s, *a, **k): self._ops.append((self._fnt, x, y, s, 0))
        def beginText(self, x=0, y=0): return Rec(x, y)
        def drawText(self, t):
            if isinstance(t, Rec): self._ops.append((t.f, t.x, t.y, t.s, t.cs))
            else: super().drawText(t)
        def showPage(self):
            runs = []
            for (f, sz), x, y, s, cs in self._ops:
                adv = lambda u: pdfmetrics.stringWidth(u, f, sz) + cs * len(u)
                if var in ('char', 'charshuf'): runs += [(f, sz, x + adv(s[:i]), y, ch, cs, False) for i, ch in enumerate(s)]
                elif var in ('chunk', 'space'):
                    i = 0
                    while i < len(s):
                        n = rnd.randint(2, 5); runs.append((f, sz, x + adv(s[:i]), y, s[i:i + n], cs, False))
                        if var == 'space' and i + n < len(s): runs.append((f, 0.01, x + adv(s[:i + n]), y, ' ', 0, True))
                        i += n
                else: runs.append((f, sz, x, y, s, cs, False))
            if var in ('shuffle', 'charshuf'): rnd.shuffle(runs)
            for f, sz, x, y, s, cs, _ in runs:
                t = super().beginText(x, y); t.setFont(f, sz)
                t.setCharSpace(cs)   # 字間は文字列ごとに決め直す(前の文字列の字間が残らないように)
                t.textOut(s); super().drawText(t)
            self._ops = []; super().showPage()
    return C

def make(var, seed, out, clean=False):
    os.makedirs(out, exist_ok=True)
    M.book(os.path.join(out, 'meishi.xlsx'))
    rnd = random.Random(5000 + seed)
    if var == 'reverse': M.CARDS = list(reversed([0, 1, 2, 3, 4, 5]))
    else: M.CARDS = [0, 1, 2, 3, 4, 5]
    orig = M.canvas.Canvas
    M.canvas.Canvas = VarCanvas('base' if var == 'reverse' else var, rnd)
    try: e = M.cards(os.path.join(out, 'seika.pdf'), None if clean else random.Random(seed), 0 if clean else 4)
    finally: M.canvas.Canvas = orig
    json.dump(dict(seed=seed, variant=var, edits=e or []), open(os.path.join(out, 'truth.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

if __name__ == '__main__':
    out = sys.argv[1]; n = int(sys.argv[2]) if len(sys.argv) > 2 else 3; s0 = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    vs = sys.argv[4:] or ALL
    for var in vs:
        make(var, 0, f'{out}/{var}/clean', clean=True)
        for seed in range(s0, s0 + n): make(var, seed, f'{out}/{var}/v{seed}')
    print('変え方', len(vs), '× 種', n)
