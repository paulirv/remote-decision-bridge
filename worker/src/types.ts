export interface Env {
  QUESTIONS: KVNamespace;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID: string;
  /**
   * Recipient allow-list: a JSON object mapping a declared recipient id to its
   * Telegram chat id, e.g. {"paul":"7847771855","ops":"-100123"}. Set as a
   * secret (`wrangler secret put TELEGRAM_RECIPIENTS`). A request's
   * `recipients` may only name ids listed here.
   */
  TELEGRAM_RECIPIENTS?: string;
  /**
   * Who may answer a question: Telegram user ids, comma-separated. Set as a
   * secret. Unset or empty, no answer is accepted.
   */
  ALLOWED_TELEGRAM_USER_IDS?: string;
  /**
   * Where an answer may come from: Telegram chat ids, comma-separated. Set as
   * a secret. Unset or empty, no answer is accepted.
   */
  ALLOWED_TELEGRAM_CHAT_IDS?: string;
  BRIDGE_SECRET: string;
  /**
   * The `secret_token` given to Telegram's setWebhook. Required: the webhook
   * answers 503 without it. Optional in the type only because a deployment can
   * be missing it.
   */
  WEBHOOK_SECRET?: string;
}

export interface QuestionPayload {
  text: string;
  options: string[];
  sessionId: string;
  project?: string;
  timeout?: number; // seconds, default 600
  recipients?: string[]; // declared recipient ids; absent = TELEGRAM_CHAT_ID
}

export interface DeliveredMessage {
  chatId: string;
  messageId: number;
}

export interface StoredQuestion {
  id: string;
  text: string;
  options: string[];
  sessionId: string;
  project?: string;
  telegramMessageId?: number; // first delivered message (kept for pre-recipient readers)
  messages?: DeliveredMessage[]; // every chat the question reached
  createdAt: string;
  answeredAt?: string;
  answer?: string;
}

export type NotifySeverity = 'info' | 'warning' | 'error';

export interface NotifyPayload {
  text: string;
  sessionId: string;
  project?: string;
  severity?: NotifySeverity;
  recipients?: string[]; // declared recipient ids; absent = TELEGRAM_CHAT_ID
}
