import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { kvDel, kvGet, kvSadd, kvSet, kvSismember } from "@/lib/leads/kv";
import { answerCallback, deleteMessage, editMessage, sendMessage, type InlineButton, type TgCallbackQuery } from "./api";

/**
 * "Are you human?" check for new people in the private chat: pick the button
 * with the named picture. Passed once per account; managers' group is not checked.
 * People who used the bot before the check appeared are already in USERS and pass.
 * TELEGRAM_CAPTCHA=off turns it off.
 */

export const CAPTCHA_ENABLED = process.env.TELEGRAM_CAPTCHA !== "off";

/** Everyone who got through to the bot: the "passed" mark. */
export const USERS_KEY = "icg:tg:users";

// The picture is named in words only, so a script can't match the text to a button.
const ITEMS: [emoji: string, name: string][] = [
  ["🍎", "яблоком"],
  ["🚗", "машиной"],
  ["🐱", "котом"],
  ["🏠", "домом"],
  ["⭐", "звездой"],
  ["⚽", "мячом"],
  ["🌸", "цветком"],
  ["🐟", "рыбой"],
  ["🔑", "ключом"],
  ["⌚", "часами"],
  ["☂️", "зонтом"],
  ["🌙", "луной"],
  ["🎸", "гитарой"],
  ["✈️", "самолётом"],
];

const OPTIONS = 6;
const CHALLENGE_TTL = 600; // 10 minutes to answer
const MAX_TRIES = 3;
const BLOCK_TTL = 900; // 15 minutes after MAX_TRIES wrong answers

type Challenge = {
  /** Callback token of the right button. */
  answer: string;
  /** /start payload to carry on with once passed (e.g. "new", "lead_…"). */
  payload: string;
  tries: number;
  messageId?: number;
};

const challengeKey = (userId: number) => `icg:tg:captcha:${userId}`;
const blockKey = (userId: number) => `icg:tg:captcha:block:${userId}`;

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
  return kvSismember(USERS_KEY, String(userId));
}

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Sends a new challenge, or replaces the one in `messageId`. */
async function ask(chatId: number, userId: number, payload: string, tries: number, messageId?: number) {
  const options = shuffle(ITEMS).slice(0, OPTIONS);
  const right = options[randomInt(OPTIONS)];
  let answer = "";
  const buttons: InlineButton[] = options.map((item) => {
    const token = randomBytes(4).toString("hex");
    if (item === right) answer = token;
    return { text: item[0], callback_data: `c:${token}` };
  });

  const html = [
    "🤖 <b>Проверка, что вы не робот</b>",
    "",
    `Нажмите на кнопку с <b>${right[1]}</b>.`,
    ...(tries > 0 ? ["", `<i>Неверно. Осталось попыток: ${MAX_TRIES - tries}</i>`] : []),
  ].join("\n");
  const reply_markup = { inline_keyboard: [buttons.slice(0, 3), buttons.slice(3)] };

  if (messageId) await editMessage(chatId, messageId, html, { reply_markup });
  else messageId = (await sendMessage(chatId, html, { reply_markup })).message_id;

  await kvSet(challengeKey(userId), JSON.stringify({ answer, payload, tries, messageId } satisfies Challenge), CHALLENGE_TTL);
}

const BLOCKED_TEXT = "⛔️ Слишком много неверных ответов. Попробуйте снова через 15 минут — отправьте /start.";

/**
 * A message from someone who hasn't passed yet. `startPayload` is set for /start
 * (a fresh challenge); other messages get a reminder while a challenge is open.
 */
export async function captchaGate(chatId: number, userId: number, startPayload: string | null) {
  if (await kvGet(blockKey(userId))) {
    // Stay quiet on everything but /start, so a flood doesn't make the bot flood back.
    if (startPayload !== null) await sendMessage(chatId, BLOCKED_TEXT);
    return;
  }
  const pending = await getChallenge(userId);
  if (pending && startPayload === null) {
    await sendMessage(chatId, "Сначала пройдите проверку — нажмите нужную кнопку выше 👆\nПотерялась? Отправьте /start.");
    return;
  }
  if (pending?.messageId) await deleteMessage(chatId, pending.messageId);
  await ask(chatId, userId, startPayload || pending?.payload || "", pending?.tries ?? 0);
}

/** A press on a challenge button. Returns the /start payload to carry on with when passed. */
export async function checkCaptcha(query: TgCallbackQuery): Promise<{ payload: string } | null> {
  const user = query.from;
  const message = query.message;
  const chatId = message?.chat.id ?? user.id;
  const token = (query.data ?? "").slice(2);
  const challenge = await getChallenge(user.id);

  if (!challenge) {
    if (await isHuman(user.id)) {
      await answerCallback(query.id, "Проверка уже пройдена");
      return null;
    }
    await answerCallback(query.id, "Проверка устарела — вот новая");
    await captchaGate(chatId, user.id, "");
    return null;
  }

  // A button from an older challenge message.
  if (message && challenge.messageId && message.message_id !== challenge.messageId) {
    await answerCallback(query.id, "Эта проверка устарела — используйте последнюю");
    return null;
  }

  if (token === challenge.answer) {
    await kvSadd(USERS_KEY, String(user.id));
    await kvDel(challengeKey(user.id));
    await answerCallback(query.id, "Спасибо!");
    if (challenge.messageId) await editMessage(chatId, challenge.messageId, "✅ Проверка пройдена");
    return { payload: challenge.payload };
  }

  const tries = challenge.tries + 1;
  if (tries >= MAX_TRIES) {
    await kvSet(blockKey(user.id), "1", BLOCK_TTL);
    await kvDel(challengeKey(user.id));
    await answerCallback(query.id, "Неверно");
    if (challenge.messageId) await editMessage(chatId, challenge.messageId, BLOCKED_TEXT);
    return null;
  }
  await answerCallback(query.id, "Неверно, попробуйте ещё раз");
  await ask(chatId, user.id, challenge.payload, tries, challenge.messageId);
  return null;
}
