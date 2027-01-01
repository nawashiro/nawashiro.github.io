# Nawashiro Personal Site

Nawashiro の個人サイト。

## 特徴

- Markdown 投稿（`posts/`）から記事ページを生成
- RSS/Atom/JSON Feed をビルド時に生成
- サイトマップ生成（`next-sitemap`）
- WebMention の表示

## セットアップ

```bash
npm install
```

## 環境変数

ビルドや OG 画像、フィードの絶対 URL 生成に利用します。

```bash
export NEXT_PUBLIC_SITE_URL="https://example.com" # サービスURL
export WEBMENTION_IO_TOKEN="token" # Webmention.io トークン
```

## 開発

```bash
npm run dev
npm run build
npm run lint
npm run typecheck
npm run test
```

テストは Playwright（`e2e/`）で実行されます。

## 投稿

- 記事概要: `.p-summary`
- 他記事へのリンク: `[text](slug.md)`

## 公開と外向き Webmention

`dev` は下書き、`main` は出版です。`dev` を `main` へ merge してデプロイが成功すると、`.github/workflows/nextjs.yml` の `notify` ジョブが記事本文の外部リンクへ Webmention を送ります。Bridgy の `https://brid.gy/publish/...` への空リンクも通常の外部リンクとして扱われ、リンク先が示す endpoint へ送ることで共有が起動します。

- 送信状態は `lib/data/outbound-webmentions.json`。`main` の CI が更新し、記事本文は書き換えません。
- 初回移行では、公開済みの `main` にある既存リンクを送信済みにします。

  ```bash
  git fetch origin main
  npm run publication:seed -- origin/main
  ```

  状態ファイルがない状態で通知ジョブを実行すると失敗し、過去記事へ一斉送信しません。
- 送信処理だけを手元で実行する場合は `npm run publication:notify`。記事 URL の基準には `NEXT_PUBLIC_SITE_URL` を使います。
- 一時的な送信失敗が残った場合、ジョブは失敗します。`gh workflow run nextjs.yml --ref main` または GitHub Actions の `Deploy Next.js site to Cloudflare Pages` を `main` で手動起動すると、未処理の項目だけを再試行します。
- 返信 URL（Bluesky / Fediverse へのリンク）の自動記録・表示は対象外です。既存記事に手で貼られた返信リンクは変更しません。
