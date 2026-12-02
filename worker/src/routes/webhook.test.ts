import { describe, it, expect, vi, beforeEach } from 'vitest';
import app from '../index.js';

const mockKV = {
  put: vi.fn(),
  get: vi.fn(),
  delete: vi.fn(),
};

const ENV = {
  QUESTIONS: mockKV as unknown as KVNamespace,
  TELEGRAM_BOT_TOKEN: 'test-token',
  TELEGRAM_CHAT_ID: '12345',
  BRIDGE_SECRET: 'test-secret',
  WEBHOOK_SECRET: 'hook-secret',
  ALLOWED_TELEGRAM_USER_IDS: '777',
  ALLOWED_TELEGRAM_CHAT_IDS: '12345',
};

const WEBHOOK_HEADERS = {
  'Content-Type': 'application/json',
  'X-Telegram-Bot-Api-Secret-Token': 'hook-secret',
};

beforeEach(() => {
  vi.resetAllMocks();
  // Mock Telegram API calls (answerCallbackQuery, sendMessage for confirmations)
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 })),
  );
});

const storedQuestion = JSON.stringify({
  id: 'q1',
  text: 'Pick a color',
  options: ['Red', 'Blue', 'Green'],
  sessionId: 's1',
  telegramMessageId: 42,
  createdAt: '2026-02-13T00:00:00Z',
});

describe('POST /webhook/telegram — button taps', () => {
  it('stores answer from button tap', async () => {
    mockKV.get.mockResolvedValue(storedQuestion);

    const res = await app.request(
      '/webhook/telegram',
      {
        method: 'POST',
        headers: WEBHOOK_HEADERS,
        body: JSON.stringify({
          callback_query: {
            id: 'cb1',
            data: 'q1:1',
            from: { id: 777 },
            message: { chat: { id: 12345 } },
          },
        }),
      },
      ENV,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);

    // Should store the answer
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const putCall = mockKV.put.mock.calls.find((c: any) => c[0] === 'q:q1');
    expect(putCall).toBeDefined();
    const stored = JSON.parse(putCall![1] as string);
    expect(stored.answer).toBe('Blue'); // index 1
    expect(stored.answeredAt).toBeDefined();
  });

  it('sets pending state for freetext selection', async () => {
    mockKV.get.mockResolvedValue(storedQuestion);

    const res = await app.request(
      '/webhook/telegram',
      {
        method: 'POST',
        headers: WEBHOOK_HEADERS,
        body: JSON.stringify({
          callback_query: {
            id: 'cb2',
            data: 'q1:freetext',
            from: { id: 777 },
            message: { chat: { id: 12345 } },
          },
        }),
      },
      ENV,
    );

    expect(res.status).toBe(200);
    expect(mockKV.put).toHaveBeenCalledWith('pending:12345', 'q1', { expirationTtl: 600 });
  });

  it('sends threaded confirmation reply after button tap', async () => {
    mockKV.get.mockResolvedValue(storedQuestion);

    await app.request(
      '/webhook/telegram',
      {
        method: 'POST',
        headers: WEBHOOK_HEADERS,
        body: JSON.stringify({
          callback_query: {
            id: 'cb3',
            data: 'q1:0',
            from: { id: 777 },
            message: { chat: { id: 12345 } },
          },
        }),
      },
      ENV,
    );

    // fetch called for: answerCallbackQuery + sendMessage (confirmation)
    const fetchCalls = (fetch as ReturnType<typeof vi.fn>).mock.calls;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const confirmationCall = fetchCalls.find(
      (c: any) =>
        c[0].includes('sendMessage') && c[1]?.body?.toString().includes('reply_to_message_id'),
    );
    expect(confirmationCall).toBeDefined();
  });
});

describe('POST /webhook/telegram — free text replies', () => {
  it('stores free text answer when pending question exists', async () => {
    mockKV.get.mockImplementation((key: string) => {
      if (key === 'pending:12345') return Promise.resolve('q1');
      if (key === 'q:q1') return Promise.resolve(storedQuestion);
      return Promise.resolve(null);
    });

    const res = await app.request(
      '/webhook/telegram',
      {
        method: 'POST',
        headers: WEBHOOK_HEADERS,
        body: JSON.stringify({
          message: {
            from: { id: 777 },
            chat: { id: 12345 },
            text: 'Use option C instead',
          },
        }),
      },
      ENV,
    );

    expect(res.status).toBe(200);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const putCall = mockKV.put.mock.calls.find((c: any) => c[0] === 'q:q1');
    expect(putCall).toBeDefined();
    const stored = JSON.parse(putCall![1] as string);
    expect(stored.answer).toBe('Use option C instead');

    // Should clean up pending state
    expect(mockKV.delete).toHaveBeenCalledWith('pending:12345');
  });

  it('ignores text messages without pending question', async () => {
    mockKV.get.mockResolvedValue(null);

    const res = await app.request(
      '/webhook/telegram',
      {
        method: 'POST',
        headers: WEBHOOK_HEADERS,
        body: JSON.stringify({
          message: {
            from: { id: 777 },
            chat: { id: 12345 },
            text: 'Random message',
          },
        }),
      },
      ENV,
    );

    expect(res.status).toBe(200);
    expect(mockKV.put).not.toHaveBeenCalled();
  });
});

describe('POST /webhook/telegram — origin check', () => {
  const tap = JSON.stringify({
    callback_query: { id: 'cb9', data: 'q1:1', from: { id: 777 }, message: { chat: { id: 12345 } } },
  });
  const post = (headers: Record<string, string>, env: object = ENV) =>
    app.request('/webhook/telegram', { method: 'POST', headers, body: tap }, env);

  beforeEach(() => {
    mockKV.get.mockResolvedValue(storedQuestion);
  });

  it('refuses every update when no webhook secret is configured', async () => {
    const { WEBHOOK_SECRET: _unset, ...noSecret } = ENV;
    const res = await post({ 'Content-Type': 'application/json' }, noSecret);

    expect(res.status).toBe(503);
    expect(mockKV.put).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses an update that carries no secret header', async () => {
    const res = await post({ 'Content-Type': 'application/json' });

    expect(res.status).toBe(403);
    expect(mockKV.put).not.toHaveBeenCalled();
  });

  it('refuses a wrong secret, including a prefix and an extension of the right one', async () => {
    for (const wrong of ['nope', 'hook-secre', 'hook-secret-and-more']) {
      const res = await post({ ...WEBHOOK_HEADERS, 'X-Telegram-Bot-Api-Secret-Token': wrong });
      expect(res.status).toBe(403);
    }
    expect(mockKV.put).not.toHaveBeenCalled();
  });

  it('accepts the right secret', async () => {
    const res = await post(WEBHOOK_HEADERS);

    expect(res.status).toBe(200);
    expect(mockKV.put).toHaveBeenCalled();
  });
});

describe('POST /webhook/telegram — who may answer', () => {
  const send = (update: object, env: object = ENV) =>
    app.request('/webhook/telegram', { method: 'POST', headers: WEBHOOK_HEADERS, body: JSON.stringify(update) }, env);
  const tap = (userId: number | undefined, chatId: number, data = 'q1:1') => ({
    callback_query: { id: 'cb', data, ...(userId === undefined ? {} : { from: { id: userId } }), message: { chat: { id: chatId } } },
  });
  const text = (userId: number, chatId: number) => ({
    message: { from: { id: userId }, chat: { id: chatId }, text: 'my answer' },
  });
  const pendingStore = (key: string) =>
    Promise.resolve(key === 'pending:12345' ? 'q1' : key === 'q:q1' ? storedQuestion : null);
  const untouched = () => {
    expect(mockKV.put).not.toHaveBeenCalled();
    expect(mockKV.delete).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    mockKV.get.mockResolvedValue(storedQuestion);
  });

  it('ignores a tap from a user who is not allow-listed, in the right chat', async () => {
    const res = await send(tap(999, 12345));
    expect(res.status).toBe(200);
    untouched();
  });

  it('ignores a tap that names no user', async () => {
    await send(tap(undefined, 12345));
    untouched();
  });

  it('ignores an allow-listed user tapping in a chat that is not allow-listed', async () => {
    await send(tap(777, 55555));
    untouched();
  });

  it('ignores a tap in an allow-listed chat the question was not sent to', async () => {
    await send(tap(777, 444), { ...ENV, ALLOWED_TELEGRAM_CHAT_IDS: '12345, 444' });
    untouched();
  });

  it('does not let another user open a free-text answer', async () => {
    await send(tap(999, 12345, 'q1:freetext'));
    untouched();
  });

  it('ignores a free-text reply from another user and keeps the question pending', async () => {
    mockKV.get.mockImplementation(pendingStore);
    await send(text(999, 12345));
    untouched();

    await send(text(777, 12345));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const putCall = mockKV.put.mock.calls.find((c: any) => c[0] === 'q:q1');
    expect(JSON.parse(putCall![1] as string).answer).toBe('my answer');
  });

  it('accepts nobody when an allow-list is unset or empty', async () => {
    const { ALLOWED_TELEGRAM_USER_IDS: _u, ...noUsers } = ENV;
    await send(tap(777, 12345), noUsers);
    await send(tap(777, 12345), { ...ENV, ALLOWED_TELEGRAM_CHAT_IDS: '' });
    untouched();
  });

  it('accepts each of several allow-listed users', async () => {
    const res = await send(tap(888, 12345), { ...ENV, ALLOWED_TELEGRAM_USER_IDS: '777,888' });
    expect(res.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const putCall = mockKV.put.mock.calls.find((c: any) => c[0] === 'q:q1');
    expect(JSON.parse(putCall![1] as string).answer).toBe('Blue');
  });
});
