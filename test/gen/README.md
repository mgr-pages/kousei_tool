# 無作為生成試験

リポジトリ直下で実行する。時間がかかるため suite.sh からは呼ばない。開発用の種は 1〜20、141〜180、301〜340 に限る。検証用は別の出力先に分ける。

```sh
npm ci
python3 -m pip install reportlab pymupdf numpy opencv-python-headless
python3 test/gen/make.py out/gen 1 20 --mode both
node test/gen/check.test.cjs
node test/gen/check.cjs out/gen --json out/score.json
node test/gen/check.cjs out/gen --only-totals --json out/totals.json
```

最後の2コマンドはそれぞれ照合を実行する。必要な方だけでよい。Node 22 と Python 3.13 で確認。PDF.js の依存先 @napi-rs/canvas を使う。Debian の fonts-ipafont-gothic が必要。fonts-ipafont-mincho が同じディレクトリ構成で入っていれば明朝も選ぶ。フォントの一覧とライブラリの版を固定すると同じ種で再現できる。

## 生成物

引数は出力先、開始種、個数。既定は both。各 s番号/ の new.pdf が成果物、pdf.pdf が文字入り原稿、scan.pdf が同じ原稿をJPEG化した画像だけのPDF。赤字は描画で、PDF注釈は使わない。scan または pdf を指定すると、同じ種のもう一方の原稿は残さない。指定範囲外の既存フォルダは消さないので、採点対象が混ざらないようにする。

truth.json の blocks は組版順。rows と new は原稿と成果物の行。表の cols は 0 から順に品名・品番・寸法・数量・金額・税込・日付・コード。金額の1.1倍を整数に四捨五入する。文章は段落単位で領域を確保する。列内に収まらない文字は横方向に縮める。

changes の id は1始まり。block、oldIndex、newIndex、col、offset は0始まり。before と after は実際の変更前後、expected は赤字の要求、followed は反映の成否。cause は派生元の id。追加・削除で文字や行がない側には幅または高さ1ptの位置枠を置く。pdf と output は左上原点の pt、scan は画像の画素。各枠は [左, 上, 右, 下]。scan.matrix は原稿を dpi/72 倍した後のアフィン変換。ページの rowsLines と newLines は表の見出しを含む行枠。

## 採点の読み方

check.cjs は直下の s番号/ にある原稿をすべて PC.analyze に渡す。時間はファイルを開いた後の analyze 呼び出しの実測秒。ブラウザ用 Tesseract は起動しない。PDF注釈のない両入力ともこの版の内部種別は scan で、文字データの有無が異なる。

- 通常出力は全体と種類別の集計、条件・直し・ブロック別の集計、ページ別の時間。JSON の summary、table、pages に対応する。pages の edits で正解ごとの指摘種別、details で指摘ごとの対応先と枠を確認できる。
- --only-totals は標準出力とJSONの両方をモード別・種類別の件数に限る。種、位置、条件別の内訳、文字列、秒数、枠の平均を出さない。検証結果を渡すときはこの出力だけを使う。
- 指摘枠は位置合わせ後の200dpi。原稿側を pdf、成果物側を output に対応させる。小さい方の面積の30%以上が重なる候補からIoU最大の1件を選ぶ。同点は記録順。追加枠を含め親子両方に当たれば親を優先する。ゼロ・単独・細切れは対応数が0・1・2以上の正解数。対応数には粗い一致や種類違いも含む。
- 選んだ枠が3行以上に重なるか、面積が正解の10倍を超える指摘は「粗い一致」。余分にも通常の検出にも入れない。「見逃し（緩い）」だけは粗い一致も有効とする。
- 赤字未反映で after が before と同じなら B、before とも expected とも違えば A または C2 を必要とする。後者で実際の前後と「一致」する有効な指摘があれば「指示と違うことを示せた」に正解ごとに1件加える。
- 通常の検出を正解ごとに数える。有効な指摘に文字差分があれば「検出（文字）」、文字差分がなく画像確認があれば「検出（画像のみ）」、どちらもなければ暫定で「検出（その他）」とする。
- J は成果物単独の検査として別集計。余分は J を除く対応なしと粗くない派生単独の合計。I は対応なし。無変更ページ内と無変更ブロック内は重複し得る内数。対応なしの所属は成果物優先で最初の枠との重なりが最大のブロック。どことも重ならない場合は外。
- 文字は差分を示した指摘数。一致は画面用に数字をまとめた後、削除と追加を別々に連結し、共通の先頭・末尾を除いて正解と比較する。欠字は表示文字か差分に □・〓 を含む指摘数。画像は I・A_IMG・C3・CU・「画像で確認」または kind=image。余分画像は余分の内数。
- 平均面積比と平均行数は派生も含め対応した指摘ごとに最もよく一致した側で測る。行数はその枠に重なる行枠の数。表のセルは行ごとにまとめてある。集計行同士には重複があるため、総数は「合計」を使う。
- 読みの点検は `python3 -I test/gen/readcheck.py out/score.json out/gen --list`。読めた指摘（差分の部分を持つもの）ごとに、紙の側の字（「=」と「-」）と成果物の側の字（「=」と「+」）が、正解の行の字に含まれるかを数える。near は指摘枠に重なる行（上下に1行の余裕）の中、page はそのページ全体。紙の側が page の外なら、正解の紙のどこにもない読み（誤読）。

## 組み直しを含む開発用の種141〜180

```sh
python3 test/gen/make.py out/reflow 141 40 --mode both
node test/gen/check.cjs out/reflow --json out/reflow.json
```

各頁に折り返しを変える挿入または削除と、後続の2段落を動かす見出しの追加または削除を入れる。正解は各頁2件。折り返し（reflow）と段落の移動（move）は cause で親に結び付ける。縦組みは横書きフォントを1字ずつ置き、枠内の黒い記号と鉛筆の線はスキャン画像にだけ加える。

## 赤字の組（301〜400）

```sh
python3 test/gen/make.py out/red/dev 301 40 --mode scan
python3 test/gen/make.py out/red/val 361 40 --mode scan
```

奇数種は乗算、偶数種は不透明。truth.json の pen.mode は multiply または opaque、pen.width はページ共通の線幅（pt）。341〜360 は上の生成範囲から外している。

cause が null の直しはすべて赤字。after が expected と同じなら反映、before と同じなら直し忘れ、それ以外は直し間違い。税込額の連動・行移動・折り返しは派生分として集計から除く。
