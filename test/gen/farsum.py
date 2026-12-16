"""python3 test/gen/farsum.py 入力フォルダ 観測.jsonl 照合した種の一覧(カンマ区切り) ..."""
import json
import sys
from pathlib import Path

same, changed, dropped = [], [], []
for folder, data, seeds in zip(*[iter(sys.argv[1:])] * 3, strict=True):
    for seed, row in zip(seeds.split(','), Path(data).read_text().splitlines(), strict=True):
        truth = json.loads((Path(folder) / f's{seed}/truth.json').read_text())
        assert truth['seed'] == int(seed)
        boxes = [e['output'] for e in truth['changes']
                 if not e['cause'] and e['after'] and e['after'] != e['before']]
        page = json.loads(row)
        values = page['values']
        for (x, y, z, b), far, hidden, negative in values:
            if far is None:
                continue
            u, v = (x+z)*.18, (y+b)*.18  # 200dpi の字枠の中心を pt に戻す
            hit = any(l <= u < r and t <= v < bottom for l, t, r, bottom in boxes)
            (changed if hit else same).append(far)
        for ids in page['changes']:
            dropped.append([values[i] for i in ids])


def quantile(a, p):
    k = (len(a)-1)*p/100
    i = int(k)
    return a[i] + (a[min(i+1, len(a)-1)]-a[i])*(k-i)


print('|字|件数|50%|90%|95%|99%|99.5%|99.9%|')
print('|---|---:|---:|---:|---:|---:|---:|---:|')
for name, a in [('不変', same), ('変更', changed)]:
    a.sort()
    print(f'|{name}|{len(a)}|' + ''.join(f'{quantile(a,p):.3f}|' for p in (50,90,95,99,99.5,99.9)))
print(f'\n決まり1で捨てた変化は{len(dropped)}件。うち接触字なしは{dropped.count([])}件。\n')
print('|F 候補|捨てなくなる変化|変更字の far > F|割合|')
print('|---:|---:|---:|---:|')
for f in (3, 4, 5, 6, 9):
    kept = sum(any(hidden or negative or far is None or far > f
                   for _, far, hidden, negative in row) for row in dropped)
    n = sum(x > f for x in changed)
    print(f'|{f}|{kept}|{n}/{len(changed)}|{n/len(changed):.2%}|')
