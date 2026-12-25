# Proposal

## Why

IndieWebではタイトルのない投稿をマイクロブログ（note）として扱い、Bridgyは`p-name`の有無で記事とnoteを区別する。タイトルなしの投稿をサイトで扱えるようにし、Bridgy経由でnoteとしてPOSSEできるようにする。

## What Changes

- frontmatterの`title`を省略可能にする。`title`が無い、`null`、空文字、空白だけの場合は、すべてタイトルなしとして扱う。
- タイトルなしの投稿には、表示用タイトルとして`つぶやき-${idのSHA-256ハッシュ冒頭4桁}`を使う。`id`は`.md`を除いたファイル名とする。
- indexでは表示用タイトルをリンク文言に使うが、タイトルなしの投稿には`p-name`と`entry-title`を付けない。
- 記事ページでは、タイトルなしの投稿に見出しと`p-name`を出力しない。本文と`e-content`は維持し、Bridgyがnoteとして解釈できる形にする。
- HTMLの`<title>`、OGP、Twitterカード、JSON-LD、Feedの記事タイトル、standard.siteレコード、バックリンクのように文字列が必要な出力先では表示用タイトルを使う。
- タイトル付きの投稿、記事URL、並び順、本文、概要、日時、webmentionの挙動は変更しない。

## Capabilities

### New Capabilities

- `titleless-posts`: タイトルの有無を正規化し、タイトルなしの投稿をマイクロブログ（note）として表示・配信する。

### Modified Capabilities

<!-- なし -->

## Impact

- `lib/posts.ts`のfrontmatter型・読み込み・Feed生成、`lib/sync-standard-site.ts`のレコード生成、`lib/post-description.ts`のフォールバック。
- `pages/index.tsx`の一覧表示、`pages/posts/[id].tsx`の記事ページとメタデータ。
- タイトル判定と表示用タイトルを共有するヘルパー、およびタイトルなしfixtureを使う単体・ページ出力テスト。
- `crypto`などNode標準機能だけを使い、依存関係は追加しない。
