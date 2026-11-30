# 索引・価格表の組み方の一覧(test/index/variants.py)の採点: python3 test/index/evaluate_variants.py データのフォルダ 結果のフォルダ
#   変え方ごとに、結果のフォルダ/変え方.json を データのフォルダ/変え方/gt_err.json と比べる(test/records/evaluate.py と同じ見方)
#   合格: 入れた誤り5か所をすべて見つけ、余分な検出が0件で、一致した品番の数が正解どおり
#   1行目に「合格 n/全体」、2行目以降に変え方ごとの成績と、不合格の内訳
import json, os, subprocess, sys
data, outd = sys.argv[1], sys.argv[2]
here = os.path.dirname(os.path.abspath(__file__))
ev = os.path.join(here, '..', 'records', 'evaluate.py')
names = sorted(d for d in os.listdir(data) if os.path.isfile(os.path.join(data, d, 'gt_err.json')))
lines, ok = [], 0
for v in names:
    res = os.path.join(outd, v + '.json')
    if not os.path.isfile(res):
        lines.append(f'   {v}: 結果なし'); continue
    r = subprocess.run([sys.executable, ev, os.path.join(data, v, 'gt_err.json'), res], capture_output=True, text=True).stdout.splitlines()
    head = r[0] if r else '(採点できない)'
    passed = len(r) == 1 and '見逃し0件' in head and '余分な検出0件' in head
    ok += passed
    lines.append(f'   {v}: {"合格" if passed else "不合格"} ｜ {head.replace("表の商品ごとの照合・端の文字 ", "")}')
    if not passed: lines += ['      ' + x.strip() for x in r[1:6]]
print(f'索引・価格表の組み方の一覧: 合格 {ok}/{len(names)}')
for l in lines: print(l)
