# titleless-posts Specification

## Purpose

タイトルのない投稿をマイクロブログ（note）として扱い、表示に必要な代替タイトルを提供しながら、Microformats 2でタイトル付き記事と区別する。

## Requirements

### Requirement: タイトルの有無を正規化する

システムは、frontmatterの`title`が存在しない、`null`、空文字列、または空白だけで構成される場合、その投稿をタイトルなしとして扱わなければならない（MUST）。それ以外の`title`はタイトル付きとして扱わなければならない（MUST）。

#### Scenario: titleフィールドがない投稿

- **WHEN** frontmatterに`title`がない投稿を読み込む
- **THEN** システムはその投稿をタイトルなしとして扱う

#### Scenario: 空文字のtitle

- **WHEN** frontmatterに`title: ""`を持つ投稿を読み込む
- **THEN** システムはその投稿をタイトルなしとして扱う

#### Scenario: 空白だけのtitle

- **WHEN** frontmatterに空白だけで構成された`title`を持つ投稿を読み込む
- **THEN** システムはその投稿をタイトルなしとして扱う

#### Scenario: titleがある投稿

- **WHEN** frontmatterに空でない`title`を持つ投稿を読み込む
- **THEN** システムはその投稿をタイトル付きとして扱う

### Requirement: タイトルなし投稿の表示用タイトルを生成する

システムは、タイトルなし投稿の表示用タイトルとして`つぶやき-`に続けて、`id`（`.md`拡張子を除いたファイル名）のSHA-256ハッシュの16進数表記の先頭4文字を付けなければならない（MUST）。表示用タイトルは投稿本文の変更によって変化してはならない（MUST）。タイトル付き投稿の表示用タイトルは、その`title`でなければならない（MUST）。

#### Scenario: idから表示用タイトルを生成する

- **WHEN** `id`が`20251212-example`のタイトルなし投稿を読み込む
- **THEN** その投稿の表示用タイトルは`つぶやき-7c22`である

#### Scenario: 本文だけを変更する

- **WHEN** タイトルなし投稿の本文だけを変更して再読み込みする
- **THEN** その投稿の表示用タイトルは変更前と同じである

#### Scenario: タイトルを後から設定する

- **WHEN** タイトルなし投稿のfrontmatterに空でない`title`を設定する
- **THEN** その投稿の表示用タイトルは新しい`title`になる

### Requirement: indexはタイトルなし投稿の表示用タイトルを表示する

システムは、indexの投稿一覧で、タイトルなし投稿の表示用タイトルをリンク文言として表示しなければならない（MUST）。システムは、その一覧エントリに`p-name`または`entry-title`クラスを付与してはならない（MUST NOT）。リンク先URLは投稿の`id`を使い続けなければならない（MUST）。

#### Scenario: タイトルなし投稿を一覧に表示する

- **WHEN** indexが`id`が`20251212-example`のタイトルなし投稿を一覧に表示する
- **THEN** リンク文言は`つぶやき-7c22`であり、リンク先は`/posts/20251212-example`である
- **AND** 一覧エントリには`p-name`も`entry-title`もない

#### Scenario: タイトル付き投稿を一覧に表示する

- **WHEN** indexが`title`を持つ投稿を一覧に表示する
- **THEN** リンク文言はその`title`であり、一覧エントリには`p-name`がある

### Requirement: 記事ページはタイトルなし投稿に記事タイトルを出力しない

システムは、タイトルなし投稿の記事ページで、記事タイトルを示す見出しと`p-name`を持つ要素を出力してはならない（MUST NOT）。システムは、本文を`e-content`として出力し続けなければならない（MUST）。

#### Scenario: タイトルなし投稿の記事ページ

- **WHEN** タイトルなし投稿の記事ページを出力する
- **THEN** 記事タイトルを示す見出しと`p-name`は出力されず、本文は`e-content`内に出力される

#### Scenario: タイトル付き投稿の記事ページ

- **WHEN** タイトル付き投稿の記事ページを出力する
- **THEN** 従来どおり`title`を`h1`の`p-name`として出力する

### Requirement: 文字列のタイトルを必要とするページメタデータに表示用タイトルを使う

システムは、タイトルなし投稿のHTMLの`<title>`、Open Graphタイトル、Twitterカードタイトル、JSON-LDの`headline`の投稿タイトル部分に、表示用タイトルを使用しなければならない（MUST）。

#### Scenario: タイトルなし投稿のページメタデータ

- **WHEN** タイトルなし投稿の記事ページを出力する
- **THEN** HTMLの`<title>`、Open Graphタイトル、Twitterカードタイトル、JSON-LDの`headline`は表示用タイトルを使って出力される

### Requirement: Feedの記事タイトルに表示用タイトルを使う

システムは、タイトルなし投稿のRSS、Atom、JSON Feedの記事タイトルに、表示用タイトルを出力しなければならない（MUST）。本文、概要、URL、日時は変更してはならない（MUST NOT）。

#### Scenario: タイトルなし投稿を3形式のFeedへ出力する

- **WHEN** タイトルなし投稿をRSS、Atom、JSON Feedへ出力する
- **THEN** 各形式の記事タイトルは表示用タイトルであり、本文、概要、URL、日時は従来の値のままである

### Requirement: standard.siteの記事タイトルに表示用タイトルを使う

システムは、タイトルなし投稿の`site.standard.document`レコードの`title`に、表示用タイトルを設定しなければならない（MUST）。その他のフィールドの決定方法は変更してはならない（MUST NOT）。

#### Scenario: タイトルなし投稿のstandard.siteレコード

- **WHEN** タイトルなし投稿のstandard.siteレコードを生成する
- **THEN** レコードの`title`は表示用タイトルであり、概要、日時、タグの決定方法は従来と同じである

### Requirement: バックリンクに表示用タイトルを使う

システムは、タイトルなし投稿へのバックリンクを表示するとき、表示用タイトルをリンク文言に使わなければならない（MUST）。

#### Scenario: タイトルなし投稿へのバックリンク

- **WHEN** 別の投稿がタイトルなし投稿へリンクしている記事ページを出力する
- **THEN** バックリンクのリンク文言は、リンク先の表示用タイトルである

### Requirement: タイトル付き投稿と投稿URLを維持する

システムは、タイトル付き投稿のindex、記事ページ、Feed、standard.site、バックリンクのタイトル出力を変更してはならない（MUST NOT）。投稿URLと`id`は、タイトルの有無にかかわらず変更してはならない（MUST NOT）。

#### Scenario: タイトル付き投稿の出力を維持する

- **WHEN** タイトル付き投稿を既存の出力先へ出力する
- **THEN** それぞれの出力先のタイトルは従来の`title`のままであり、URLと`id`は従来のままである
