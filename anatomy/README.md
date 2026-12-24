# からだ透視図鑑

体の部位の写真に、骨・筋肉・腱・靱帯・神経の標準的な解剖図を重ねて学ぶWebアプリ。組織をタップすると名前・役割・よくあるけがが出ます。ビルド不要です。

- `index.html` / `app.js` … 共通の本体（写真、検出、重ね描き、タップ、位置の手直し）
- `parts/hand-dorsum.js` … 手の甲のデータ
- `vendor/` … 手の関節を見つける MediaPipe（写真は端末の外に出ません。@mediapipe/tasks-vision 0.10.21 と Hand Landmarker、いずれも Apache-2.0）

部位の追加：`parts/` に同じ形のファイルを作り `PARTS` に push し、`index.html` で読み込むと、上部に部位の選択欄が出ます。手以外の部位では `app.js` の `detectors` に検出器を足します。

準備：`sh fetch-vendor.sh`（約17MB。`vendor/` は git に入れていません）。なくても動きますが、位置合わせが手動になります。

動かす：`python3 -m http.server` をこのフォルダで実行し、ブラウザで開く。
