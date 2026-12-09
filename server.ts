import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { Request, Response } from 'express';

interface FirebaseCertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
}

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const firebaseConfigPath = path.resolve(
  process.cwd(),
  'firebase-applet-config.json'
);
const firebaseConfig = JSON.parse(
  fs.readFileSync(firebaseConfigPath, 'utf8')
) as { projectId: string };

let certCache: FirebaseCertCache | null = null;
const lastCodeRequestByUid = new Map<string, number>();
const CODE_COOLDOWN_MS = 5_000;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }

  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }

  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;

  certCache = {
    certs,
    expiresAt: now + Math.max(60_000, ttlMs),
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

async function verifyFirebaseIdToken(
  token: string
): Promise<VerifiedFirebaseToken> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authorization token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token header.');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Signing key not found.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signatureValid = verifier.verify(cert, signatureB64, 'base64url');
  if (!signatureValid) {
    throw new Error('Invalid token signature.');
  }

  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;

  if (payload.aud !== firebaseConfig.projectId || payload.iss !== expectedIssuer) {
    throw new Error('Token project mismatch.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new Error('Token subject missing.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication session expired. Sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Token issued-at time is invalid.');
  }
  if (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + 60) {
    throw new Error('Token auth_time is invalid.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
  };
}

function formatTelegramError(status: number, description?: string): string {
  const desc = (description || '').trim();
  if (status === 401 || /unauthorized/i.test(desc)) {
    return 'Telegram bot token is invalid (401 Unauthorized). Check TG_BOT_TOKEN.';
  }
  if (/chat not found|bot can't initiate conversation|bot was blocked/i.test(desc)) {
    return 'Telegram bot could not message that chat. Check TG_ADMIN_CHAT_ID and send /start to your bot in Telegram first.';
  }
  if (desc) {
    return `Telegram delivery failed: ${desc}`;
  }
  return `Telegram delivery failed (HTTP ${status}).`;
}

interface PhoneChangeEntry {
  requestId: string;
  uid: string;
  email: string;
  currentBeamId: string;
  command: string;
  requestedCode: string | null;
  status: 'pending_step1' | 'pending_step2' | 'confirmed' | 'cancelled' | 'expired' | 'consumed';
  createdAt: number;
  expiresAt: number;
  chatId: string;
  messageId: number | null;
  timer: ReturnType<typeof setTimeout> | null;
}

const PHONE_CHANGE_TTL_MS = 90_000;
const phoneChangeRequests = new Map<string, PhoneChangeEntry>();
let tgPollOffset = 0;
let tgPollingStarted = false;

function getTelegramEnv() {
  return {
    botToken: (
      process.env.TG_BOT_TOKEN ||
      process.env.VITE_TG_BOT_TOKEN ||
      ''
    ).trim(),
    adminChatId: (
      process.env.TG_ADMIN_CHAT_ID ||
      process.env.VITE_TG_ADMIN_CHAT_ID ||
      ''
    ).trim(),
  };
}

async function postTelegramApi(
  botToken: string,
  method: string,
  payload: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json().catch(() => null)) as Record<string, unknown> | null;
}

async function expirePhoneChangeEntry(requestId: string): Promise<void> {
  const entry = phoneChangeRequests.get(requestId);
  if (!entry) return;
  if (entry.status !== 'pending_step1' && entry.status !== 'pending_step2') return;
  entry.status = 'expired';
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }

  const { botToken } = getTelegramEnv();
  if (botToken && entry.chatId && entry.messageId) {
    await postTelegramApi(botToken, 'editMessageText', {
      chat_id: entry.chatId,
      message_id: entry.messageId,
      text: [
        'BeamCall: Запит на зміну номера протух (таймаут 90 с)',
        `Користувач: ${entry.email}`,
        `Поточний номер: ${entry.currentBeamId}`,
        `Запит: ${entry.command}`,
        `ID запиту: ${entry.requestId}`,
        'Статус: Протух (одноразовий запит закрито).',
      ].join('\n'),
      reply_markup: { inline_keyboard: [] },
    }).catch(() => undefined);
  }
}

function prunePhoneChangeEntries(): void {
  const now = Date.now();
  for (const [id, entry] of phoneChangeRequests.entries()) {
    if (
      (entry.status === 'pending_step1' || entry.status === 'pending_step2') &&
      now > entry.expiresAt
    ) {
      void expirePhoneChangeEntry(id);
    } else if (now - entry.createdAt > 15 * 60_000) {
      if (entry.timer) clearTimeout(entry.timer);
      phoneChangeRequests.delete(id);
    }
  }
}

async function processTelegramCallbackQuery(cb: {
  id?: string;
  data?: string;
  message?: { chat?: { id?: number | string } };
}): Promise<void> {
  const { botToken, adminChatId } = getTelegramEnv();
  if (!botToken || !adminChatId || !cb.id) return;

  if (String(cb.message?.chat?.id ?? '') !== String(adminChatId)) {
    await postTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: cb.id,
      text: 'Неавторизований чат.',
      show_alert: true,
    }).catch(() => undefined);
    return;
  }

  const rawData = String(cb.data || '');
  const idx = rawData.indexOf(':');
  if (idx <= 0) return;

  const action = rawData.slice(0, idx);
  const requestId = rawData.slice(idx + 1);
  const entry = phoneChangeRequests.get(requestId);

  if (!entry) {
    await postTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: cb.id,
      text: 'Запит не знайдено або вже завершено.',
    }).catch(() => undefined);
    return;
  }

  if (
    Date.now() > entry.expiresAt &&
    (entry.status === 'pending_step1' || entry.status === 'pending_step2')
  ) {
    await expirePhoneChangeEntry(requestId);
    await postTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: cb.id,
      text: 'Час очікування (90 с) вичерпано.',
      show_alert: true,
    }).catch(() => undefined);
    return;
  }

  if (entry.status !== 'pending_step1' && entry.status !== 'pending_step2') {
    await postTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: cb.id,
      text: 'Цей одноразовий запит вже використано або скасовано.',
    }).catch(() => undefined);
    return;
  }

  if (action === 'pcx') {
    entry.status = 'cancelled';
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    await postTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: cb.id,
      text: 'Запит скасовано.',
    }).catch(() => undefined);
    await postTelegramApi(botToken, 'editMessageText', {
      chat_id: entry.chatId,
      message_id: entry.messageId,
      text: [
        'BeamCall: Запит на зміну номера скасовано',
        `Користувач: ${entry.email}`,
        `Поточний номер: ${entry.currentBeamId}`,
        `Запит: ${entry.command}`,
        `ID запиту: ${entry.requestId}`,
      ].join('\n'),
      reply_markup: { inline_keyboard: [] },
    }).catch(() => undefined);
    return;
  }

  if (action === 'pc1' && entry.status === 'pending_step1') {
    entry.status = 'pending_step2';
    await postTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: cb.id,
      text: 'Крок 1 пройдено. Підтвердьте остаточно.',
    }).catch(() => undefined);
    await postTelegramApi(botToken, 'editMessageText', {
      chat_id: entry.chatId,
      message_id: entry.messageId,
      text: [
        'УВАГА: Попередній прив’язаний номер буде замінено / відв’язано!',
        `Користувач: ${entry.email}`,
        `Поточний номер: ${entry.currentBeamId}`,
        `Запитуване значення: ${entry.requestedCode || entry.command}`,
        `ID запиту: ${entry.requestId}`,
        'Крок 2/2 (фінальний): Натисніть «Точно замінити номер» для підтвердження.',
      ].join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'Точно замінити номер', callback_data: `pc2:${entry.requestId}` },
            { text: 'Скасувати', callback_data: `pcx:${entry.requestId}` },
          ],
        ],
      },
    }).catch(() => undefined);
    return;
  }

  if (action === 'pc2' && entry.status === 'pending_step2') {
    entry.status = 'confirmed';
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    await postTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: cb.id,
      text: 'Підтверджено! Номер можна змінити в BeamCall.',
    }).catch(() => undefined);
    await postTelegramApi(botToken, 'editMessageText', {
      chat_id: entry.chatId,
      message_id: entry.messageId,
      text: [
        'BeamCall: Зміну номера підтверджено (Крок 2/2)',
        `Користувач: ${entry.email}`,
        `Попередній номер: ${entry.currentBeamId}`,
        `Запит: ${entry.command}`,
        `ID запиту: ${entry.requestId}`,
        'Статус: Підтверджено. Користувач може задати новий BeamID у додатку.',
      ].join('\n'),
      reply_markup: { inline_keyboard: [] },
    }).catch(() => undefined);
  }
}

function ensureLocalTelegramPolling(): void {
  if (tgPollingStarted || process.env.TG_DISABLE_POLLING === 'true') return;
  const { botToken, adminChatId } = getTelegramEnv();
  if (!botToken || !adminChatId) return;
  tgPollingStarted = true;

  const loop = async () => {
    while (true) {
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${botToken}/getUpdates?offset=${tgPollOffset}&timeout=15&allowed_updates=${encodeURIComponent(
            JSON.stringify(['callback_query'])
          )}`
        );
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          result?: Array<{
            update_id?: number;
            callback_query?: {
              id?: string;
              data?: string;
              message?: { chat?: { id?: number | string } };
            };
          }>;
        } | null;

        if (json?.ok && Array.isArray(json.result)) {
          for (const upd of json.result) {
            if (typeof upd.update_id === 'number') {
              tgPollOffset = Math.max(tgPollOffset, upd.update_id + 1);
            }
            if (upd.callback_query) {
              await processTelegramCallbackQuery(upd.callback_query);
            }
          }
        } else if (res.status === 409) {
          await new Promise((r) => setTimeout(r, 12_000));
        } else {
          await new Promise((r) => setTimeout(r, 3000));
        }
      } catch {
        await new Promise((r) => setTimeout(r, 4000));
      }
    }
  };
  void loop();
}

async function authenticateBearer(req: Request, res: Response): Promise<VerifiedFirebaseToken | null> {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    res.status(401).json({ ok: false, error: 'Sign in required.' });
    return null;
  }
  try {
    return await verifyFirebaseIdToken(match[1]);
  } catch (err) {
    res.status(401).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unauthorized request.',
    });
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8kb' }));

  const allowedCapacitorOrigins = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);

  app.use(['/api/telegram', '/api/phone-change', '/api/health'], (req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin && allowedCapacitorOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const { botToken, adminChatId } = getTelegramEnv();
    res.json({
      ok: true,
      version: '1.2.0',
      telegramConfigured: Boolean(botToken && adminChatId),
    });
  });

  app.post('/api/phone-change/request', async (req: Request, res: Response) => {
    const caller = await authenticateBearer(req, res);
    if (!caller) return;

    prunePhoneChangeEntries();
    const { botToken, adminChatId } = getTelegramEnv();
    if (!botToken || !adminChatId) {
      res.status(503).json({
        ok: false,
        error: 'Telegram-бот не налаштований. Задайте TG_BOT_TOKEN та TG_ADMIN_CHAT_ID.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const command = typeof body?.command === 'string' ? body.command.trim() : '';
    const requestedCode =
      typeof body?.requestedCode === 'string' ? body.requestedCode.trim() : null;
    const currentBeamId =
      typeof body?.currentBeamId === 'string' ? body.currentBeamId.trim() : '';

    if (!/^[0-9]{8}$/.test(currentBeamId)) {
      res.status(400).json({ ok: false, error: 'Некоректний 8-значний BeamID.' });
      return;
    }
    if (command !== '*70747##' && !/^\*1#[0-9]{5}$/.test(command)) {
      res.status(400).json({ ok: false, error: 'Некоректна команда зміни номера.' });
      return;
    }

    for (const old of phoneChangeRequests.values()) {
      if (
        old.uid === caller.uid &&
        (old.status === 'pending_step1' || old.status === 'pending_step2')
      ) {
        old.status = 'cancelled';
        if (old.timer) clearTimeout(old.timer);
      }
    }

    const requestId = crypto.randomBytes(9).toString('base64url');
    const now = Date.now();
    const expiresAt = now + PHONE_CHANGE_TTL_MS;
    const safeEmail = (
      caller.email ||
      (typeof body?.email === 'string' ? body.email.trim() : '') ||
      caller.uid
    ).slice(0, 160);

    const entry: PhoneChangeEntry = {
      requestId,
      uid: caller.uid,
      email: safeEmail,
      currentBeamId,
      command,
      requestedCode,
      status: 'pending_step1',
      createdAt: now,
      expiresAt,
      chatId: adminChatId,
      messageId: null,
      timer: null,
    };

    try {
      const tgJson = await postTelegramApi(botToken, 'sendMessage', {
        chat_id: adminChatId,
        text: [
          'BeamCall: Запит на зміну / відв’язку номера',
          `Користувач: ${safeEmail}`,
          `Поточний номер: ${currentBeamId}`,
          `Запитуване значення: ${requestedCode || command}`,
          `ID запиту: ${requestId}`,
          'Крок 1/2: Підтвердьте дію протягом 90 секунд.',
        ].join('\n'),
        reply_markup: {
          inline_keyboard: [
            [
              { text: 'Підтвердити', callback_data: `pc1:${requestId}` },
              { text: 'Скасувати', callback_data: `pcx:${requestId}` },
            ],
          ],
        },
      });

      const msgResult = tgJson?.result as { message_id?: number } | undefined;
      if (!tgJson?.ok || !msgResult?.message_id) {
        res.status(502).json({
          ok: false,
          error: formatTelegramError(502, String(tgJson?.description || '')),
        });
        return;
      }

      entry.messageId = msgResult.message_id;
      entry.timer = setTimeout(() => {
        void expirePhoneChangeEntry(requestId);
      }, PHONE_CHANGE_TTL_MS);
      phoneChangeRequests.set(requestId, entry);
      ensureLocalTelegramPolling();

      res.json({
        ok: true,
        requestId,
        status: entry.status,
        expiresAt,
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Could not reach Telegram Bot API.',
      });
    }
  });

  app.get('/api/phone-change/status/:requestId', async (req: Request, res: Response) => {
    const caller = await authenticateBearer(req, res);
    if (!caller) return;

    prunePhoneChangeEntries();
    const entry = phoneChangeRequests.get(String(req.params.requestId || '').trim());
    if (!entry) {
      res.status(404).json({ ok: false, error: 'Запит не знайдено.' });
      return;
    }
    if (entry.uid !== caller.uid) {
      res.status(403).json({ ok: false, error: 'Доступ заборонено.' });
      return;
    }
    res.json({
      ok: true,
      requestId: entry.requestId,
      status: entry.status,
      expiresAt: entry.expiresAt,
    });
  });

  app.post('/api/phone-change/consume/:requestId', async (req: Request, res: Response) => {
    const caller = await authenticateBearer(req, res);
    if (!caller) return;

    prunePhoneChangeEntries();
    const entry = phoneChangeRequests.get(String(req.params.requestId || '').trim());
    if (!entry) {
      res.status(404).json({ ok: false, error: 'Запит не знайдено.' });
      return;
    }
    if (entry.uid !== caller.uid) {
      res.status(403).json({ ok: false, error: 'Доступ заборонено.' });
      return;
    }
    if (entry.status !== 'confirmed' || Date.now() > entry.expiresAt) {
      res.status(409).json({
        ok: false,
        error: 'Запит ще не підтверджено або вже використано/протухло.',
      });
      return;
    }
    entry.status = 'consumed';
    res.json({ ok: true, status: 'consumed' });
  });

  app.post('/api/telegram/send-code', async (req: Request, res: Response) => {
    const caller = await authenticateBearer(req, res);
    if (!caller) return;

    const body = req.body as Record<string, unknown> | undefined;
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    const currentBeamId =
      typeof body?.currentBeamId === 'string' ? body.currentBeamId.trim() : '';
    const rawEmail =
      caller.email ||
      (typeof body?.email === 'string' ? body.email.trim() : '') ||
      caller.uid;
    const safeEmail = rawEmail.slice(0, 160);

    if (!/^[0-9]{5}$/.test(code)) {
      res.status(400).json({ ok: false, error: 'Invalid 5-digit verification code.' });
      return;
    }
    if (!/^[0-9]{8}$/.test(currentBeamId)) {
      res.status(400).json({ ok: false, error: 'Invalid 8-digit BeamID.' });
      return;
    }

    const now = Date.now();
    const lastSent = lastCodeRequestByUid.get(caller.uid) || 0;
    if (now - lastSent < CODE_COOLDOWN_MS) {
      res.status(429).json({
        ok: false,
        error: 'Please wait a few seconds before requesting another code.',
      });
      return;
    }

    const { botToken, adminChatId } = getTelegramEnv();
    if (!botToken || !adminChatId) {
      res.status(503).json({
        ok: false,
        code: 'TELEGRAM_NOT_CONFIGURED',
        error:
          'Telegram bot is not configured. Add TG_BOT_TOKEN and TG_ADMIN_CHAT_ID in Settings -> Secrets.',
      });
      return;
    }

    lastCodeRequestByUid.set(caller.uid, now);
    if (lastCodeRequestByUid.size > 1000) {
      const oldestKey = lastCodeRequestByUid.keys().next().value;
      if (oldestKey) lastCodeRequestByUid.delete(oldestKey);
    }

    const text = [
      'BeamCall ID Unlock Request',
      `User: ${safeEmail}`,
      `Current BeamID: ${currentBeamId}`,
      `Code: ${code}`,
      'Dial *1#' + code + ' within 5 minutes.',
    ].join('\n');

    try {
      const tgRes = await fetch(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: adminChatId,
            text,
          }),
        }
      );

      let tgJson: { ok?: boolean; description?: string } | null = null;
      try {
        tgJson = (await tgRes.json()) as { ok?: boolean; description?: string };
      } catch {
        tgJson = null;
      }

      if (!tgRes.ok || !tgJson?.ok) {
        res.status(502).json({
          ok: false,
          error: formatTelegramError(tgRes.status, tgJson?.description),
        });
        return;
      }

      res.json({ ok: true });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Could not reach Telegram Bot API from server.',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BeamCall server listening on http://0.0.0.0:${PORT}`);
    ensureLocalTelegramPolling();
  });
}

void startServer();
