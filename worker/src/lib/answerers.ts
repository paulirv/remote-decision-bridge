import type { Env } from '../types.js';

/** Ids from a comma- or whitespace-separated secret. Unset or empty is no ids. */
function idList(raw: string | undefined): Set<string> {
  return new Set((raw ?? '').split(/[\s,]+/).filter((id) => /^-?\d+$/.test(id)));
}

/**
 * Whether an answer may be taken from this Telegram user in this chat.
 *
 * Both allow-lists must name it: the user id in ALLOWED_TELEGRAM_USER_IDS and
 * the chat id in ALLOWED_TELEGRAM_CHAT_IDS. An unset or empty list allows
 * nobody, so a deployment that has not declared who may answer takes no
 * answers at all.
 */
export function mayAnswer(env: Env, userId: number | undefined, chatId: number | undefined): boolean {
  if (userId === undefined || chatId === undefined) return false;
  return (
    idList(env.ALLOWED_TELEGRAM_USER_IDS).has(String(userId)) &&
    idList(env.ALLOWED_TELEGRAM_CHAT_IDS).has(String(chatId))
  );
}
