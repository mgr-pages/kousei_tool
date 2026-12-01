#!/bin/bash
# 文章の照合の組み方の一覧(test/textvar/make.py)を、3通りの照合の仕方で動かして採点する
#   bash test/textvar/run.sh データのフォルダ 出力フォルダ [変え方 ...]   (データは python3 test/textvar/make.py で作る。データのフォルダは変えない)
#   old: 旧版＋成果物 / marks: 同じレイアウトのPDF原稿(注釈なし)＋成果物 / text: テキストの原稿＋成果物
#   採点は test/inject/evaluate.py(直しの種類ごとに見つけた数・余分な検出)。変え方と照合の仕方ごとの成績のあと、最後の行に
#   「合格 n/全体」(見逃し0・見つけた直しの中身(旧→新)がすべて合う・余分な検出0のもの)と、合格しなかったものを出す
set -u
DATA=$1; OUT=$2; shift 2
cd "$(dirname "$0")/../.."
VS=${*:-$(ls "$DATA")}
jobs=()
for v in $VS; do for D in "$DATA/$v"/v*; do
  O=$OUT/$v/$(basename "$D"); mkdir -p "$O"; cp "$D/truth.json" "$O/"
  jobs+=("OLD=$D/old.pdf node test/run.js - $D/new.pdf $O/old.json > $O/old.log 2>&1")
  jobs+=("node test/run.js $D/old.pdf $D/new.pdf $O/marks.json > $O/marks.log 2>&1")
  jobs+=("node test/run.js $D/genko.txt $D/new.pdf $O/text.json > $O/text.log 2>&1")
done; done
printf '%s\n' "${jobs[@]}" | xargs -P 4 -I{} bash -c '{}'
ok=0; all=0; bad=()
for v in $VS; do for m in old marks text; do
  line=$(python3 test/inject/evaluate.py "$OUT/$v" $m 2>/dev/null | head -1); echo "$v $line"
  all=$((all + 1))
  if echo "$line" | grep -qE '直し ([0-9]+)件中 見つけた \1件（[0-9.]+%）・中身も合う \1件 ' && echo "$line" | grep -q '余分な検出 0件'; then ok=$((ok + 1)); else bad+=("$v $m"); fi
done; done
echo "文章の照合の組み方の一覧: 合格 $ok/$all（見逃し0・中身も合う・余分な検出0）${bad:+ ｜ 不合格: ${bad[*]}}"
