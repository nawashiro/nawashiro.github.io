# Proposal

## Why

現在の出版は、Obsidian で書いた記事を `dev` から `main` へ merge した後、2〜3 分のデプロイ完了を人間が待ち、それから Webmention を送信している。`dev` を下書き、`main` を出版とする merge の判断は残すべきだが、公開後の待機と送信は出版の一部として自動化できる。外向き Webmention は外部サービスに依存せず、リンク先が宣言する endpoint へ POST するだけでよい。Bridgy の publish リンクも同じ仕組みで共有を起動できる。

## What Changes

- `main` への push による deploy が成功した後、新たに公開された記事本文の外部リンク先へ Webmention を送る。送信側があらかじめ endpoint を発見し、記事の canonical URL を `source`、リンク先を `target` として POST する。
- `https://brid.gy/publish/...` へのリンクも通常の外部リンクとして扱う。リンク先自身が広告する Bridgy の Webmention endpoint へ送るだけで共有が行われるため、Bridgy 専用の投稿処理や専用の状態データは持たない。
- 送信済みの `source` / `target` の組と、endpoint がないことを示す結果を CI 管理のデータに記録し、再デプロイや記事編集で二重送信しない。既存記事のリンク（Bridgy の publish リンクを含む）は移行時に送信済みとして扱う。
- Obsidian 側テンプレートから webmention.app と Bridgy への手動送信をなくす。
- 返信 URL（Bluesky / Fediverse へのリンク）の自動記録・表示は行わない。既存記事の本文に手で貼られた返信リンクは変更しない。
- `dev` で下書きし `main` へ merge する公開判断は維持する。merge の方法、受信 Webmention の同期・表示、`main` から `dev` への状態データの同期は変更しない。

## Capabilities

### New Capabilities

- `outbound-webmentions`: 公開記事の外部リンク先を発見・検証して Webmention を送信し、Bridgy の publish リンクも同じ経路で処理し、送信結果を永続化して重複を防ぐ振る舞い。

### Modified Capabilities

なし。

## Impact

- `.github/workflows/nextjs.yml` の deploy 後ジョブ、`contents: write` 権限、外向き Webmention の状態データのコミット。追加の再ビルド起動は不要。
- 外向き Webmention の endpoint 発見・送信・送信済み台帳の新しい実装とテスト。Node.js の `fetch` を使い、送信用の外部サービスは増やさない。
- `lib/data/outbound-webmentions.json` の CI 管理データ。
- Obsidian 用テンプレートのうち、webmention.app と Bridgy へ送信するものを廃止する。Bridgy の空リンクを置くテンプレートは残す。
- 記事本文、記事ページと Feed の出力、`dev` / `main` の公開フロー、受信 Webmention の archive と webmention.io 経由の同期は変更しない。
