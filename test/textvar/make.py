# 文章の照合の組み方の一覧(自動テストの合格の基準。文言はすべて架空): PDFの中の字の書き方(多くは見た目は同じまま)と、組み方(字間・長体・2段組み)を変える
#   python3 test/textvar/make.py 出力フォルダ [種(seed)の数] [最初の種(既定は1)] [変え方 ...]
#   出力フォルダ/変え方/v{種}/ に old.pdf(旧版・同じレイアウトのPDF原稿)・new.pdf(直しを入れた成果物)・genko.txt(テキストの原稿)・truth.json(入れた直し)
#   直しの入れ方と文言は test/inject/make.py と同じ(14種類を3か所ずつ)。採点は test/inject/evaluate.py
#   変え方(字の書き方。旧版と成果物を同じ書き方にする。mixed だけは旧版と成果物で違う):
#     line       1行を1つの文字列で書く(test/inject と同じ)
#     char       1字ずつ、位置を決めて書く(DTPの書き出しで、字送り・カーニングを調整した所)
#     chunk      1行を2〜6字ずつに分けて、まとまりごとに位置を決めて書く(書体・色を変えた所で分かれる書き出し)
#     shuffle    1行ずつ書くが、ページの中で書く順をばらばらにする(PDFの中の順が読む順と違う)
#     charshuf   1字ずつ書き、書く順をばらばらにする
#     space      chunk と同じで、まとまりの切れ目ごとに、幅のない空白だけの文字列を置く
#     track      字間を空ける(1行を1つの文字列で、字ごとに字の大きさの 0.12 倍を足す)
#     tz         長体をかける(横の大きさ 85%)
#     double     同じ行を 0.3pt ずらして2回書く(太らせるための重ね書き)
#     mixed      旧版は1行ずつ、成果物は1字ずつ書く(別のソフトで書き出し直した版)
#     twocol     段落(1ページ目の前書き・2ページ目の本文)を2段組みにする(1〜3行目を左の段、4〜6行目を右の段。左右の行の基準線はそろえる。
#                字は 8pt)。書く順は、左の段を上から下へ、続けて右の段を上から下へ(段組みのふつうの書き方)
import sys, os, json, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'inject'))
from make import layout, candidates, fill, TYPES, W, H, K
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics

ALL = ['line', 'char', 'chunk', 'shuffle', 'charshuf', 'space', 'track', 'tz', 'double', 'mixed', 'twocol']
TRACK, TZ = 0.12, 85

def edits_of(seed, L):
    """test/inject/make.py の make() と同じ決め方で、直しと直したあとの文を作る"""
    rnd = random.Random(seed)
    edits, used, dels = [], {k: [] for k in range(len(L))}, set()
    for t in TYPES:
        for _ in range(3):
            if t == 'linedel':
                pool = [k for k, l in enumerate(L) if l['kind'] in ('body', 'small') and k not in dels and not used[k]]
                if pool: k = rnd.choice(pool); dels.add(k); edits.append(dict(type=t, line=k, pos=0, n=len(L[k]['s']), before=L[k]['s'], after=''))
                continue
            opts = [(k, c) for k, l in enumerate(L) if k not in dels for c in candidates(t, l['s'], l['kind']) if all(abs(c[0] - p) >= 5 for p in used[k])]
            if not opts: break
            k, (i, n, rep) = rnd.choice(opts)
            s = L[k]['s']
            rep = fill(t, s, i, n, rnd) if rep is None else rep
            edits.append(dict(type=t, line=k, pos=i, n=n, before=s[i:i + n], after=rep)); used[k].append(i)
    news = [l['s'] for l in L]
    for k in range(len(L)):
        for e in sorted([e for e in edits if e['line'] == k and e['type'] != 'linedel'], key=lambda e: -e['pos']):
            news[k] = news[k][:e['pos']] + e['after'] + news[k][e['pos'] + e['n']:]
    return edits, news, dels

def advance(s, f, sz, var):
    """文字列 s の送り幅(字間・長体を入れたもの)"""
    w = pdfmetrics.stringWidth(s, f, sz)
    if var == 'track': return w + TRACK * sz * len(s)
    if var == 'tz': return w * TZ / 100
    return w

def write(path, L, texts, skip, var, rnd):
    """変え方 var で PDF を書く。runs: (ページ, 字体, 大きさ, x, y, 文字列)"""
    c = canvas.Canvas(path, pagesize=(W, H))
    for pg in range(2):
        runs = []
        for k, l in enumerate(L):
            if l['pg'] != pg or k in skip: continue
            s, f, sz, x, y = texts[k], l['font'], l['size'], l['x'], l['y']
            if var in ('char', 'charshuf'):
                for i, ch in enumerate(s): runs.append((f, sz, x + pdfmetrics.stringWidth(s[:i], f, sz), y, ch))
            elif var in ('chunk', 'space'):
                i = 0
                while i < len(s):
                    n = rnd.randint(2, 6); runs.append((f, sz, x + pdfmetrics.stringWidth(s[:i], f, sz), y, s[i:i + n]))
                    if var == 'space' and i + n < len(s): runs.append((f, 0.01, x + pdfmetrics.stringWidth(s[:i + n], f, sz), y, ' '))   # 幅のない空白だけの文字列
                    i += n
            elif var == 'double':
                runs.append((f, sz, x, y, s)); runs.append((f, sz, x + 0.3, y, s))
            else: runs.append((f, sz, x, y, s))
        if var in ('shuffle', 'charshuf'): rnd.shuffle(runs)
        for f, sz, x, y, s in runs:
            t = c.beginText(x, y); t.setFont(f, sz)
            if var == 'track': t.setCharSpace(TRACK * sz)
            if var == 'tz': t.setHorizScale(TZ)
            t.textOut(s); c.drawText(t)
        c.showPage()
    c.save()

def twocol(L):
    """段落(前書き・本文)を2段組みにする: 1〜3行目は左の段(x=40)、4〜6行目は右の段(x=310)で、1〜3行目と同じ高さ。字は 8pt"""
    for para in ('lead', 'body'):
        ks = [k for k, l in enumerate(L) if l['para'] == para]
        ys = [L[k]['y'] for k in ks]
        for t, k in enumerate(ks):
            L[k]['size'] = 8; L[k]['x'] = 40 if t < 3 else 310; L[k]['y'] = ys[t % 3]
    return L

def make(seed, out, var):
    L = layout()
    if var == 'twocol': L = twocol(L)
    edits, news, dels = edits_of(seed, L)
    #   位置(成果物での、直した字の枠): 字間・長体を入れた送り幅で測る
    for e in edits:
        l = L[e['line']]; f, sz = l['font'], l['size']; nv = 'char' if var == 'mixed' else var
        if e['type'] == 'linedel': x0, x1 = l['x'], l['x'] + advance(l['s'], f, sz, nv)
        else:
            sh = sum(len(o['after']) - o['n'] for o in edits if o['line'] == e['line'] and o['type'] != 'linedel' and o['pos'] < e['pos'])
            pre = news[e['line']][:e['pos'] + sh]
            x0 = l['x'] + advance(pre, f, sz, nv); x1 = x0 + max(advance(e['after'], f, sz, nv), 0.0)
            if x1 - x0 < 1: x0, x1 = x0 - 0.5 * sz, x0 + 0.5 * sz
        e.update(page=l['pg'], kind=l['kind'], size=sz, box=[round(x0 * K), round((H - l['y'] - 0.88 * sz) * K), round(x1 * K), round((H - l['y'] + 0.12 * sz) * K)])
    os.makedirs(out, exist_ok=True)
    rnd = random.Random(1000 + seed)
    write(f'{out}/old.pdf', L, [l['s'] for l in L], set(), 'line' if var == 'mixed' else var, rnd)
    write(f'{out}/new.pdf', L, news, dels, 'char' if var == 'mixed' else var, rnd)
    #   テキストの原稿: 段落の行はつなげ、表は行ごとにタブで区切る(test/inject/make.py と同じ)
    lines, para, row = [], None, []
    for l in L:
        if l['kind'] in ('cell', 'price', 'head'):
            row.append(l['s'])
            if len(row) == 4: lines.append('\t'.join(row)); row = []
            para = None; continue
        if l['para'] and l['para'] == para: lines[-1] += l['s']
        else: lines.append(l['s'])
        para = l['para']
    open(f'{out}/genko.txt', 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    json.dump(dict(seed=seed, variant=var, edits=edits), open(f'{out}/truth.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return len(edits)

if __name__ == '__main__':
    out = sys.argv[1]; n = int(sys.argv[2]) if len(sys.argv) > 2 else 2; s0 = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    vs = sys.argv[4:] or ALL
    for var in vs:
        for seed in range(s0, s0 + n): make(seed, f'{out}/{var}/v{seed}', var)
    print('変え方', len(vs), '× 種', n)
