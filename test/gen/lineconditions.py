"""python3 test/gen/lineconditions.py out/lines20.jsonl"""
import io
import json
import runpy
import sys
from collections import Counter, defaultdict
from contextlib import redirect_stdout
from pathlib import Path

# readsum.py は起動時に同じ入力を集計する。読みの正誤判定だけを再利用する。
with redirect_stdout(io.StringIO()):
    correct = runpy.run_path(str(Path(__file__).with_name("readsum.py")))["correct"]

groups = defaultdict(lambda: defaultdict(Counter))
positions = Counter()
with open(sys.argv[1], encoding="utf-8") as source:
    for line in source:
        page = json.loads(line)
        scan = page["scan"]
        for row in page["rows"]:
            changed = row["changed"]
            counts = Counter({(changed, row["status"]): 1})
            for read in row.get("readings") or []:
                if not read["ok"]:
                    counts[changed, "unread"] += 1
                elif changed and correct(row["before"], row["after"], read):
                    counts["correct"] += 1
                else:
                    counts["wrong"] += 1
            for name, value in [
                ("種類", row["type"]), ("赤字による隠れ", "あり" if row["hidden"] else "なし"),
                ("解像度（dpi）", scan["dpi"]), ("JPEG品質", scan["quality"]),
                ("傾きの絶対値（度）", abs(scan["angle"])), ("用紙", page["paper"]),
                ("字の大きさ", row["size"]),
            ]:
                groups[name][value].update(counts)
            if changed and row["status"] == "different":
                a, b = row["target"]
                target = set(range(a, b))
                found = {i for x, y in row["ranges"] for i in range(x, y)}
                if not target:
                    positions["正解が空"] += 1
                else:
                    positions["全体を含む"] += target <= found
                    positions["完全一致"] += target == found
                    positions["範囲外を含む"] += bool(found - target)
                    positions["範囲外の字数"] += len(found - target)

print("位置の補足", dict(positions), file=sys.stderr)
for name, values in groups.items():
    print(f"\n### {name}\n")
    print("| 条件 | 不変・同 | 不変・違 | 不変・不明 | 変更・同 | 変更・違 | 変更・不明 | 正読 | 誤読 | 不読（変更） | 不読（不変） |")
    print("|---|" + "---:|" * 10)
    for value, counts in sorted(values.items()):
        data = [counts[ch, st] for ch in (False, True) for st in ("same", "different", "unknown")]
        data += [counts["correct"], counts["wrong"], counts[True, "unread"], counts[False, "unread"]]
        label = f"{value:.4f}" if isinstance(value, float) else value
        print("| " + " | ".join(map(str, [label, *data])) + " |")
