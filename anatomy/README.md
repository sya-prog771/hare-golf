# からだ透視図鑑

体の部位の写真に、骨・筋肉・腱・靱帯・内臓・血管・神経の標準的な解剖図を重ねて学ぶWebアプリ。組織をタップすると名前・役割・よくあるけがが出ます。ビルド不要です。

- `index.html` / `app.js` … 共通の本体（写真、検出、重ね描き、タップ、位置の手直し）
- `real.js` … リアル表示（図形に厚み・光・影・質感を付けて描く）
- `parts/` … 部位のデータ（全20部位）。`hand-dorsum.js` `palm.js` 手、`arm.js` 前腕・肩、`leg.js` 脚・足、`trunk.js` 胸・お腹・内臓・背中・首・顔。`info-*.js` は解説文
- `body-kit.js` … 手以外の部位の道具。1000×1300の標準図を、写真の目印に合わせてなめらかに変形する
- `engine.js` … 検出モデルを動かす土台（TensorFlow.js、計算は端末の中だけ）
- `hand-detect.js` … 手の21関節と輪郭、`body-detect.js` … 全身の姿勢・人の輪郭・顔、大写しの部位の切り出し（服の上からでも形で切り出す）
- `lib/` … TensorFlow.js 4.22.0（Apache-2.0）
- `model/` … MediaPipe の手・全身・顔の検出モデルと、物の切り出しモデル magic_touch（Apache-2.0）をJSONに変換したもの。約30MBあるため git には入れず、`tools/build-model.py` で作る。使う部位の分だけ読み込む

部位の追加：`Kit.part({...})` で標準図と目印を書き、`Kit.info({...})` に解説を足して `index.html` で読み込む。書き方は `body-kit.js` の先頭を参照。

準備：`pip install tflite numpy && python3 tools/build-model.py`

動かす：`python3 -m http.server` をこのフォルダで実行し、ブラウザで開く。

## 立体の表示（足の甲）

`solid.js` が `solid/<部位>.json` の立体を写真に合わせて曲げ、WebGL2 で陰影をつけて描く。部位に `solid: true` があるときだけ使い、WebGL2 が使えない端末では `real.js` の絵に戻る。
データは `tools/build-solid.mjs` で作る（手順はファイルの先頭）。部位を増やすときは `VIEWS` に、向き・骨の目印・組織の対応を足す。

`solid/*.json` は Z-Anatomy（CC BY-SA 4.0、もとは BodyParts3D © The Database Center for Life Science, CC BY 4.0）を Svitylo 3D Anatomy Atlas 1.2.0 の配布データから取り出して変形したもので、CC BY-SA 4.0 で配布する。
