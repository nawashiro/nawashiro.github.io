# Design

## Context

記事のfrontmatter型は`title`を必須文字列として扱い、記事ページは常に`h1.p-name`を、indexは常に`p-name entry-title`を出力している。Feedの`Item.title`とstandard.siteの`title`も文字列を要求する。一方でstandard.site同期は`lib/posts.ts`と別にfrontmatterを読むため、タイトル判定を一箇所に置かないと出力先ごとにずれる。動機はproposal.md、振る舞いはspec.mdを参照。

外部制約として、Bridgyは`p-name`の有無で記事とnoteを区別し、standard.siteの`site.standard.document`は`title`を必須とする。既存の191記事はすべてタイトルを持つため、既存データの移行は不要。

## Goals / Non-Goals

**Goals:**

- タイトルの有無の正規化と表示用タイトルの生成を、ページ・Feed・standard.siteで共有する。
- タイトルなし投稿の記事ページとindexからタイトルを示す`p-name`を取り除く。
- 文字列のタイトルを要求する出力先を表示用タイトルで安全に埋める。

**Non-Goals:**

- frontmatterに新しいフィールドを追加しない。
- 投稿URL、`id`、並び順、本文、概要、日時、webmentionの規則を変更しない。
- Bridgyの公開リンクやPOSSEの自動化を変更しない。
- 表示用タイトルを永続的な識別子にしない。
- タイトルなし投稿をstandard.site同期から除外しない。

## Decisions

### 1. 生のタイトルと表示用タイトルを型で分ける

共有のサーバー側ヘルパーを用意し、タイトルの有無の判定と表示用タイトルの生成をそこに集約する。`lib/posts.ts`と`lib/sync-standard-site.ts`の両方が同じヘルパーを使う。

- 生の`title`は`string | undefined`。存在しない、`null`、空文字、空白だけなら`undefined`に正規化し、それ以外は元の文字列を保持する。
- 表示用タイトルは`displayTitle: string`として別に持つ。生の`title`があればそれを、なければ`つぶやき-${sha256(id).slice(0, 4)}`を使う。
- `id`は`.md`を除いたファイル名。ハッシュはNode標準の`crypto`で計算し、依存を追加しない。

生の`title`に表示用タイトルを代入する案は採らない。`title`の有無で`p-name`を出し分ける処理が、代替タイトルを本物のタイトルと誤認してBridgyに記事として扱われるため。内容ハッシュを使う案も、本文の誤字修正だけで一覧の表示名が変わるため採用しない。4文字のハッシュは衝突し得るが、表示ラベル専用であり、投稿の識別には`id`とURLを使い続ける。

### 2. タイトルなし投稿のmicroformats出力

- 記事ページでは、生の`title`がある場合だけ従来の`h1.p-name`を出力する。タイトルなしの場合は見出し自体を出さず、本文の`e-content`はそのまま出す。
- indexではリンク文言に`displayTitle`を使う。`u-url`は常に残し、`p-name`と`entry-title`は生の`title`がある場合だけ付ける。表示用タイトルを`p-name`に載せる案と、見出しを視覚的に隠して`p-name`を残す案は、どちらもBridgyにタイトル付きと解釈されるため採らない。
- 記事データに`displayTitle`を追加し、`getPostBasicData`で生の`title`を正規化する。`getSortedPostsData`、`getIndexPagesData`、`getPostData`が`displayTitle`を返すようにする。
- バックリンクの一覧はリンク先の`displayTitle`を使う。現在の`String(matterResult.data.title)`はタイトルなしで`"undefined"`を表示するため置き換える。

### 3. 文字列のタイトルを要求する出力先

- 記事ページのHTML `<title>`、Open Graphタイトル、Twitterカードタイトル、JSON-LDの`headline`には`displayTitle`を使う。これらはMicroformatsの`p-name`ではないため、代替タイトルを入れてよい。
- `generateRssFeed`の`addItem`には`post.displayTitle`を渡す。本文、概要、URL、日時は変更しない。
- standard.siteの`site.standard.document`生成では、共有ヘルパーで求めた`displayTitle`を`title`に設定する。Lexiconが`title`を必須とするため、省略ではなく代替タイトルで埋める。概要、日時、タグの決定方法は変更しない。
- `lib/post-description.ts`の空本文フォールバックのタイトル部分にも表示用タイトルを使い、`undefined`が混ざらないようにする。

### 4. テストの分離

投稿ディレクトリを一時ディレクトリに差し替える既存のfixture方式を使い、タイトルなしのfixtureを追加する。タイトルの有無の正規化、`id`ハッシュ、本文変更に対する表示用タイトルの安定性、タイトル付き投稿の回帰を単体テストで検証する。index、記事ページ、メタデータ、バックリンク、3形式のFeed、standard.siteレコードは、それぞれタイトルなしfixtureで出力を検証し、`p-name`と`entry-title`がタイトルなし側に出ないことを確認する。

## Risks / Trade-offs

- [代替タイトルが`p-name`や`entry-title`に漏れ、Bridgyが記事として扱う] → `p-name`の条件を生の`title`の有無に固定し、タイトルなしfixtureでクラスの不在をテストする。
- [4文字のハッシュが衝突し、一覧のラベルが重複する] → 表示ラベルとしてのみ使い、URLと`id`は変えない。識別子には転用しない。
- [Feedとstandard.siteでは必須項目のため代替タイトルが外部に表示される] → タイトルなしの判定に使うのは記事ページのmicroformatsであり、これらは文字列必須の器として代替タイトルで埋める。standard.siteからタイトルなし投稿を外す必要が出た場合は別の変更で扱う。
- [タイトルなし投稿を作った後に旧コードへ戻すと、旧コードは`title`を`undefined`として扱う] → 既存記事には影響しないが、ロールバック時はタイトルなし投稿に`title`を付けるか、新しいコードを維持する。

## Migration Plan

既存記事の変更は不要。コードをデプロイするだけで、タイトル付き記事の出力は従来のまま。ロールバックする場合は旧コードへ戻す前に、タイトルなし投稿へ`title`を設定するか、対応版を維持する。外部依存とデータ移行はない。
