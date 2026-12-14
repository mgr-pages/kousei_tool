#!/bin/bash
# 自動テスト一式: テストキットの修正後ダミー原稿と、模擬の赤字原稿(紙のスキャン8通り・注釈PDF1通り)をブラウザ版で照合し、正解表で採点する
#   あわせて、レイアウトが違う原稿(ラフ)と成果物の模擬データ(testdata/content)を照合し、test/content/gt.json で採点する
#   データファイルの原稿(Excel・Word など)の模擬データ(testdata/office)も照合し、test/office/gt.json で採点する
#   成果物だけで見るチェックは、testdata/jcheck を照合し、test/jcheck/gt.json で採点する(価格・計算・番号のチェックは testdata/jcheck2 と test/jcheck2/gt.json)
#   商品マスタ(Excel)の一部の列を載せたカタログと、ページの端の切れ端は、testdata/records を照合し、test/records/gt.json で採点する
#   品番の索引(品番と掲載ページを多段に並べたもの)と元の表は、testdata/index を照合し、test/index/gt.json・gt_err.json で採点する。
#   索引・価格表の組み方の一覧(testdata/index/variants。17通り)は、test/index/evaluate_variants.py で採点する
#   数字の違い(1件ずつ・数字全体で出るか)と仕上がりの外のページ情報は、testdata/numtrim を照合し、test/numtrim/gt.json で採点する
#   赤い文字で指示を書き込んだPDF原稿(注釈でないもの)は、testdata/redtext を照合し、test/redtext/evaluate.py で採点する
#   差し込み印刷(名刺・社員証)は、testdata/merge を照合し、test/merge/evaluate.py で採点する
#   紙の赤字原稿＋旧版＋成果物は testdata/scan3 と test/scan3/evaluate.py、文法・話し言葉は testdata/jcheck3 と test/jcheck3/gt.json で採点する
#   コメント(マーカー・付箋と返信)で指示を入れたPDF原稿は、testdata/annot2 を照合し、test/annot2/evaluate.py で採点する
#   旧版から動かしただけの所(1か所1件の「移動した所」)は、testdata/move を照合し、test/move/evaluate.py で採点する
#   旧版から見た目が変わった所の種類は、testdata/lookkind を照合し、test/lookkind/evaluate.py で採点する
#   文章の照合・差し込み印刷の組み方の一覧(PDFの中の字の書き方・並べ方と、一部は組み方を変えたもの)は、testdata/textvar・testdata/mergevar を照合し、
#   test/textvar/run.sh・test/mergevar/run.sh で採点する
#   注釈PDFの組み方の一覧(test/annotvar)は、指示の判定・余分な項目・表示の位置合わせを採点する
#   性質の試験(正解を決めなくても成り立つはずのこと。test/props/check.py): 同じPDFを原稿と成果物・旧版と成果物に入れたら照合の項目は0件、
#   注釈で指示した原稿と直していない成果物では変化の項目は0件、注釈の数＝結果に指示として出た数。あわせて、架空のPDFに誤りを無作為に
#   入れる試験(test/realcheck)の成績を出す
#   bash test/suite.sh テストデータのフォルダ 正解表(gt.json) 採点スクリプト(evaluate.py) 出力フォルダ
set -u
# Node だけで動作する回帰試験。ブラウザを使う一式からも同じ試験を呼ぶ。
node_regressions() {
  regressions=(
    test/annotvar/boundaries.cjs test/annotvar/scale.cjs
    test/annotvar/image-operators.cjs test/coverage/check.cjs
    test/mergevar/occurrences.cjs test/textvar/lines.cjs
    test/echeck/dictionary.cjs test/echeck/dates.cjs test/jcheck/dates.cjs test/jcheck/trim-slug.cjs
    test/result/parts.cjs test/result/frames.cjs test/wide-scan/check.cjs test/table-scan/check.cjs
  )
  stage_b_ok=0
  for script in "${regressions[@]}"; do
    if output=$(node "$script" 2>&1); then
      stage_b_ok=$((stage_b_ok + 1))
    else
      printf '%s\n%s\n' "$script" "$output" >&2
    fi
  done
  printf '回帰試験: %s/%s OK\n' "$stage_b_ok" "${#regressions[@]}"
  if [ "$stage_b_ok" -ne "${#regressions[@]}" ]; then return 1; fi
}
scan_matrix() (
  fixture_dir=$(mktemp -d) || exit 1
  trap 'rm -r -- "$fixture_dir"' EXIT
  python3 test/scan-matrix/make.py "$fixture_dir" &&
    node test/scan-matrix/check.cjs "$fixture_dir" "$@"
)
# 同じ成果物に対する画質・紙寸法・組み変更の個別測定。
if [ "${1:-}" = --scan-matrix ]; then
  cd "$(dirname "$0")/.." || exit 1
  shift
  scan_matrix "$@"
  exit $?
fi
if [ "${1:-}" = --node ]; then
  cd "$(dirname "$0")/.." || exit 1
  node_regressions && node test/timeest/check.cjs
  exit $?
fi
DATA=$1; GT=$2; EVAL=$3; OUT=$4
cd "$(dirname "$0")/.." && mkdir -p "$OUT"
run() { node test/run.js "$1" "$2" "$OUT/$3.json" > "$OUT/$3.log" 2>&1; }
# ログの最後の行の先頭 n 文字(cut -c はバイトで数えるため、日本語の途中で切れる)
head1() { tail -1 "$1" | python3 -c "import sys; print(sys.stdin.read()[:$2].rstrip())"; }
# 紙は4つずつ同時に動かす(1つの照合はほぼ1コアしか使わないため)
for batch in "1 2 3 4" "5 6 7 8"; do
  for s in $batch; do run "$DATA/s$s/T1_scan.pdf" "$DATA/new.pdf" paper_s$s & done
  wait
done
S=$DATA/split
# 複数ファイル: 分割したPDFをばらばらの順で渡す(画面と同じく名前の順に並ぶ)。1ファイルのとき(s1・注釈)と同じ結果になるか
run "$DATA/T1_digital.pdf" "$DATA/new.pdf" digital &
run "$S/scan-2.pdf,$S/scan-1.pdf" "$S/new-b.pdf,$S/new-a.pdf" split_scan &
run "$S/digital-2.pdf,$S/digital-1.pdf" "$S/new-a.pdf,$S/new-b.pdf" split_digital &
# レイアウトが違う原稿(ラフ)と成果物(見開き): ページの対応と内容の照合(test/content/make.py で作った模擬データ)
run "$DATA/content/rough.pdf" "$DATA/content/final.pdf" content &
#   旧版(任意)も渡したとき: 原稿のない部分の旧版からの変化・前回のまま・旧版のまま(直っていない)の見分け
OLD="$DATA/content/old.pdf" run "$DATA/content/rough.pdf" "$DATA/content/final.pdf" content_old &
# データファイルの原稿(Excel・Word・PowerPoint・テキスト・CSV)と成果物PDF(test/office/make.py で作った模擬データ)
O=$DATA/office
run "$O/1_price.xlsx,$O/2_notice.docx,$O/3_set.pptx,$O/4_contact.txt,$O/5_shops.csv" "$O/final.pdf" office &
#   確認が厳しくなりやすい場合(test/office/variants.py): 「¥1,280」×「1,280円」、商品マスターの一部だけを載せた表
run "$O/variant_yen.xlsx" "$O/final.pdf" office_yen &
run "$O/variant_master.xlsx" "$O/final.pdf" office_master &
# 成果物だけで見るチェック(test/jcheck/make.py で作った模擬データ)
run "$DATA/jcheck/genko.txt" "$DATA/jcheck/seika.pdf" jcheck &
#   原稿なし(成果物だけ)でも同じ項目が出るか
run - "$DATA/jcheck/seika.pdf" jcheck_only &
#   価格・計算・番号のチェック(同じ品番の価格の食い違い・税込と税抜の計算・注記番号・丸数字の番号。test/jcheck2/make.py で作った模擬データ)
run - "$DATA/jcheck2/seika.pdf" jcheck2 &
# 書式の指示(太字・大きさ・色)を注釈で入れた原稿と成果物(test/layout/make.py で作った模擬データ)
run "$DATA/layout/genko.pdf" "$DATA/layout/seika.pdf" layout &
wait
# 一部の文字だけをアウトライン化した成果物と、注釈のない(スキャンでない)PDFの原稿(test/outline/make.py で作った模擬データ)
run "$DATA/outline/genko.pdf" "$DATA/outline/seika.pdf" outline_same &
run "$DATA/outline/genko.pdf" "$DATA/outline/seika_ng.pdf" outline_ng &
run "$DATA/outline/genko.pdf" "$DATA/outline/old.pdf" outline_plain &
#   レイアウトが違う原稿(テキスト)・旧版だけ(原稿なし)のとき: 文字データのない所を OCR で読んで照合する
run "$DATA/outline/genko.txt" "$DATA/outline/seika.pdf" outline_text_same &
run "$DATA/outline/genko.txt" "$DATA/outline/seika_ng.pdf" outline_text_ng &
OLD="$DATA/outline/old.pdf" run - "$DATA/outline/seika_ng.pdf" outline_old_ng &
#   旧版も成果物もアウトライン化した所の違い(文字データがどちらにもないので、その所を描いて見た目で比べる)
OLD="$DATA/outline/seika.pdf" run - "$DATA/outline/seika_ng.pdf" outline_old_shape &
#   小さな字(8pt・6pt)をアウトライン化した旧版と成果物: 数字を1字ずつ変えたもの・字を 0.06pt ずらしただけのもの(test/outline/make_small.py)
OLD="$DATA/outline/small.pdf" run - "$DATA/outline/small_ng.pdf" outline_old_small &
OLD="$DATA/outline/small.pdf" run - "$DATA/outline/small_shift.pdf" outline_old_small_shift &
# グラフを含むデータファイルの原稿(Excel・PowerPoint・Word)と、グラフを載せた成果物(test/charts/make.py で作った模擬データ)
run "$DATA/charts/chart.xlsx,$DATA/charts/chart.pptx,$DATA/charts/chart.docx" "$DATA/charts/final.pdf" charts &
# 商品マスタの一部の列を載せたカタログ・ページの端の切れ端(test/records/make.py で作った模擬データ)。ページの辞書を圧縮したPDFでも同じか
run "$DATA/records/master.xlsx" "$DATA/records/catalog.pdf" records &
run "$DATA/records/master.xlsx" "$DATA/records/catalog_objstm.pdf" records_objstm &
#   品番の索引(品番と掲載ページを多段に並べたもの)と、その元の表(test/index/make.py で作った模擬データ)。誤りなし・誤りを入れた表
run "$DATA/index/index.xlsx" "$DATA/index/index.pdf" index_clean &
run "$DATA/index/index_err.xlsx" "$DATA/index/index.pdf" index_err &
wait
# 数字(金額・時刻・日付)の違いと、仕上がり(トンボ)の外のページ情報(test/numtrim/make.py で作った模擬データ)。入れるファイルの組み合わせごとに
N=$DATA/numtrim
run - "$N/new.pdf" numtrim_new &
OLD="$N/old.pdf" run - "$N/new.pdf" numtrim_old &
run "$N/old.pdf" "$N/new.pdf" numtrim_marks &
run "$N/genko.txt" "$N/new.pdf" numtrim_text &
OLD="$N/old.pdf" run "$N/genko.txt" "$N/new.pdf" numtrim_all &
# 赤字を注釈でなく、ページの中身(赤い文字・線)として書き込んだPDF原稿(test/redtext/make.py で作った模擬データ)。直していない成果物・指示どおりに直した成果物
#   差し込み印刷(名刺。データファイルの表の1行が成果物の表・裏の2ページに載るもの。test/merge/make.py で作った模擬データ)。誤りなし・誤りを入れたもの
#   誤りの種類は2組(1字の違い・行の値が抜ける・共通の値の違いなど／字が増える・ほかの人の値・行ごと消えるなど)。2つ目の作り(社員証。表だけ)も
M=$DATA/merge
run "$M/meishi.xlsx" "$M/seika.pdf" merge_clean &
mkdir -p "$OUT/merge_err/v1" "$OUT/merge_err/v2" "$OUT/merge_id_err/v1"
cp "$M/truth_err.json" "$OUT/merge_err/v1/truth.json" && run "$M/meishi.xlsx" "$M/seika_err.pdf" merge_err/v1/seika &
cp "$M/truth_err2.json" "$OUT/merge_err/v2/truth.json" && run "$M/meishi.xlsx" "$M/seika_err2.pdf" merge_err/v2/seika &
run "$M/shain.xlsx" "$M/shain_seika.pdf" merge_id_clean &
cp "$M/shain_truth_err.json" "$OUT/merge_id_err/v1/truth.json" && run "$M/shain.xlsx" "$M/shain_seika_err.pdf" merge_id_err/v1/seika &
#   紙の赤字原稿(旧版を刷ったもの)＋旧版＋成果物(test/scan3/make.py)。文法・話し言葉のチェック(test/jcheck3/make.py)
OLD="$DATA/scan3/old.pdf" run "$DATA/scan3/scan.pdf" "$DATA/scan3/new.pdf" scan3 &
run - "$DATA/jcheck3/seika.pdf" jcheck3 &
#   コメント(マーカー・付箋と返信)で指示を入れたPDF原稿(test/annot2/make.py)
run "$DATA/annot2/genko.pdf" "$DATA/annot2/seika.pdf" annot2 &
R=$DATA/redtext
run "$R/genko.pdf" "$R/base.pdf" redtext_keep &
run "$R/genko.pdf" "$R/applied.pdf" redtext_applied &
wait
# 性質の試験: 同じPDFを原稿と成果物に入れる(same)・旧版と成果物に入れる(oldsame)。デザインの多い架空のチラシとカタログ(test/props/make.py)を含む
mkdir -p "$OUT/props"
PROPS="new.pdf props/design.pdf annot2/seika.pdf content/final.pdf records/catalog.pdf merge/seika.pdf redtext/base.pdf charts/final.pdf"
k=0
for f in $PROPS; do
  n=$(echo "$f" | tr '/.' '__')
  run "$DATA/$f" "$DATA/$f" props/same_$n &
  OLD="$DATA/$f" run - "$DATA/$f" props/oldsame_$n &
  k=$((k + 1)); [ $((k % 3)) -eq 0 ] && wait
done
#   注釈で指示した原稿と、直していない成果物(注釈PDFの模擬データの元の原稿)
run "$DATA/T1_digital.pdf" "$DATA/old.pdf" props/unchanged_digital &
#   旧版から見た目が変わった所(図版・グラフ・ロゴ・アイコン。test/look/gt.json)
OLD="$DATA/old.pdf" run - "$DATA/new.pdf" look_old &
wait
#   文字データのないページ(ページ全体が画像)だけの旧版と成果物・注釈だけの違い(test/imgonly/make.py。採点は test/imgonly/evaluate.py)
I=$DATA/imgonly
OLD="$I/old.pdf" run - "$I/new.pdf" imgonly_old_new &
OLD="$I/new.pdf" run - "$I/old.pdf" imgonly_new_old &
OLD="$I/old.pdf" run - "$I/annot.pdf" imgonly_old_annot &
OLD="$I/annot.pdf" run - "$I/annot.pdf" imgonly_annot_annot &
wait
#   画像だけのPDFを原稿に入れたとき(注釈付き・赤を描き込んだもの): 紙のスキャンとして扱わず、成果物と描画が同じと測って比べるか
run "$I/annot.pdf" "$I/old.pdf" imgonly_mk_annot_old &
run "$I/annot.pdf" "$I/new.pdf" imgonly_mk_annot_new &
run "$I/redflat.pdf" "$I/old.pdf" imgonly_mk_redflat_old &
#   旧版から動かしただけの所(同じページの中で動かしたブロック・旧版の別のページから移したブロック。test/move/make.py。採点は test/move/evaluate.py)
OLD="$DATA/move/old.pdf" run - "$DATA/move/new.pdf" move &
#   旧版から見た目が変わった所の種類(追加・削除・画像の差し替え・作り替え・色の変化を、白地・色の地・グラデーション・写真の上に置いたものと、
#   色が変わったパネルの上でほかの物も変わる所。test/lookkind/make.py。採点は test/lookkind/evaluate.py。違う種類 0 が合格の基準)
OLD="$DATA/lookkind/old.pdf" run - "$DATA/lookkind/new.pdf" lookkind &
wait
#   索引・価格表の組み方の一覧(test/index/variants.py。17通り。品番と値の組み方・値の種類・件数・ページ数を変えたもの。合格の基準)
bash test/index/run_variants.sh "$DATA/index/variants" "$OUT/index_variants"
#   文章の照合の組み方の一覧(test/textvar/make.py。11通りの字の書き方 × 旧版＋成果物・同じレイアウトのPDF原稿・テキストの原稿)と、
#   差し込み印刷の組み方の一覧(test/mergevar/make.py。7通り)。どちらも合格の基準(見逃し0・余分な検出0。文章の照合は、見つけた直しの中身も合うこと)
bash test/textvar/run.sh "$DATA/textvar" "$OUT/textvar" > "$OUT/textvar.txt" 2>&1
bash test/mergevar/run.sh "$DATA/mergevar" "$OUT/mergevar" > "$OUT/mergevar.txt" 2>&1
#   架空のPDFに誤りを無作為に入れる試験(成績を出す。採点は test/realcheck/evaluate.py)
JOBS=4 bash test/realcheck/run.sh "$OUT/realcheck" 1 12 "$DATA/new.pdf" "$DATA/props/design.pdf" > "$OUT/realcheck.txt" 2>&1
for s in 1 2 3 4 5 6 7 8; do
  echo "紙 s$s: $(head1 "$OUT/paper_s$s.log" 60) | $(python3 "$EVAL" "$GT" "$OUT/paper_s$s.json" --csv "$OUT/paper_s$s.csv" | sed -n 1p)"
  python3 "$EVAL" "$GT" "$OUT/paper_s$s.json" | tail -n +2
done
echo "注釈PDF: $(head1 "$OUT/digital.log" 60) | $(python3 "$EVAL" "$GT" "$OUT/digital.json" --digital --csv "$OUT/digital.csv" | sed -n 1p)"
python3 "$EVAL" "$GT" "$OUT/digital.json" --digital | tail -n +2
same() { python3 -c "import json,sys; a,b=(json.load(open(f)) for f in sys.argv[1:3]); print('一致' if a==b else '差あり（%d件と%d件）' % (len(a), len(b)))" "$1" "$2" 2>&1; }
echo "レイアウト違い: $(head1 "$OUT/content.log" 40) | $(python3 test/content/evaluate.py test/content/gt.json "$OUT/content.json" | sed -n 1p)"
python3 test/content/evaluate.py test/content/gt.json "$OUT/content.json" | tail -n +2
echo "レイアウト違い＋旧版: $(head1 "$OUT/content_old.log" 40) | $(python3 test/content/evaluate.py test/content/gt_old.json "$OUT/content_old.json" | sed -n 1p)"
python3 test/content/evaluate.py test/content/gt_old.json "$OUT/content_old.json" | tail -n +2
echo "データ原稿: $(head1 "$OUT/office.log" 40) | $(python3 test/office/evaluate.py test/office/gt.json "$OUT/office.json" | sed -n 1p)"
python3 test/office/evaluate.py test/office/gt.json "$OUT/office.json" | tail -n +2
for k in yen master; do echo "データ原稿（$k）: $(python3 test/office/variants.py check $k "$OUT/office_$k.json")"; done
echo "成果物だけのチェック: $(head1 "$OUT/jcheck.log" 30) | $(python3 test/jcheck/evaluate.py test/jcheck/gt.json "$OUT/jcheck.json" | sed -n 1p)"
python3 test/jcheck/evaluate.py test/jcheck/gt.json "$OUT/jcheck.json" | tail -n +2
echo "成果物だけのチェック（原稿なし）: $(head1 "$OUT/jcheck_only.log" 30) | $(python3 test/jcheck/evaluate.py test/jcheck/gt.json "$OUT/jcheck_only.json" | sed -n 1p)"
python3 test/jcheck/evaluate.py test/jcheck/gt.json "$OUT/jcheck_only.json" | tail -n +2
echo "価格・計算・番号のチェック: $(head1 "$OUT/jcheck2.log" 30) | $(python3 test/jcheck/evaluate.py test/jcheck2/gt.json "$OUT/jcheck2.json" | sed -n 1p)"
python3 test/jcheck/evaluate.py test/jcheck2/gt.json "$OUT/jcheck2.json" | tail -n +2
echo "書式の指示: $(head1 "$OUT/layout.log" 30) | $(python3 test/layout/evaluate.py test/layout/gt.json "$OUT/layout.json" | sed -n 1p)"
python3 test/layout/evaluate.py test/layout/gt.json "$OUT/layout.json" | tail -n +2
for k in same ng plain text_same text_ng old_ng old_shape old_small old_small_shift; do nn=$([ "${k%_ng}" != "$k" ] && [ "$k" != ng ] && echo --need-new); echo "アウトライン（$k）: $(head1 "$OUT/outline_$k.log" 24) | $(python3 test/outline/evaluate.py test/outline/gt.json $k "$OUT/outline_$k.json" $nn | sed -n 1p)"; python3 test/outline/evaluate.py test/outline/gt.json $k "$OUT/outline_$k.json" $nn | tail -n +2; done
echo "グラフ: $(head1 "$OUT/charts.log" 24) | $(python3 test/charts/evaluate.py test/charts/gt.json "$OUT/charts.json" | sed -n 1p)"; python3 test/charts/evaluate.py test/charts/gt.json "$OUT/charts.json" | tail -n +2
echo "複数ファイル（紙）: 1ファイルのときと$(same "$OUT/split_scan.json" "$OUT/paper_s1.json")"
echo "複数ファイル（注釈）: 1ファイルのときと$(same "$OUT/split_digital.json" "$OUT/digital.json")"
echo "表の商品ごとの照合: $(head1 "$OUT/records.log" 30) | $(python3 test/records/evaluate.py test/records/gt.json "$OUT/records.json" | sed -n 1p)"
python3 test/records/evaluate.py test/records/gt.json "$OUT/records.json" | tail -n +2
for k in new old marks text all; do echo "数字とページ情報（$k）: $(head1 "$OUT/numtrim_$k.log" 24) | $(python3 test/numtrim/evaluate.py test/numtrim/gt.json $k "$OUT/numtrim_$k.json" | sed -n 1p)"; python3 test/numtrim/evaluate.py test/numtrim/gt.json $k "$OUT/numtrim_$k.json" | tail -n +2; done
echo "表の商品ごとの照合（圧縮したPDF）: $(python3 test/records/evaluate.py test/records/gt.json "$OUT/records_objstm.json" | sed -n 1p)"
for k in clean err; do g=test/index/gt.json; [ $k = err ] && g=test/index/gt_err.json; echo "品番の索引（$k）: $(head1 "$OUT/index_$k.log" 24) | $(python3 test/records/evaluate.py $g "$OUT/index_$k.json" | sed -n 1p)"; python3 test/records/evaluate.py $g "$OUT/index_$k.json" | tail -n +2; done
python3 test/index/evaluate_variants.py "$DATA/index/variants" "$OUT/index_variants" | sed -n 1p; python3 test/index/evaluate_variants.py "$DATA/index/variants" "$OUT/index_variants" | grep -A5 "不合格"
for k in keep applied; do echo "赤い文字で書き込んだ原稿（$k）: $(head1 "$OUT/redtext_$k.log" 24) | $(python3 test/redtext/evaluate.py $k "$OUT/redtext_$k.json")"; done
echo "差し込み印刷（誤りなし）: $(head1 "$OUT/merge_clean.log" 24) | $(python3 test/merge/evaluate.py --clean "$OUT/merge_clean.json" | sed -n 1p)"
echo "差し込み印刷（誤りを入れたもの2組）: $(head1 "$OUT/merge_err/v1/seika.log" 24) | $(python3 test/merge/evaluate.py "$OUT/merge_err" --detail | sed -n 1p)"
python3 test/merge/evaluate.py "$OUT/merge_err" --detail | grep -E "見逃し|余分"
echo "差し込み印刷・社員証（誤りなし）: $(head1 "$OUT/merge_id_clean.log" 24) | $(python3 test/merge/evaluate.py --clean "$OUT/merge_id_clean.json" | sed -n 1p)"
echo "差し込み印刷・社員証（誤りを入れたもの）: $(head1 "$OUT/merge_id_err/v1/seika.log" 24) | $(python3 test/merge/evaluate.py "$OUT/merge_id_err" --detail | sed -n 1p)"
python3 test/merge/evaluate.py "$OUT/merge_id_err" --detail | grep -E "見逃し|余分"
echo "紙の赤字原稿＋旧版: $(head1 "$OUT/scan3.log" 12) | $(python3 test/scan3/evaluate.py "$DATA/scan3/truth.json" "$OUT/scan3.json" | sed -n 1p)"
python3 test/scan3/evaluate.py "$DATA/scan3/truth.json" "$OUT/scan3.json" | tail -n +2
echo "文法・話し言葉のチェック: $(head1 "$OUT/jcheck3.log" 12) | $(python3 test/jcheck/evaluate.py test/jcheck3/gt.json "$OUT/jcheck3.json" | sed -n 1p)"
python3 test/jcheck/evaluate.py test/jcheck3/gt.json "$OUT/jcheck3.json" | tail -n +2
echo "コメントで指示したPDF原稿: $(head1 "$OUT/annot2.log" 12) | $(python3 test/annot2/evaluate.py "$DATA/annot2/truth.json" "$OUT/annot2.json" | sed -n 1p)"
python3 test/annot2/evaluate.py "$DATA/annot2/truth.json" "$OUT/annot2.json" | tail -n +2
echo "旧版から見た目が変わった所: $(head1 "$OUT/look_old.log" 24) | $(python3 test/look/evaluate.py test/look/gt.json "$OUT/look_old.json" | sed -n 1p)"
python3 test/look/evaluate.py test/look/gt.json "$OUT/look_old.json" | tail -n +2
python3 test/imgonly/evaluate.py "$OUT" | tail -1; python3 test/imgonly/evaluate.py "$OUT" | grep NG
python3 test/move/evaluate.py "$OUT/move.json" | tail -1; python3 test/move/evaluate.py "$OUT/move.json" | grep NG
python3 test/lookkind/evaluate.py test/lookkind/gt.json "$OUT/lookkind.json"
tail -1 "$OUT/textvar.txt"; tail -1 "$OUT/mergevar.txt"
echo "性質の試験: $(python3 test/props/check.py same "$OUT"/props/same_*.json "$OUT"/props/oldsame_*.json | sed -n 1p)"
python3 test/props/check.py same "$OUT"/props/same_*.json "$OUT"/props/oldsame_*.json | tail -n +2
python3 test/props/check.py unchanged "$OUT/props/unchanged_digital.json" | sed 's/^/性質の試験: /'
python3 test/props/check.py notes "$DATA/T1_digital.pdf" "$OUT/digital.json" | sed 's/^/性質の試験: /'
python3 test/props/check.py notes "$DATA/annot2/genko.pdf" "$OUT/annot2.json" | sed 's/^/性質の試験: /'
python3 test/props/check.py notes "$DATA/layout/genko.pdf" "$OUT/layout.json" | sed 's/^/性質の試験: /'
echo "誤りの無作為挿入（架空のPDF 2組）:"
sed 's/^/   /' "$OUT/realcheck.txt"

# 注釈PDFの組み方の一覧も合格の基準に入れる。
bash test/annotvar/run.sh "$OUT/annotvar"
annot_status=$?

# 各照合で記録した見込みと実測を比べる(照合のやり直しはしない)。
python3 test/timeest/check.py "$OUT"
time_status=$?

node_regressions || exit $?
scan_matrix --assert > "$OUT/scan_matrix.jsonl" || exit $?
if [ "$annot_status" -ne 0 ]; then exit "$annot_status"; fi
exit "$time_status"
