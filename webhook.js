// LINE公式アカウントと Dify チャットボットをつなぐ中継サーバーです。
// 流れ: LINEで受信 → 署名を確認 → Difyに質問 → LINEに返信

import { createHmac, timingSafeEqual } from "node:crypto";

// Dify が失敗したときにユーザーへ返す文言
const BUSY_MESSAGE =
  "ただいま混み合っています。しばらくしてからもう一度お試しください。";
// 画像・スタンプが来たときに返す文言
const TEXT_ONLY_MESSAGE = "文字でご質問ください";

const LINE_REPLY_URL = "https://api.line.me/v2/bot/message/reply";
// LINEのテキストメッセージは5000文字まで
const MAX_TEXT_LENGTH = 5000;

// ブラウザで URL を開いたときの動作確認用
export function GET() {
  return new Response("OK", {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

// LINE の Webhook は必ず POST で届きます
export async function POST(request) {
  let rawBody = "";
  try {
    // 署名の計算には、JSONに変換する前の「生の文字列」が必要です
    rawBody = await request.text();
  } catch (error) {
    console.error("リクエスト本文を読めませんでした:", error);
    return textResponse("OK", 200);
  }

  const signature = request.headers.get("x-line-signature");
  if (!isValidLineSignature(rawBody, signature)) {
    return textResponse("Unauthorized", 401);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch (error) {
    // 署名は合っているが中身が壊れている場合。LINEが再送しないよう 200 を返します
    console.error("JSONの解析に失敗しました:", error);
    return textResponse("OK", 200);
  }

  const events = Array.isArray(payload.events) ? payload.events : [];
  for (const event of events) {
    try {
      await handleEvent(event);
    } catch (error) {
      // 1件失敗しても、ほかのイベントと LINE への 200 応答は続けます
      console.error("イベント処理でエラー:", error);
    }
  }

  return textResponse("OK", 200);
}

// LINE_CHANNEL_SECRET で HMAC-SHA256 を計算し、ヘッダーの署名と一致するか見ます
function isValidLineSignature(rawBody, signature) {
  const channelSecret = process.env.LINE_CHANNEL_SECRET;
  if (!channelSecret || !signature) return false;

  const expected = createHmac("sha256", channelSecret)
    .update(rawBody)
    .digest("base64");

  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== signatureBuffer.length) return false;

  return timingSafeEqual(expectedBuffer, signatureBuffer);
}

async function handleEvent(event) {
  // メッセージ以外（友だち追加など）は何もしません
  if (!event || event.type !== "message" || !event.message || !event.replyToken) {
    return;
  }

  const messageType = event.message.type;

  if (messageType === "text") {
    const userId = lineUserId(event);
    const answer = await askDify(event.message.text ?? "", userId);
    await replyToLine(event.replyToken, answer);
    return;
  }

  if (messageType === "image" || messageType === "sticker") {
    await replyToLine(event.replyToken, TEXT_ONLY_MESSAGE);
  }
}

// Dify に渡すユーザー識別子。個人チャット以外ではグループIDなどを使います
function lineUserId(event) {
  const source = event.source ?? {};
  return source.userId || source.groupId || source.roomId || "anonymous";
}

async function askDify(query, userId) {
  const apiUrl = process.env.DIFY_API_URL;
  const apiKey = process.env.DIFY_API_KEY;
  if (!apiUrl || !apiKey) {
    console.error("DIFY_API_URL または DIFY_API_KEY が未設定です");
    return BUSY_MESSAGE;
  }

  // 末尾の / があってもなくても同じURLになるようにします
  const endpoint = `${apiUrl.replace(/\/+$/, "")}/chat-messages`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inputs: {},
        query,
        response_mode: "blocking",
        user: userId,
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      console.error("Dify API エラー:", response.status, detail);
      return BUSY_MESSAGE;
    }

    const data = await response.json();
    if (typeof data.answer !== "string" || data.answer.trim() === "") {
      console.error("Dify の応答に answer がありません");
      return BUSY_MESSAGE;
    }

    return limitText(data.answer);
  } catch (error) {
    console.error("Dify への通信に失敗しました:", error);
    return BUSY_MESSAGE;
  }
}

async function replyToLine(replyToken, text) {
  const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!accessToken) {
    console.error("LINE_CHANNEL_ACCESS_TOKEN が未設定です");
    return;
  }

  try {
    const response = await fetch(LINE_REPLY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        replyToken,
        messages: [
          {
            type: "text",
            text: limitText(text),
          },
        ],
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      console.error("LINE 返信エラー:", response.status, detail);
    }
  } catch (error) {
    console.error("LINE への返信に失敗しました:", error);
  }
}

function limitText(text) {
  const characters = Array.from(String(text ?? ""));
  if (characters.length <= MAX_TEXT_LENGTH) return characters.join("");
  return characters.slice(0, MAX_TEXT_LENGTH).join("");
}

function textResponse(body, status) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
