"""python3 test/gen/partsum.py out/parts.jsonl"""
import json
import sys
from pathlib import Path
from statistics import mean

pages = {}
for file in sys.argv[1:]:
    for line in Path(file).read_text().splitlines():
        d = json.loads(line)
        assert d['id'] not in pages
        pages[d['id']] = d
assert set(pages) == {*range(1, 21), *range(141, 221), *(f's{i}' for i in range(1, 9))}


def inside(box, rect):
    x, y, z, b = box
    l, t, r, u = rect
    return l <= (x+z)*.18 < r and t <= (y+b)*.18 < u


def similar(d, truth):
    # 生成器の行・セルをPDFの字順に戻し、置換位置を添字で取る。正解の output は使わない。
    for e in truth['changes']:
        if e['kind'] != 'similar' or e['followed'] is False:
            continue
        b = truth['blocks'][e['block']]
        i, col = e['newIndex'], e['col']
        boxes = b['newBoxes'][i]
        if b['kind'] != '文章':
            boxes = [boxes[col]]
        indices = []
        for rect in boxes:
            row = [j for j, (_, box) in enumerate(d['letters']) if inside(box, rect)]
            indices.extend(sorted(row, key=lambda j: d['letters'][j][1][0]))
        text = ''.join(d['letters'][j][0] for j in indices)
        assert text == b['new'][i][col], (d['id'], text, b['new'][i][col])
        j = indices[e['offset']]
        assert d['letters'][j][0] == e['after']
        yield f"{d['id']}/{e['id']}", j


def quantile(seq, p):
    a = sorted(seq)
    x = (len(a)-1)*p/100
    i = int(x)
    return a[i]+(a[min(i+1, len(a)-1)]-a[i])*(x-i)


def values(d, i):
    return [x for a in (d['low'], d['high'] or d['low']) for x in a['chars'][i][:2]]


def fmt(x):
    return '—' if x is None else f'{x:.3f}'


def row(*cols):
    print('|'+'|'.join(map(str, cols))+'|')


def table(*cols):
    print()
    row(*cols)
    row('---', *['---:']*(len(cols)-1))


same, sim, u7 = [], {}, {}
squares, timings = [[], []], [[], []]
for seed, d in pages.items():
    assert bool(d['high']) == (d['dpi'] > 200)
    for k, a in enumerate((d['low'], d['high'] or d['low'])):
        assert len(a['chars']) == len(d['letters'])
        if isinstance(seed, int):
            squares[k].extend(a['squares'])
            timings[k].append(a['ms'])
    if isinstance(seed, str):
        # 試験一式3頁の対象字は各頁に1字。
        j, = [i for i, (c, _) in enumerate(d['letters']) if c == '温']
        u7[seed] = values(d, j)
        continue
    group = 'a' if seed <= 20 else 'b' if seed <= 180 else 'c'
    t = json.loads(Path(f'out/c3/{group}/s{seed}/truth.json').read_text())
    assert t['seed'] == seed
    boxes = [e['output'] for e in t['changes']]
    for j, (_, box) in enumerate(d['letters']):
        if not any(inside(box, r) for r in boxes):
            same.append(values(d, j))
    for key, j in similar(d, t):
        sim[key] = values(d, j)
assert len(sim) == 14
print('元解像度で再比較した生成頁数', sum(bool(d['high']) for i,d in pages.items() if isinstance(i,int)))
names = ['200 far', '200 farPart', '元 far', '元 farPart']
probs = [50, 90, 95, 99, 99.5, 99.9]
table('対象', '件数', *(f'{p}%' for p in probs))
limits = []
for label, data in [('不変', same), ('類似', sim.values()), ('U7', u7.values())]:
    for name, col in zip(names, zip(*data)):
        a = [v for v in col if v is not None]
        if label == '不変':
            limits.append(quantile(a, 99.9))
        row(label+' '+name, len(a), *(fmt(quantile(a,p)) for p in probs))
for name, a in zip(['200 行の正方形', '元 行の正方形'], squares):
    row(name, len(a), *(fmt(quantile(a,p)) for p in probs))
table('物差し', '超過/測定可能', '割合', '測定不能')
for name, limit, col in zip(names, limits, zip(*sim.values())):
    a = [v for v in col if v is not None]
    n = sum(v > limit for v in a)
    row(name, f'{n}/{len(a)}', f'{n/len(a):.1%}', len(col)-len(a))
table('種/正解・紙', *names)
for key, vs in sorted(sim.items())+sorted(u7.items()):
    row(key, *map(fmt, vs))
table('秒/頁', '平均', *(f'{p}%' for p in probs))
for name, times in zip(['200', '元'], timings):
    for desc, seq in [('far', [a for a,b in times]), ('farPart追加分', [b for a,b in times]),
                      ('合計', [a+b for a,b in times])]:
        row(name+' '+desc, *(f'{x/1000:.5f}' for x in [mean(seq)]+[quantile(seq,p) for p in probs]))
paired = [v for v in sim.values() if None not in v]
table('両解像度で測れた字', '超過/件数', '割合')
for name, limit, col in zip(names, limits, zip(*paired)):
    n = sum(v > limit for v in col)
    row(name, f'{n}/{len(col)}', f'{n/len(col):.1%}')
