"""scan 専用入力に far.cjs と観測を併用。引数は入力、check の JSON、各頁の行観測、far 観測。"""
import json
import sys
from pathlib import Path

folder, scores, observations, far = map(Path, sys.argv[1:])
pages = json.loads(scores.read_text())['pages']
verified = iter(map(json.loads, far.read_text().splitlines()))
changes = []


def overlap(box, truth):
    if not box or not truth:
        return False
    x, y, z, b = [v * .36 for v in box]
    l, t, r, bottom = truth
    return max(x, l) < min(z, r) and max(y, t) < min(b, bottom)


for page, row in zip(pages, observations.read_text().splitlines(), strict=True):
    assert page['mode'] == 'scan'
    if not json.loads(row)['lines']:
        continue
    seed = page['seed']
    truth = json.loads((folder / f's{seed}/truth.json').read_text())
    assert seed == truth['seed']
    data = next(verified)
    for ids, (new, old) in zip(data['changes'], data['boxes'], strict=True):
        hit = any(not e['cause'] and (overlap(new, e['output']) or overlap(old, e['pdf']))
                  for e in truth['changes'])
        changes.append((hit, [data['values'][i] for i in ids]))
assert next(verified, None) is None
print('決まり1で捨てた変化は%d件、うち正解と重なるものは%d件。' %
      (len(changes), sum(hit for hit, _ in changes)))
print('\n|F|取り戻す|増える余分|捨てたままの正解|重み付き合計|\n|---:|---:|---:|---:|---:|')
costs = []
for f in (3, 3.5, 4, 4.5, 5, 6):
    recovered = extra = missed = 0
    for hit, chars in changes:
        keep = any(hidden or negative or value is None or value > f
                   for _, value, hidden, negative in chars)
        recovered += hit and keep
        extra += not hit and keep
        missed += hit and not keep
    cost = 10 * missed + extra
    costs.append((cost, f))
    print(f'|{f}|{recovered}|{extra}|{missed}|{cost}|')
print(f'\n最小値（同点は小さい方）から F = {min(costs)[1]} を採用。')
