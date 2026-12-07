#!/usr/bin/env python3
# 同じケースの実測をまとめ、表示に使う上下限を確かめる。
import argparse
from collections import defaultdict
import json
import math
from pathlib import Path
import re
from statistics import median
import sys

MARGIN = 1.5
MARKER = '時間の検証: '
TIMED = re.compile(r'^(.+?):\s+\d+件\s+(\d+(?:\.\d+)?)秒')


def bounds(estimate):
    if isinstance(estimate, dict):
        return estimate.get('lower'), estimate.get('upper')
    return estimate, estimate   # 単一の値を出していた版のログ


def read_cases(path, estimates):
    files = sorted(path.rglob('*.log')) if path.is_dir() else [path]
    for file in files:
        for line in file.read_text(encoding='utf-8', errors='replace').splitlines():
            if line.startswith(MARKER):
                row = json.loads(line[len(MARKER):])
                name = str(file.relative_to(path).with_suffix('')) if path.is_dir() else row['case']
                lower, upper = bounds(row if 'upper' in row else row.get('estimate'))
                yield name, lower, upper, row['measured']
            elif estimates is not None and (m := TIMED.match(line)):
                name, seconds = m.groups()
                yield name, *bounds(estimates.get(name)), float(seconds)


def valid(value):
    return isinstance(value, (int, float)) and math.isfinite(value) and value > 0


def main():
    parser = argparse.ArgumentParser(description='各ケースの上限を実測の遅い方の1.5倍と比べる')
    parser.add_argument('logs', nargs='+', type=Path, help='実行ごとのログファイルまたはフォルダ')
    parser.add_argument('--estimates', type=Path, help='旧形式ログ用の見込み（表示名 → 上下限のJSON）')
    args = parser.parse_args()
    estimates = json.loads(args.estimates.read_text()) if args.estimates else None
    cases = defaultdict(list)
    for path in args.logs:
        run = list(read_cases(path, estimates))
        if not run:
            print(f'{path}: 比べられる記録がない', file=sys.stderr)
            return 1
        seen = set()
        for name, lower, upper, measured in run:
            if name in seen:
                print(f'{path}: 同じケースが複数あります（{name}）', file=sys.stderr)
                return 1
            seen.add(name)
            cases[name].append((lower, upper, measured))

    bad = 0
    ratios = []
    for name, readings in sorted(cases.items()):
        if len(readings) != len(args.logs) or not all(valid(u) and valid(t) for _, u, t in readings):
            print(f'{name}: 上限または実測の記録が不足')
            bad += 1
            continue
        upper = min(u for _, u, _ in readings)
        actual = [t for _, _, t in readings]
        slow = max(actual)
        low = [lo for lo, _, _ in readings if valid(lo)]
        ratio = median(low) / median(actual) if low else None
        if ratio is not None:
            ratios.append(ratio)
        note = f'{median(low):.2f}秒 / 中央の実測 {median(actual):.2f}秒 = {ratio:.3f}倍' if low else '記録なし'
        fail = upper < MARGIN * slow
        bad += fail
        print(f'{name}: 上限 {upper:.2f}秒 / 最長実測 {slow:.2f}秒 = {upper / slow:.3f}倍'
              f'{"（未達）" if fail else ""} / 下限 {note}')
    if ratios:
        print(f'下限 ÷ 実測中央値: 中央値 {median(ratios):.3f}倍 / 最小 {min(ratios):.3f}倍 / 最大 {max(ratios):.3f}倍')
    print(f'照合時間の検証: 上限が最長実測の{MARGIN}倍以上 {len(cases) - bad}/{len(cases)}件（未達・不明 {bad}件）')
    return int(bool(bad))


if __name__ == '__main__':
    sys.exit(main())
