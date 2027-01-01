# outbound-webmentions Specification

## Purpose

公開された記事の外部リンクへ、第三者を介さずに Webmention を送信し、Bridgy への共有も通常の外向き送信として扱うことで、公開後の通知を人間の待機や送信操作なしで完了させる。

## Requirements

### Requirement: 公開済み記事だけを送信元にする
システムは、`main` に取り込まれてデプロイが成功し、記事の canonical URL を取得でき、かつ送信対象のリンクが公開 HTML に含まれることを確認できた記事だけを Webmention の `source` として扱わなければならない（MUST）。デプロイ前、デプロイ失敗中、`dev` だけにある下書き、または公開 HTML にまだリンクが現れていない記事から送信してはならない（MUST NOT）。

#### Scenario: 公開ページがまだ新しいリンクを含まない
- **WHEN** デプロイ直後に記事の canonical URL を取得したが、送信対象のリンクがまだ含まれていない
- **THEN** システムはそのリンクへ送信せず、公開が反映された後の実行で再試行する

#### Scenario: 下書きだけが dev にある
- **WHEN** 記事が `dev` にだけ存在し、`main` へ merge されていない
- **THEN** システムはその記事のリンクへ送信しない

### Requirement: 記事本文の外部リンクだけを送信対象にする
システムは、公開記事の本文に含まれる HTTP(S) の外部リンクだけを送信対象にしなければならない（MUST）。同じサイトの URL、HTTP(S) 以外のスキーム、重複した URL は対象にしてはならない（MUST NOT）。記事本文以外のナビゲーションや受信済み Webmention のリンクも対象にしてはならない（MUST NOT）。

#### Scenario: 本文に内部リンクと外部リンクが混在する
- **WHEN** 記事本文に自サイトのリンク、`mailto:` リンク、同じ外部 URL が2回含まれる
- **THEN** システムは重複を除いた HTTP(S) の外部リンクだけを送信対象にする
- **THEN** 内部リンクと `mailto:` リンクは送信対象にしない

#### Scenario: ページの外側に外部リンクがある
- **WHEN** 記事ページのナビゲーションや受信済み Webmention の表示に外部リンクがあるが、記事本文にはない
- **THEN** システムはその外部リンクを送信対象にしない

### Requirement: Bridgy への共有も通常の外向き Webmention で行う
システムは、記事本文の `https://brid.gy/publish/...` へのリンクを通常の外部リンクとして扱い、リンク先が示す Webmention endpoint へ、`source` を記事の canonical URL、`target` をそのリンク先として POST しなければならない（MUST）。Bridgy 専用の投稿手順や専用の送信先を必要としてはならない（MUST NOT）。

#### Scenario: Bridgy の publish リンクがある記事を公開する
- **WHEN** 記事本文に `https://brid.gy/publish/bluesky` へのリンクがあり、その URL が `https://brid.gy/publish/webmention` を Webmention endpoint として示す
- **THEN** システムはその endpoint へ、記事の canonical URL を `source`、`https://brid.gy/publish/bluesky` を `target` として POST する
- **THEN** その POST を共有の起動とする

#### Scenario: Bridgy の publish リンクがない記事を公開する
- **WHEN** 記事本文に `https://brid.gy/publish/...` へのリンクがない
- **THEN** システムは Bridgy への共有を起動する送信を行わない

### Requirement: 送信先自身が示したエンドポイントへ送る
システムは、対象 URL を取得して Webmention エンドポイントを発見し、そのエンドポイントだけへ送信しなければならない（MUST）。発見には HTTP の `Link` ヘッダと HTML の `rel="webmention"` を使い、相対 URL は対象 URL を基準に解決しなければならない（MUST）。エンドポイントが見つからない場合は送信してはならず（MUST NOT）、送信を第三者の中継サービスへ委ねてはならない（MUST NOT）。

#### Scenario: Link ヘッダに相対 URL のエンドポイントがある
- **WHEN** 対象 URL の応答に `Link: </wm>; rel="webmention"` が含まれる
- **THEN** システムは対象 URL を基準に解決したエンドポイントへ直接 POST する

#### Scenario: HTML にエンドポイントがある
- **WHEN** 対象 URL の HTML に `<link rel="webmention" href="...">` または `<a rel="webmention" href="...">` が含まれる
- **THEN** システムはその href を解決してエンドポイントとして使う

#### Scenario: エンドポイントが見つからない
- **WHEN** 対象 URL の応答にも HTML にも Webmention エンドポイントが示されていない
- **THEN** システムは POST せず、その組を非対応として記録する

### Requirement: source と target を POST して成功を判定する
システムは、発見したエンドポイントへ、記事の canonical URL を `source`、リンク先を `target` として `application/x-www-form-urlencoded` で POST しなければならない（MUST）。2xx 応答だけを送信成功として扱い、失敗応答、タイムアウト、検証不能を成功として記録してはならない（MUST NOT）。

#### Scenario: エンドポイントが受理する
- **WHEN** エンドポイントが `source` と `target` を受け付けて 201 または 202 を返す
- **THEN** システムはその組を送信済みとして記録する

#### Scenario: エンドポイントが失敗を返す
- **WHEN** エンドポイントが 5xx を返す、またはタイムアウトする
- **THEN** システムはその組を送信済みとして記録しない
- **THEN** 実行結果から失敗を確認できる

### Requirement: 送信済みを記録して二重送信を防ぐ
システムは、成功した `source` と `target` の組、およびエンドポイントがないことを永続データに記録し、成功済みまたは非対応と記録した組を再送してはならない（MUST NOT）。移行時点で既存の `main` 公開記事に含まれる組は送信済みとして初期化し、移行後に新たに現れた組だけを送らなければならない（MUST）。この記録は記事本文と分離し、送信処理が記事本文を書き換えてはならない（MUST NOT）。

#### Scenario: 既存記事を移行する
- **WHEN** 送信機能を導入した最初の実行で、既存の公開記事に外部リンクがある
- **THEN** システムはそれらの組を送信済みとして扱い、過去の記事へ一斉に送信しない

#### Scenario: 既存記事に Bridgy の publish リンクがある
- **WHEN** 移行時点の既存記事に `https://brid.gy/publish/bluesky` へのリンクがある
- **THEN** システムはその組を送信済みとして扱い、移行後に共有をやり直さない

#### Scenario: 変更のない記事を再デプロイする
- **WHEN** 送信済みの記事だけを含む `main` が再びデプロイされる
- **THEN** システムは既に記録された組へ POST しない

#### Scenario: 公開済み記事にリンクを追加する
- **WHEN** 公開済み記事の編集で新しい外部リンクが追加され、その記事が `main` へ merge される
- **THEN** システムは新しい組だけを送信対象にする

#### Scenario: エンドポイントがない組を再処理する
- **WHEN** 以前にエンドポイントがないと記録した組を含む記事が再びデプロイされる
- **THEN** システムはその組へ POST しない

### Requirement: 一時的な失敗を再試行できる
システムは、ネットワークエラー、タイムアウト、429、5xx などの一時的な送信失敗を送信成功として記録せず、後続の実行で再試行しなければならない（MUST）。一時的な失敗が残った場合は、その実行が失敗したことを確認できるようにしなければならない（MUST）。再試行でも成功済みの組を再送してはならない（MUST NOT）。

#### Scenario: 一時的な失敗の後に再試行する
- **WHEN** ある組の送信が一時的に失敗し、次の実行では宛先が応答できる状態になっている
- **THEN** システムはその組だけを再試行し、成功した組は再送しない

#### Scenario: 失敗が実行の間に残る
- **WHEN** 送信が失敗し、その実行内で成功しなかった
- **THEN** その実行は失敗として確認でき、組は未送信のまま後続の実行の対象に残る

### Requirement: merge 後の送信を人間の操作なしに実行する
システムは、`main` への push に伴うデプロイが成功したことを契機に、送信対象の処理を追加の人間操作なしで開始しなければならない（MUST）。`dev` から `main` への merge は人間の公開判断として残し、自動化してはならない（MUST NOT）。

#### Scenario: merge から公開まで進む
- **WHEN** 人間が `dev` を `main` へ merge し、その push のデプロイが成功する
- **THEN** システムは追加の操作なしに送信対象の処理を開始する

#### Scenario: dev だけに push する
- **WHEN** `dev` へ push しただけで `main` へ merge していない
- **THEN** システムはその内容を公開せず、送信処理も開始しない
