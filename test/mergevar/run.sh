#!/bin/bash
# 差し込み印刷の組み方の一覧(test/mergevar/make.py)を照合して採点する: bash test/mergevar/run.sh データのフォルダ 出力フォルダ [変え方 ...]
#   変え方ごとに、誤りのない成果物(clean)と、誤りを4か所入れた成果物(v{種})を照合する(データのフォルダは変えない)。採点は test/merge/evaluate.py
#   最後の行に「合格 n/全体」(誤りのない成果物で合格し、誤りをすべて見つけ、余分な検出0のもの)と、合格しなかったものを出す
set -u
DATA=$1; OUT=$2; shift 2
cd "$(dirname "$0")/../.."
VS=${*:-$(ls "$DATA")}
jobs=()
for v in $VS; do for D in "$DATA/$v"/clean "$DATA/$v"/v*; do
  O=$OUT/$v/$(basename "$D"); mkdir -p "$O"; cp "$D/truth.json" "$O/"
  jobs+=("node test/run.js $D/meishi.xlsx $D/seika.pdf $O/seika.json > $O/seika.log 2>&1")
done; done
printf '%s\n' "${jobs[@]}" | xargs -P 4 -I{} bash -c '{}'
ok=0; all=0; bad=()
for v in $VS; do
  c=$(python3 test/merge/evaluate.py --clean "$OUT/$v/clean/seika.json" | head -1); e=$(python3 test/merge/evaluate.py "$OUT/$v" | head -1)
  echo "$v 誤りなし: $c ｜ $e"
  all=$((all + 1))
  if echo "$c" | grep -q '^合格' && echo "$e" | grep -qE '誤り ([0-9]+)件中 見つけた \1件' && echo "$e" | grep -q '余分な検出 0件'; then ok=$((ok + 1)); else bad+=("$v"); fi
done
echo "差し込み印刷の組み方の一覧: 合格 $ok/$all（誤りのない成果物で合格・見逃し0・余分な検出0）${bad:+ ｜ 不合格: ${bad[*]}}"
