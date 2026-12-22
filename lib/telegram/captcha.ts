import "server-only";
import { randomBytes } from "node:crypto";
import { kvDel, kvGet, kvIncr, kvSadd, kvSet, kvSetNx, kvSismember } from "@/lib/leads/kv";
import { deleteMessage, sendMessage, sendPhotoFile, type InlineButton } from "./api";
import { ANSWER_LENGTH, drawCaptcha } from "./captchaImage";

/**
 * "Are you human?" check in the private chat: type the digits that stand inside
 * the named shape on a picture. Asked once to get into the bot, and again for
 * every request (заявка). The managers' group is not checked.
 * TELEGRAM_CAPTCHA=off turns it off.
 */

export const CAPTCHA_ENABLED = process.env.TELEGRAM_CAPTCHA !== "off";

/** Who passed the entry check. A new key makes everyone pass again (v2: the picture captcha, December 2026). */
const PASSED_KEY = "icg:tg:human:v2";

const CHALLENGE_TTL = 600; // 10 minutes to answer
const MAX_TRIES = 4;
const BLOCK_TTL = 900; // 15 minutes after MAX_TRIES wrong answers
const MAX_PICTURES = 15; // per person per hour

type Purpose = "enter" | "lead";

type Challenge = {
  /** One-time id, so that one right answer can't be used twice. */
  id: string;
  purpose: Purpose;
  answer: string;
  /** /start payload to carry on with once in (e.g. "new", "lead_…"). */
  payload: string;
  messageId: number;
};

const challengeKey = (userId: number) => `icg:tg:captcha:v2:${userId}`;
const triesKey = (userId: number) => `icg:tg:captcha:tries:${userId}`;
const picturesKey = (userId: number) => `icg:tg:captcha:pictures:${userId}`;
const usedKey = (id: string) => `icg:tg:captcha:used:${id}`;

export const REFRESH = "c:new";
export const BLOCKED_TEXT = "⛔️ Слишком много попыток. Подождите немного и попробуйте снова: 15 минут после неверных ответов, до часа — если много раз меняли картинку.";

async function getChallenge(userId: number): Promise<Challenge | null> {
  const raw = await kvGet(challengeKey(userId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Challenge;
  } catch {
    return null;
  }
}

export async function isHuman(userId: number) {
  if (!CAPTCHA_ENABLED) return true;
  return kvSismember(PASSED_KEY, String(userId));
}

/** Too many wrong answers or pictures. The counters expire by themselves. */
export async function isBlocked(userId: number) {
  const [tries, pictures] = await Promise.all([kvGet(triesKey(userId)), kvGet(picturesKey(userId))]);
  return Number(tries ?? 0) >= MAX_TRIES || Number(pictures ?? 0) >= MAX_PICTURES;
}

/** Sends a new picture in place of the previous one. False when the person is blocked. */
export async function askCaptcha(chatId: number, userId: number, purpose: Purpose, options: { payload?: string; note?: string } = {}) {
  if (await isBlocked(userId)) return false;
  await kvIncr(picturesKey(userId), 3600);

  const previous = await getChallenge(userId);
  const { png, answer, where } = await drawCaptcha();
  const html = [
    ...(options.note ? [options.note, ""] : []),
    purpose === "lead" ? "🤖 <b>Последний шаг: проверка, что вы не робот</b>" : "🤖 <b>Проверка, что вы не робот</b>",
    "",
    `Напишите ${ANSWER_LENGTH} цифры, которые стоят <b>${where}</b>, — слева направо.`,
  ].join("\n");
  const buttons: InlineButton[] = [{ text: "🔄 Другая картинка", callback_data: REFRESH }];
  if (purpose === "lead") buttons.push({ text: "✕ Отмена", callback_data: "w:cancel" });

  const sent = await sendPhotoFile(chatId, png, html, { reply_markup: { inline_keyboard: [buttons] } });
  const challenge: Challenge = {
    id: randomBytes(9).toString("base64url"),
    purpose,
    answer,
    payload: options.payload || (previous?.purpose === purpose ? previous.payload : ""),
    messageId: sent.message_id,
  };
  await kvSet(challengeKey(userId), JSON.stringify(challenge), CHALLENGE_TTL);
  if (previous) await deleteMessage(chatId, previous.messageId);
  return true;
}

/** Drops the open challenge, if any (e.g. the request was cancelled). */
export async function dropCaptcha(chatId: number, userId: number) {
  const challenge = await getChallenge(userId);
  if (!challenge) return;
  await kvDel(challengeKey(userId));
  await deleteMessage(chatId, challenge.messageId);
}

export type CaptchaResult = { status: "passed"; payload: string } | { status: "asked" | "blocked" };

/** Checks what the person typed. A wrong or expired answer brings a new picture. */
export async function answerCaptcha(chatId: number, userId: number, purpose: Purpose, text: string): Promise<CaptchaResult> {
  if (await isBlocked(userId)) return { status: "blocked" };

  const again = async (note?: string): Promise<CaptchaResult> => ({ status: (await askCaptcha(chatId, userId, purpose, { note })) ? "asked" : "blocked" });

  const challenge = await getChallenge(userId);
  if (!challenge || challenge.purpose !== purpose) return again(purpose === "lead" ? "⌛️ Прошлая картинка устарела — вот новая." : undefined);

  const digits = text.replace(/[\s,.-]/g, "");
  if (!/^\d+$/.test(digits)) {
    await sendMessage(chatId, `Сначала пройдите проверку: напишите ${ANSWER_LENGTH} цифры с картинки выше 👆`);
    return { status: "asked" };
  }

  // Counted before comparing, so that a burst of parallel guesses can't get past the limit.
  const tries = await kvIncr(triesKey(userId), BLOCK_TTL);
  if (tries > MAX_TRIES) return { status: "blocked" };

  if (digits === challenge.answer) {
    // The same right answer sent twice at once: the first one is already being handled.
    if (!(await kvSetNx(usedKey(challenge.id), "1", CHALLENGE_TTL))) return { status: "asked" };
    if (purpose === "enter") await kvSadd(PASSED_KEY, String(userId));
    await Promise.all([kvDel(challengeKey(userId)), kvDel(triesKey(userId)), deleteMessage(chatId, challenge.messageId)]);
    return { status: "passed", payload: challenge.payload };
  }

  if (tries >= MAX_TRIES) {
    await dropCaptcha(chatId, userId);
    await sendMessage(chatId, BLOCKED_TEXT);
    return { status: "blocked" };
  }
  return again(`❌ Неверно. Осталось попыток: ${MAX_TRIES - tries}`);
}

/**
 * A message from someone who hasn't got in yet. `startPayload` is set for /start
 * (a fresh picture); any other text is taken as the answer.
 */
export async function entryGate(chatId: number, userId: number, text: string, startPayload: string | null): Promise<CaptchaResult> {
  if (startPayload === null) return answerCaptcha(chatId, userId, "enter", text);
  if (await askCaptcha(chatId, userId, "enter", { payload: startPayload })) return { status: "asked" };
  // Only /start gets a reply while blocked, so a flood doesn't make the bot flood back.
  await sendMessage(chatId, BLOCKED_TEXT);
  return { status: "blocked" };
}
