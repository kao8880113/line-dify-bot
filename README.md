# LINE × Dify 中継サーバー

LINE公式アカウントに届いたメッセージを Dify のチャットボットへ渡し、その答えを LINE に返すためのサーバーです。Vercel に置いて使います。

```text
ユーザーがLINEで送信
    ↓
/api/webhook が受け取る（署名を確認）
    ↓
Dify の /chat-messages に質問を送る
    ↓
返ってきた answer を LINE に返信
```

文字以外の画像・スタンプには「文字でご質問ください」と返します。Dify がエラーのときは「ただいま混み合っています。しばらくしてからもう一度お試しください。」と返します。

## 必要なもの

- [LINE公式アカウント](https://www.linebiz.com/jp/)（Messaging API が使えるもの）
- [LINE Developers](https://developers.line.biz/console/) のチャネル
- [Dify](https://dify.ai/) で公開したチャットボット（API キーが発行できる状態）
- [Vercel](https://vercel.com/) のアカウント
- GitHub アカウント（Vercel に上げるため）

## ファイルの役割

| ファイル | 役割 |
| --- | --- |
| `api/webhook.js` | LINE からの受信、Dify への問い合わせ、LINE への返信 |
| `vercel.json` | この関数の最大実行時間を 60 秒にする |
| `.env.example` | 必要な環境変数の名前だけを書いた見本 |
| `.gitignore` | `.env`（秘密情報）を Git に含めないための設定 |

秘密の値はコードに書きません。Vercel の環境変数に入れます。

## 1. LINE の鍵を控える

1. [LINE Developers コンソール](https://developers.line.biz/console/) を開く
2. 対象のプロバイダー → Messaging API チャネルを開く
3. **チャネル基本設定** の「Channel secret」をコピーする → `LINE_CHANNEL_SECRET`
4. **Messaging API設定** の「チャネルアクセストークン（長期）」を発行してコピーする → `LINE_CHANNEL_ACCESS_TOKEN`

Webhook URL は、このあと Vercel のアドレスが決まってから設定します。

## 2. Dify の鍵を控える

1. Dify でチャットボットのアプリを開く
2. 左のメニューから **API アクセス**（または「公開」→ API）を開く
3. API キーを発行する → `DIFY_API_KEY`
4. API のベース URL を控える → `DIFY_API_URL`

クラウド版の例:

```text
https://api.dify.ai/v1
```

自分で立てた Dify の例:

```text
https://あなたのドメイン/v1
```

末尾は `/v1` までにします。`/chat-messages` はサーバー側で付けます。

## 3. GitHub に上げる

このフォルダを GitHub の新しいリポジトリに push します。`.env` は作っても `.gitignore` によりコミットされません。鍵は GitHub に置かないでください。

## 4. Vercel にデプロイする

1. [Vercel](https://vercel.com/) にログインし、**Add New… → Project**
2. さきほどの GitHub リポジトリを Import する
3. Framework Preset は **Other** のままでよいです
4. **Environment Variables** に次の 4 つを追加する（値は空にしない）

| 名前 | 入れるもの |
| --- | --- |
| `LINE_CHANNEL_SECRET` | チャネルシークレット |
| `LINE_CHANNEL_ACCESS_TOKEN` | チャネルアクセストークン（長期） |
| `DIFY_API_KEY` | Dify の API キー |
| `DIFY_API_URL` | 例: `https://api.dify.ai/v1` |

5. Deploy する
6. 終わったら表示される URL（例: `https://line-dify-bot.vercel.app`）を控える

ブラウザで次のアドレスを開き、画面に `OK` と出ればサーバーは動いています。

```text
https://あなたのプロジェクト.vercel.app/api/webhook
```

Dify の返答待ちで処理が長くなっても切れにくいよう、`vercel.json` でこの関数の最大時間を 60 秒にしています。

## 5. LINE の Webhook をこのサーバーにする

1. LINE Developers の **Messaging API設定** を開く
2. Webhook URL に次を入れる

```text
https://あなたのプロジェクト.vercel.app/api/webhook
```

3. **検証** を押し、成功することを確認する
4. 「Webhookの利用」を **オン** にする

続けて [LINE Official Account Manager](https://manager.line.biz/) を開き、**設定 → 応答設定** で次のようにします。

- 応答メッセージ: **オフ**（オンだと LINE の定型文とボットが両方返します）
- Webhook: **オン**

## 6. 動作確認

公式アカウントを友だち追加し、LINE から短い文章を送ってください。Dify の答えが返信されれば完了です。

- 画像やスタンプを送ると「文字でご質問ください」と返ります
- Dify の鍵や URL が違うときは「ただいま混み合っています。しばらくしてからもう一度お試しください。」と返ります

## うまくいかないとき

Vercel のプロジェクト → **Logs**（または Deployments の Function ログ）を見ます。

| 症状 | 確認すること |
| --- | --- |
| Webhook の検証が失敗する | URL が `/api/webhook` で終わっているか。`LINE_CHANNEL_SECRET` がチャネルシークレットと一致しているか |
| `OK` は出るが LINE に返信がない | `LINE_CHANNEL_ACCESS_TOKEN`、Webhook の利用、応答設定の Webhook オン |
| 混雑のメッセージばかり返る | `DIFY_API_KEY` と `DIFY_API_URL`（末尾が `/v1`）。ログの `Dify API エラー` |
| 定型文も一緒に返る | Official Account Manager の応答メッセージをオフにする |

署名が一致しないリクエストだけ `401` を返します。それ以外（Dify の失敗を含む）は `200` を返すので、LINE が同じメッセージを何度も送り直すことはありません。

## 補足

このサーバーは会話 ID を保存しません。毎回、LINE のユーザー ID を Dify の `user` として新しい問い合わせを送ります。会話の続きを覚えてほしい場合は、Dify 側のメモリ設定か、会話 ID の保存を後から足してください。
