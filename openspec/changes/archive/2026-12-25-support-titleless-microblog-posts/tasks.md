# Tasks

## 1. タイトルの正規化と共有ヘルパー

- [x] 1.1 タイトルの有無を正規化し、`id`のSHA-256ハッシュ先頭4文字から`displayTitle`を求めるサーバー側ヘルパーを追加する。`title`の欠落、`null`、空文字、空白のみ、タイトル付きを検証し、`20251212-example`が`つぶやき-7c22`になることと、本文変更で表示用タイトルが変わらないことを単体テストで確認する。
- [x] 1.2 `lib/posts.ts`のfrontmatter型を任意の`title`にし、記事読み込みで生の`title`を正規化して、`getSortedPostsData`、`getIndexPagesData`、`getPostData`の戻り値に`displayTitle`を含める。既存の並び順・日時・概要の単体テストと`npm run typecheck`が通り、タイトル付き投稿の`title`と`displayTitle`が従来どおりであることを確認する。

## 2. ページとmicroformats

- [x] 2.1 `pages/index.tsx`の投稿リンク文言に`displayTitle`を使い、`p-name`と`entry-title`を生の`title`がある投稿だけに付ける。`u-url`とリンク先URLは維持し、Categoriesの表示にも`displayTitle`を使う。タイトルなしとタイトル付きのfixtureでindexのHTMLを出力するテストを追加し、タイトルなし側に`p-name`と`entry-title`がなく、リンク先と表示用タイトルが正しいことを確認する。
- [x] 2.2 `pages/posts/[id].tsx`で、生の`title`がある投稿だけ`h1.p-name`を出力し、タイトルなしでは記事タイトルの見出しと`p-name`を出さない。本文の`e-content`は維持する。記事ページのHTML出力テストで、タイトルなし側の`p-name`不在と`e-content`の存在、タイトル付き側の従来どおりの`h1.p-name`を確認する。
- [x] 2.3 記事ページのHTML `<title>`、Open Graphタイトル、Twitterカードタイトル、JSON-LDの`headline`に`displayTitle`を使い、`lib/post-description.ts`の空本文フォールバックのタイトル部分にも`displayTitle`を使う。タイトルなしfixtureのメタデータ出力が表示用タイトルで埋まり、`undefined`を含まないことをテストで確認する。
- [x] 2.4 バックリンクのリンク文言にリンク先の`displayTitle`を使う。別の投稿からタイトルなし投稿へリンクするfixtureで、バックリンクのリンク文言が表示用タイトルになることを出力テストで確認する。

## 3. Feedとstandard.site

- [x] 3.1 `generateRssFeed`の記事タイトルに`displayTitle`を使い、本文、概要、URL、日時は変更しない。タイトルなしfixtureでRSS、Atom、JSON Feedの記事タイトルが表示用タイトルになり、既存の概要・日時テストが通ることを確認する。
- [x] 3.2 `lib/sync-standard-site.ts`が`lib/posts.ts`と同じヘルパーでタイトルを正規化し、standard.siteレコードの`title`に`displayTitle`を設定する。タイトルなしfixtureのレコード生成テストで、`title`が表示用タイトルになり、概要、日時、タグの既存の決定方法が変わらないことを確認する。

## 4. 統合確認

- [x] 4.1 `npm run typecheck`、`npm run lint`、`npm test`を実行し、すべて通ることを確認する。
- [x] 4.2 standard.siteのライブ同期を実行せずにNext.jsをビルドし、タイトルなしfixtureのindex、記事ページ、3形式のFeed、standard.siteレコードの生成が一貫していることと、既存のタイトル付き記事の出力が変わっていないことを確認する。
