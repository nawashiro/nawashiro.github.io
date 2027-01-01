# Design

## Context

- サイトは Next.js の static export。記事は `posts/*.md` にあり、URL は `https://nawashiro.dev/posts/<id>`。記事本文は `article.h-entry` 内の `div.e-content` に出力される。
- `dev` は下書き、`main` が出版。人間が `dev` を `main` へ merge して push すると、`.github/workflows/nextjs.yml` が build と Cloudflare Pages への deploy を行う。受信 Webmention は `sync-webmentions.yml` が `lib/data/webmentions.json` を bot として `main` に commit し、明示的に `nextjs.yml` を起動している。
- 記事ページは受信用 Webmention endpoint を webmention.io に向けて広告しているが、これは外向き送信とは無関係。
- 現在の送信は Obsidian の Templater が webmention.app と Bridgy を呼び、返信 URL を記事本文へ貼り戻している。返信 URL の自動記録・表示は今回の対象外。
- Bridgy の `https://brid.gy/publish/bluesky` と `https://brid.gy/publish/mastodon` は、GET 応答で `Link: <https://brid.gy/publish/webmention>; rel="webmention"` を返す。Bridgy のドキュメントも、記事に空リンクを置いてその URL へ Webmention を送るだけで共有されるとしている（[Bridgy](https://brid.gy/about#webmentions)）。
- deploy 後の処理で Mermaid や Twemoji の再レンダリング、Chromium の導入はしたくない。

## Goals / Non-Goals

**Goals:**

- `dev` → `main` の merge を公開判断として残したまま、deploy 成功後の外向き Webmention 送信を追加操作なしで完了する。Bridgy の publish リンクも通常の送信対象として共有を起動する。
- 外向き Webmention は対象サイトが宣言する endpoint へ直接 POST する。送信状態はリポジトリで管理し、二重送信と移行時の過去記事への一斉送信を防ぐ。
- 失敗した送信は成功として扱わず、次の実行で再試行できるようにする。

**Non-Goals:**

- `dev` → `main` の merge の自動化。
- 受信 Webmention の archive と表示、記事 URL と本文形式の変更。
- Bridgy の仕組みや共有先ネットワークの変更、既存記事の共有のやり直し。
- 返信 URL（Bluesky / Fediverse へのリンク）の自動記録・表示と、そのための追加ビルド。
- 既存記事のリンクへの遡及送信や、記事 Markdown の書き換え、状態データの `main` から `dev` への同期。
- 送信のための常駐サーバや独立した定期リトライ基盤。再試行は次の `nextjs.yml` 実行で行う。

## Decisions

### 公開後の処理は `nextjs.yml` の後続ジョブにする

`deploy` ジョブの成功を `needs: deploy` で受ける `notify` ジョブを追加する。deploy が失敗した場合は実行されない。`notify` は Node.js 22 だけで動かし、Chromium は使わない。ジョブ単位で `contents: write` だけを与える。返信 URL を表示する再ビルドがないため、`actions: write` や別ワークフローの起動は不要。

deploy と同じ run 内で動かすことで、どの commit が公開されたかが自明になり、push と手動の `workflow_dispatch` の両方で同じ処理を走らせられる。`workflow_run` で別ワークフローに分ける案は、公開 commit と実行の対応を別途扱う必要があるため採らない。

状態データの push は `GITHUB_TOKEN` で行い、その push 自体では別のワークフローを起動しない。追加の再ビルドはない。通知処理が一時失敗で終了しても、解決済みの状態は commit してからジョブを失敗にする。次の `nextjs.yml` 実行で未解決の組だけを再試行する。

### 送信状態は `main` 側の CI 管理データに置く

`lib/data/outbound-webmentions.json` に `source` / `target` ごとの結果（`delivered`、`unsupported`、`rejected`、`legacy`）を置く。`delivered` と `rejected` は endpoint を、`legacy` は移行前からある組であることを表す。

このファイルは `main` の bot が管理し、`dev` の原稿や Obsidian が扱うファイルを書き換えない。CI が commit するのはこのファイルだけで、`posts/*.md` は変更しない。状態データを `main` から `dev` へ同期しないため、`dev` 側のローカル表示は古くなるが、出版処理には影響しない。受信 Webmention の `lib/data/webmentions.json` と同じく、`dev` 側が触らないファイルを `main` 側で更新する形なので、`dev` → `main` の merge でも衝突しない。並び順を固定して差分を安定させる。状態ファイルが欠落している場合は過去記事へ一斉送信せず、処理を失敗させる。初期化は移行時の明示的な seed 操作だけが行う。

生の `source` / `target` は公開 URL の正規形を保つ。同じ組の判定は正規化した URL で行い、重複する組を1件にまとめる。

### 候補は記事本文からローカルに抽出し、公開 HTML で確認する

`posts/*.md` から記事 ID と本文を取り出し、Mermaid などを描画しない軽量な解析でリンクを集める。Markdown のリンクノードに加え、本文中の raw HTML の `<a>` も読む。frontmatter は除き、自サイトの URL（スキームや `www` の違いを含む）、HTTP(S) 以外、重複を除外する。`https://brid.gy/publish/` 配下は除外せず、通常の外部リンクとして扱う。ページのナビゲーションや受信 Webmention は本文解析の対象外なので混ざらない。

未処理のリンクがある記事だけ、本番の canonical URL を取得し、200 を返すことと、`div.e-content` 内にそのリンクが存在することを確認してから送る。deploy 直後の反映遅延を考慮して短いバックオフで再取得する。確認できなければ送らず、未処理のまま残してジョブを失敗させる。受信側は送信後に source を取りに来るため、送信前に実際に取りに来る HTML を確認する。

### 外向き Webmention は Node.js の `fetch` で直接扱う

- target URL を GET し、HTTP の `Link` ヘッダまたは HTML の `<link rel="webmention">` / `<a rel="webmention">` から endpoint を探す。相対 URL は取得後の URL を基準に解決し、最初の有効な HTTP(S) endpoint を使う。
- endpoint へ `application/x-www-form-urlencoded` の `source` と `target` を POST する。2xx を成功とする。エンドポイントがない場合は `unsupported`、429・408・5xx・通信失敗は一時失敗として記録せず、その他の 4xx は `rejected` とする。
- 一時失敗が残ればジョブを失敗させ、次の実行で再試行する。成功済みの組は台帳から再利用し、再送しない。
- HTTP 取得はリダイレクト回数、時間、本文サイズに上限を置き、認証情報を送らない。リンクは本人が書いた原稿由来だが、HTTP(S) 以外にはアクセスしない。
- webmention.app のような中継サービスは使わない。外向き送信には API token も不要。

### Bridgy の publish リンクは通常の送信対象にする

`https://brid.gy/publish/bluesky` や `/mastodon` へのリンクも、リンク抽出の対象に含める。target 自身が広告する Webmention endpoint（現状は `https://brid.gy/publish/webmention`）を通常の discovery で見つけ、記事の canonical URL を `source`、publish リンクを `target` として POST する。これだけで Bridgy が共有を起動する。

Bridgy 専用の投稿クライアント、共有先を決めるマーカー検出、専用の状態データ、専用の再ビルドは持たない。二重共有の防止も、通常の送信済み台帳で行う。移行時点で既存記事にある Bridgy の空リンクも `legacy` として seed し、再共有しない。

返信 URL は保存も表示もせず、記事ページと Feed に返信 URL 用の出力を追加しない。既存記事の本文に手で貼られた返信リンクはそのまま残す。

### Obsidian 側の送信経路は削除する

`template/WebMentionLink.md`、`template/SendSheare all.md`、`template/SendSheare Mastodon.md` を削除する。`template/bridge.md` と `template/AllowShare.md` の空リンクは、通常の外部リンクとして残す。記事本文と `template/WebMentionAt.md` は変更しない。手動の送信経路を残すと自動送信と二重になるため、削除までをこの変更に含める。

## Risks / Trade-offs

- [source の公開反映が遅れて送信に失敗する] → 送信前に公開 HTML を取得してリンクの存在を確認し、短いバックオフで再試行する。確認できなければ送信せず、次の実行で再試行する。
- [再デプロイで同じ Webmention やソーシャル投稿を二重に送る] → 送信済み台帳と `legacy` seed で防ぐ。状態ファイルが欠けた場合は送信せず失敗させる。手動送信テンプレートも削除する。
- [失敗した送信が放置される] → 一時失敗が残った実行は失敗として見える。再試行は次の `nextjs.yml` 実行、または手動起動で行う。定期リトライの専用基盤は今回作らない。
- [bot の状態コミットと他の `main` への書き込みが競合する] → 状態ファイルを CI 専用にし、push 前に rebase を試みる。`nextjs.yml` の既存 concurrency group で実行を直列化する。
- [外部サイトへの GET / POST が遅い・拒否する] → 同時実行数、タイムアウト、リダイレクト回数を制限し、4xx は再試行対象外として台帳に残す。429・5xx は再試行する。
- [Bridgy 共有後のソーシャル投稿は取り消せない] → 移行 seed と台帳を導入と同じ変更で有効にし、既存記事の Bridgy の空リンクも含めて初回実行で共有されないことを確認してから公開する。

## Migration Plan

1. 状態ファイルの型・検証・シリアライズ、記事本文のリンク抽出、endpoint 発見、POST、オーケストレーションと単体テストを実装する。
2. 変更前の `origin/main` にある記事だけを対象に seed を生成する。既存の外部リンクの組をすべて `legacy` にし、Bridgy の空リンクも含める。返信 URL は推測も seed もしない。
3. seed と実装、`nextjs.yml` の `notify` ジョブ、Obsidian テンプレートの削除を同じ変更に含めて `dev` → `main` へ merge する。最初の実行で過去記事への送信・共有が起きないこと、`legacy` の記事が再処理されないこと、新しい記事だけが対象になることを確認する。一時失敗が残る場合は `workflow_dispatch` で sender を再実行し、未処理の組だけが再試行されることを確認する。
4. 問題があれば workflow とスクリプトの変更を戻し、テンプレートを復元する。状態ファイルは削除しても壊れない。ただし Bridgy で作成済みのソーシャル投稿は戻せないため、初回実行前の seed 確認を必須とする。
