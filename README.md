# PDF工房

JPEG・PNG・PDFをブラウザ内で結合し、PDFを指定ページや指定範囲で分割するWebアプリです。ファイルの読み込み、プレビュー、PDF・ZIPの生成は端末内で行います。

## 操作

- **結合・PDF化**の「画像を選ぶ」から、端末の画像を複数枚まとめて追加できます。PDFと画像を混ぜて追加するときは「ファイルを選ぶ」を使います。上下ボタンで並べ替え、「PDFを作成」から「PDFを保存」に進みます。
- **画像のページ設定**で元画像のサイズ、定型用紙、自由寸法を選びます。既定は元画像のサイズで、96 ppiを使って画像の画素数からPDFの寸法を計算します。自由寸法は幅・高さをmm単位で指定します。ファイル行の定規ボタンから画像ごとに上書きできます。
- **分割・抽出**ではPDFを1つ追加します。`1, 3-5, 8`を1つのPDFに抽出する、入力した範囲ごとに分割する、1ページずつに分割する、の3通りが使えます。複数の出力はZIPにまとめます。

既存PDFのページは元の寸法と向きで取り込みます。暗号化されたPDFには対応していません。電子署名、フォーム、しおりの保持はサポート範囲外です。処理可能なファイルサイズは端末の空きメモリに依存します。

## ローカル起動

Node.js 22.13以上を使用します。Windows PowerShellでは次のコマンドを実行します。

```powershell
npm.cmd ci
npm.cmd run dev
```

初期URLは `http://127.0.0.1:5173/` です。

## GitHub Pagesへ公開

1. GitHubの対象リポジトリで **Settings → Pages → Build and deployment → Source** を **GitHub Actions** に設定します。
2. このプロジェクトを `main` にプッシュします。`.github/workflows/pages.yml` が依存関係をインストールして `dist/` をビルドし、GitHub Pagesへ公開します。手動実行も可能です。
3. Actionsの **Publish GitHub Pages** の実行結果から公開URLを開きます。

Viteのベースは相対パスなので、`/<リポジトリ名>/` 以下でも動作します。PDF.jsのワーカー、フォント、CMap、WASMはビルドに同梱します。

## 検証

```powershell
npx.cmd playwright install chromium webkit
npm.cmd test
```

Chromiumのデスクトップ表示とWebKitのスマートフォン表示で、公開時と同様のサブパスから実際にファイルをダウンロードして検証します。スクリーンショットは `artifacts/` に出力します。
