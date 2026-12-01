# 旧版から見た目が変わった所の種類の採点: python3 test/lookkind/evaluate.py test/lookkind/gt.json 結果.json [--detail]
#   ます目ごとに、重なる旧版からの変化の項目(まとめた項目は中の項目も)の種類を見る
#   合う: 正解の種類が付いた項目がある / 違う: 正解と違う種類だけが付いた / 種類なし: 項目はあるが種類を決めていない / 見つけていない: 項目がない
#   合格の基準: 見つけていない 0・違う 0(種類を決められないときは、種類なしのほうがよい)
import json, sys, collections
gt = json.load(open(sys.argv[1], encoding='utf-8'))['cells']; F = json.load(open(sys.argv[2], encoding='utf-8')); detail = '--detail' in sys.argv
K = 72 / 200
ov = lambda a, b: min(a[2], b[2]) > max(a[0], b[0]) and min(a[3], b[3]) > max(a[1], b[1])
def lab(p):
    if p.get('fromOld') == 'move': return 'move'
    if p.get('fromOld') != 'look': return None
    if p.get('sorts'): return p['sorts'][0]['k']
    if p.get('fill'): return 'color'
    return '-'
res = collections.Counter(); bad = []
for g in gt:
    ls = set()
    for f in F:
        if f['page'] != g['page']: continue
        for p in (f.get('parts') or [f]):
            l = lab(p)
            if l and any(ov([v * K for v in b], g['box']) for b in (p.get('pnboxes') or [p['nbox']])): ls.add(l)
    #   移動(move)は、移動として見つけられなかったとき、作り替え(redraw。形・大きさ・位置が変わった)でも合うとする(位置の変化として正しい)
    #   置き換わった(swap)は、画像の差し替え(img)・作り替え(redraw)のどちらとも合うとする(どちらとも決めない名前のため)
    ok = g['want'] in ls or (g['want'] == 'move' and ls & {'redraw', 'swap'}) or (g['want'] in ('img', 'redraw') and 'swap' in ls)
    k = '合う' if ok else '違う' if ls - {'-'} else '種類なし' if ls else '見つけていない'
    res[k] += 1
    if k in ('違う', '見つけていない') or detail: bad.append(f"   {g['id']} {g['change']}（{g['bg']}）正解 {g['want']} ← {sorted(ls)} {'' if k == '合う' else k}")
print(f"見た目の変化の種類 {len(gt)}か所: 合う {res['合う']} / 違う {res['違う']} / 種類なし {res['種類なし']} / 見つけていない {res['見つけていない']}")
for b in bad: print(b)
