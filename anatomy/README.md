# からだ透視図鑑

体の部位の写真に、骨・筋肉・腱・靱帯・血管・神経の標準的な解剖図を重ねて学ぶWebアプリ。組織をタップすると名前・役割・よくあるけがが出ます。ビルド不要です。

- `index.html` / `app.js` … 共通の本体（写真、検出、重ね描き、タップ、位置の手直し）
- `real.js` … リアル表示（図形に厚み・光・影・質感を付けて描く）
- `parts/hand-dorsum.js` … 手の甲のデータ
- `hand-detect.js` … 写真から手の21関節を見つけ、輪郭から指の太さ・手首の幅・前腕の向きを合わせる（計算は端末の中だけ）
- `lib/` … TensorFlow.js 4.22.0（Apache-2.0）
- `model/` … MediaPipe Hand Landmarker（Apache-2.0）をJSONに変換したもの。約10MBあるため git には入れず、`tools/build-model.py` で作る

部位の追加：`parts/` に同じ形のファイルを作り `PARTS` に push し、`index.html` で読み込むと、上部に部位の選択欄が出ます。手以外の部位では `app.js` の `detectors` に検出器を足します。

準備：`pip install tflite numpy && python3 tools/build-model.py`

動かす：`python3 -m http.server` をこのフォルダで実行し、ブラウザで開く。
