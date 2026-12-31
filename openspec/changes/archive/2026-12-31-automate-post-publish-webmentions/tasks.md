# Tasks

## 1. 状態データと記事本文のリンク抽出

- [x] 1.1 `lib/data/outbound-webmentions.json` の型・検証・決定的シリアライズを実装する。重複した組、不正な status や URL、未知のバージョン、状態ファイルの欠落を扱う単体テストを追加し、`npm test` で通ることを確認する
- [x] 1.2 記事本文からリンクを抽出する処理を実装する。Markdown のリンクと autolink、raw HTML の `<a>` を拾い、画像、コード、frontmatter、自サイト（スキームと `www` の違いを含む）、HTTP(S) 以外、重複を除外する。`https://brid.gy/publish/` 配下のリンクは通常の外部リンクとして含める。これらを固定入力の単体テストで確認し、`npm test` で通ることを確認する
- [x] 1.3 指定した git ref（例: `origin/main`）の `posts/*.md` から、既存の `source` / `target` の組を `legacy` として seed する処理を実装する。Bridgy の publish リンクも通常の組として含める。一時 git リポジトリの fixture を使い、ref に存在しない dev 専用記事が含まれないこと、生成データが決定的であることを単体テストで確認する

## 2. 外向き Webmention の配送

- [x] 2.1 target URL の取得と Webmention endpoint の発見を実装する。`Link` ヘッダ、`<link rel="webmention">`、`<a rel="webmention">`、相対 URL の解決、リダイレクト後の基準 URL、endpoint なし、タイムアウト・リダイレクト回数・本文サイズの上限を fetch モックの単体テストで確認する
- [x] 2.2 endpoint への form-urlencoded POST と結果分類を実装する。`source` に記事の canonical URL、`target` にリンク先を入れること、2xx を `delivered`、その他の 4xx を `rejected`、408・429・5xx・通信失敗を未記録の一時失敗として扱うこと、同時実行数を制限することを fetch モックでテストし、`npm test` で通ることを確認する
- [x] 2.3 未処理の組がある記事だけ、本番の canonical URL を取得して `div.e-content` 内に target が存在することを確認してから送信対象にする処理を実装する。反映遅れの再取得、新しいリンクがまだ見えない場合に送信せず未処理で残すこと、リンクを含む公開 HTML でだけ送信することを fetch モックで確認する
- [x] 2.4 全公開記事の未処理の組を処理し、結果を `outbound-webmentions.json` に決定的に保存するオーケストレーションを実装する。既存の `legacy`、変更のない再実行、新規リンクの追加、一時失敗後の再試行で、成功済みの組を再送せず、一時失敗は未記録のまま非ゼロ終了し、記事本文を書き換えないことを単体テストで確認する

## 3. 公開ワークフローと移行

- [x] 3.1 `.github/workflows/nextjs.yml` に deploy 成功後へ `notify` ジョブを追加し、Node.js 22 と `contents: write` だけで送信処理を実行する。状態に差分があるときだけ bot 名義で commit / push し、競合時は rebase を再試行する。送信が一時失敗で終了しても解決済みの状態は commit してから job を失敗にする。workflow の構文・job 依存・権限を確認し、関連する単体テストが `npm test` で通ることを確認する
- [x] 3.2 変更前の `origin/main` を対象に seed を生成し、`lib/data/outbound-webmentions.json` を書き出す。seed の一覧出力で dev 専用の下書きが含まれないこと、既存の main 記事（Bridgy の publish リンクを含む）に未処理の組が残らないことを確認する
- [x] 3.3 `template/WebMentionLink.md`、`template/SendSheare all.md`、`template/SendSheare Mastodon.md` を削除し、Bridgy の空リンク用テンプレートは残す。テンプレートに webmention.app へのリンクと Bridgy への送信処理が残らないことを確認する
- [x] 3.4 README に、公開後の自動処理、状態ファイルの場所、失敗時に `nextjs.yml` を手動起動して再試行する手順、seed を `origin/main` から作る制約を追記する。返信 URL の自動表示は対象外であることも明記する。記載したコマンドと workflow の名前が実装と一致することを確認する

## 4. 統合検証

- [x] 4.1 `npm run typecheck`、`npm run lint`、`npm test`、`npm run build` を実行し、すべて成功することを確認する。単体テストが実際の外部サイトへ接続しないことも確認する
- [x] 4.2 ローカルの模擬 HTTP サーバと fetch を使い、seed 適用後に新しい組だけが処理されること、外向き Webmention が1回だけ POST され、再実行時に再送されないこと、一時失敗が未処理のまま再試行対象になることを結合テストで確認する。テストが実際の外部サイトへ接続しないことを確認する

## Workflow follow-up

- 実装とレビューが終わったら、通常の出版操作として `dev` を `main` へ merge する。初回デプロイ後に過去記事への送信・共有がなく、状態ファイルに想定外の差分がないことを Actions ログと commit で確認する。
- 次に該当する記事を公開したとき、外向き Webmention が1回だけ送信され、Bridgy の publish リンクがある場合はその通常送信で共有が起動することを確認する。再デプロイで再送されないこと、返信 URL が自動表示されないことも確認する。一時失敗が残った場合は `nextjs.yml` を手動起動して再試行し、成功済みの組が再送されないことを確認する。
- 実装とレビューの要件を満たした後に change を archive し、アーカイブ結果を確認する。
