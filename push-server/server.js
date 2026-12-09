'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

const PORT = Number(process.env.PORT || 3000);
const ANDROID_CALL_CHANNEL_ID = 'beamcall_incoming_calls_ring_v3';
const ANDROID_RINGTONE_SOUND = 'beamcall_ringtone';
const MAX_TOKENS_PER_USER = 5;
const BEAM_ID_REGEX = /^[0-9]{8}$/;
const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

let firebaseApp = null;
let firestoreDb = null;
let messagingClient = null;
let firebaseInitError = null;

function initFirebaseAdmin() {
  if (admin.apps.length > 0) {
    firebaseApp = admin.app();
  } else {
    try {
      const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
      const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
      const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
      const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY || '';
      const privateKey = rawPrivateKey.replace(/\\n/g, '\n').trim();

      if (rawJson) {
        const parsed = JSON.parse(rawJson);
        if (typeof parsed.private_key === 'string') {
          parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
        }
        firebaseApp = admin.initializeApp({
          credential: admin.credential.cert(parsed),
          projectId: parsed.project_id || projectId || undefined,
        });
      } else if (projectId && clientEmail && privateKey) {
        firebaseApp = admin.initializeApp({
          credential: admin.credential.cert({
            projectId,
            clientEmail,
            privateKey,
          }),
          projectId,
        });
      } else {
        firebaseInitError =
          'Missing Firebase credentials. Set FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY.';
        return;
      }
    } catch (err) {
      firebaseInitError =
        err instanceof Error ? err.message : 'Failed to initialize firebase-admin.';
      return;
    }
  }

  try {
    const dbId = (process.env.FIREBASE_DATABASE_ID || '').trim();
    firestoreDb =
      dbId && dbId !== '(default)'
        ? getFirestore(firebaseApp, dbId)
        : getFirestore(firebaseApp);
    messagingClient = getMessaging(firebaseApp);
  } catch (err) {
    firebaseInitError =
      err instanceof Error ? err.message : 'Failed to initialize Firebase services.';
  }
}

initFirebaseAdmin();

// In-memory cache & fallback if Firestore is temporarily unreachable
const memoryTokenStore = new Map();
const telegramCooldownByUid = new Map();
const CALL_TTL_MS = 45 * 1000;
const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

function formatBeamId(beamId) {
  const digits = String(beamId || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length !== 8) return digits;
  return `${digits.slice(0, 4)} ${digits.slice(4)}`;
}

function buildAllowedOrigins() {
  const set = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);

  const rawList = [process.env.ALLOWED_ORIGINS || '', process.env.APP_URL || '']
    .join(',')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  for (const origin of rawList) {
    if (origin !== '*') {
      set.add(origin);
    }
  }
  return set;
}

const allowedOrigins = buildAllowedOrigins();

function isValidFcmToken(token) {
  return (
    typeof token === 'string' &&
    token.trim().length >= 20 &&
    token.trim().length <= 4096 &&
    !/\s/.test(token.trim())
  );
}

function getMemoryTokens(uid) {
  const set = memoryTokenStore.get(uid);
  return set ? Array.from(set) : [];
}

function addMemoryToken(uid, token) {
  let set = memoryTokenStore.get(uid);
  if (!set) {
    if (memoryTokenStore.size >= 10000) {
      const oldest = memoryTokenStore.keys().next().value;
      if (oldest) memoryTokenStore.delete(oldest);
    }
    set = new Set();
    memoryTokenStore.set(uid, set);
  }
  if (set.has(token)) {
    set.delete(token);
  }
  set.add(token);
  while (set.size > MAX_TOKENS_PER_USER) {
    const oldestToken = set.values().next().value;
    if (!oldestToken) break;
    set.delete(oldestToken);
  }
  return Array.from(set);
}

function removeMemoryTokens(uid, tokensToRemove) {
  const set = memoryTokenStore.get(uid);
  if (!set) return [];
  for (const tok of tokensToRemove) {
    set.delete(tok);
  }
  if (set.size === 0) {
    memoryTokenStore.delete(uid);
    return [];
  }
  return Array.from(set);
}

async function persistUserTokens(uid, token, meta) {
  const updatedMemory = addMemoryToken(uid, token);
  if (!firestoreDb) return updatedMemory;

  try {
    const docRef = firestoreDb.collection('fcm_tokens').doc(uid);
    const snap = await docRef.get();
    const existingList =
      snap.exists && Array.isArray(snap.data()?.tokens)
        ? snap.data().tokens.filter((t) => isValidFcmToken(t))
        : [];
    const merged = existingList.filter((t) => t !== token);
    merged.push(token);
    const trimmed = merged.slice(-MAX_TOKENS_PER_USER);

    const payload = {
      uid,
      tokens: trimmed,
      platform: meta.platform,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (meta.beamId && BEAM_ID_REGEX.test(meta.beamId)) {
      payload.beamId = meta.beamId;
    }

    await docRef.set(payload, { merge: true });
    for (const tok of trimmed) {
      addMemoryToken(uid, tok);
    }
    return trimmed;
  } catch {
    return updatedMemory;
  }
}

async function deleteUserTokens(uid, tokensToDelete) {
  const cleanSet = new Set(tokensToDelete.filter(Boolean));
  if (cleanSet.size === 0) return;

  removeMemoryTokens(uid, cleanSet);
  if (!firestoreDb) return;

  try {
    const docRef = firestoreDb.collection('fcm_tokens').doc(uid);
    const snap = await docRef.get();
    if (!snap.exists) return;

    const existingList = Array.isArray(snap.data()?.tokens)
      ? snap.data().tokens
      : [];
    const remaining = existingList.filter((t) => !cleanSet.has(t));

    if (remaining.length === 0) {
      await docRef.delete();
    } else {
      await docRef.update({
        tokens: remaining,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  } catch {
    // Keep memory state clean even if Firestore write fails
  }
}

async function resolveRecipientTokens(toUid) {
  const combined = new Set(getMemoryTokens(toUid));

  if (firestoreDb) {
    try {
      const snap = await firestoreDb.collection('fcm_tokens').doc(toUid).get();
      if (snap.exists) {
        const list = Array.isArray(snap.data()?.tokens) ? snap.data().tokens : [];
        for (const tok of list) {
          if (isValidFcmToken(tok)) {
            combined.add(tok.trim());
          }
        }
      }
    } catch {
      // Fallback to in-memory tokens
    }
  }

  return Array.from(combined).slice(-MAX_TOKENS_PER_USER);
}

async function isCallerBlockedByRecipient(toUid, fromBeamId) {
  if (!firestoreDb || !toUid || !BEAM_ID_REGEX.test(fromBeamId || '')) {
    return false;
  }
  const lookupId = `${toUid}_${fromBeamId}`;
  try {
    const snap = await firestoreDb.collection('blocked_lookup').doc(lookupId).get();
    return snap.exists;
  } catch {
    return false;
  }
}

async function resolveVerifiedCallerBeamId(uid, claimedBeamId) {
  const safeClaimed = BEAM_ID_REGEX.test(claimedBeamId || '') ? claimedBeamId : '';
  if (!firestoreDb) return safeClaimed;
  try {
    const snap = await firestoreDb.collection('profiles').doc(uid).get();
    if (snap.exists && BEAM_ID_REGEX.test(snap.data()?.beamId || '')) {
      return snap.data().beamId;
    }
  } catch {
    return safeClaimed;
  }
  return safeClaimed;
}

async function requireFirebaseAuth(req, res, next) {
  if (!firebaseApp) {
    res.status(503).json({
      ok: false,
      error: firebaseInitError || 'Firebase Admin is not configured on this server.',
    });
    return;
  }

  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    res.status(401).json({ ok: false, error: 'Missing Authorization Bearer token.' });
    return;
  }

  try {
    const decoded = await admin.auth().verifyIdToken(match[1].trim());
    if (!decoded.email_verified) {
      res.status(403).json({
        ok: false,
        error: 'Verified email required.',
      });
      return;
    }
    req.caller = decoded;
    next();
  } catch {
    res.status(401).json({
      ok: false,
      error: 'Invalid or expired Firebase ID token.',
    });
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

const crypto = require('node:crypto');

const phoneChangeRequests = new Map();
const PHONE_CHANGE_TTL_MS = 90 * 1000;
let telegramPollOffset = 0;
let telegramPollingStarted = false;

function getTelegramCredentials() {
  return {
    botToken: (process.env.TG_BOT_TOKEN || '').trim(),
    adminChatId: (process.env.TG_ADMIN_CHAT_ID || '').trim(),
  };
}

function pruneExpiredPhoneChangeRequests() {
  const now = Date.now();
  for (const [id, entry] of phoneChangeRequests.entries()) {
    if (
      (entry.status === 'pending_step1' || entry.status === 'pending_step2') &&
      now > entry.expiresAt
    ) {
      void expirePhoneChangeRequest(id);
    } else if (now - entry.createdAt > 15 * 60 * 1000) {
      if (entry.timer) clearTimeout(entry.timer);
      phoneChangeRequests.delete(id);
    }
  }
}

async function callTelegramApi(botToken, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json().catch(() => null);
}

async function expirePhoneChangeRequest(requestId) {
  const entry = phoneChangeRequests.get(requestId);
  if (!entry) return;
  if (entry.status !== 'pending_step1' && entry.status !== 'pending_step2') {
    return;
  }
  entry.status = 'expired';
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }

  const { botToken } = getTelegramCredentials();
  if (botToken && entry.chatId && entry.messageId) {
    const expiredText = [
      'BeamCall: Запит на зміну номера протух (таймаут 90 с)',
      `Користувач: ${entry.email}`,
      `Поточний номер: ${entry.currentBeamId}`,
      `Запит: ${entry.command}`,
      `ID запиту: ${entry.requestId}`,
      'Статус: Протух (одноразовий запит закрито).',
    ].join('\n');

    await callTelegramApi(botToken, 'editMessageText', {
      chat_id: entry.chatId,
      message_id: entry.messageId,
      text: expiredText,
      reply_markup: { inline_keyboard: [] },
    }).catch(() => undefined);
  }
}

async function handleTelegramCallbackQuery(callbackQuery) {
  const { botToken, adminChatId } = getTelegramCredentials();
  if (!botToken || !adminChatId || !callbackQuery) return;

  const msgChatId = callbackQuery.message?.chat?.id;
  if (String(msgChatId) !== String(adminChatId)) {
    await callTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: callbackQuery.id,
      text: 'Неавторизований чат.',
      show_alert: true,
    }).catch(() => undefined);
    return;
  }

  const data = String(callbackQuery.data || '');
  const colonIdx = data.indexOf(':');
  if (colonIdx <= 0) return;

  const action = data.slice(0, colonIdx);
  const requestId = data.slice(colonIdx + 1);
  const entry = phoneChangeRequests.get(requestId);

  if (!entry) {
    await callTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: callbackQuery.id,
      text: 'Запит не знайдено або вже завершено.',
    }).catch(() => undefined);
    return;
  }

  if (Date.now() > entry.expiresAt && (entry.status === 'pending_step1' || entry.status === 'pending_step2')) {
    await expirePhoneChangeRequest(requestId);
    await callTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: callbackQuery.id,
      text: 'Час очікування (90 с) вичерпано.',
      show_alert: true,
    }).catch(() => undefined);
    return;
  }

  if (entry.status !== 'pending_step1' && entry.status !== 'pending_step2') {
    await callTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: callbackQuery.id,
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
    await callTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: callbackQuery.id,
      text: 'Запит скасовано.',
    }).catch(() => undefined);

    await callTelegramApi(botToken, 'editMessageText', {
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
    await callTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: callbackQuery.id,
      text: 'Крок 1 пройдено. Підтвердьте остаточно.',
    }).catch(() => undefined);

    await callTelegramApi(botToken, 'editMessageText', {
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
    await callTelegramApi(botToken, 'answerCallbackQuery', {
      callback_query_id: callbackQuery.id,
      text: 'Підтверджено! Номер можна змінити в BeamCall.',
    }).catch(() => undefined);

    await callTelegramApi(botToken, 'editMessageText', {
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

function startTelegramCallbackPolling() {
  if (telegramPollingStarted || process.env.TG_DISABLE_POLLING === 'true') return;
  const { botToken, adminChatId } = getTelegramCredentials();
  if (!botToken || !adminChatId) return;
  telegramPollingStarted = true;

  async function pollLoop() {
    while (true) {
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${botToken}/getUpdates?offset=${telegramPollOffset}&timeout=20&allowed_updates=${encodeURIComponent(
            JSON.stringify(['callback_query'])
          )}`
        );
        const data = await res.json().catch(() => null);
        if (data && data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            if (typeof update.update_id === 'number') {
              telegramPollOffset = Math.max(telegramPollOffset, update.update_id + 1);
            }
            if (update.callback_query) {
              await handleTelegramCallbackQuery(update.callback_query);
            }
          }
        } else if (res.status === 409) {
          await new Promise((r) => setTimeout(r, 12000));
        } else {
          await new Promise((r) => setTimeout(r, 3000));
        }
      } catch {
        await new Promise((r) => setTimeout(r, 4000));
      }
    }
  }

  void pollLoop();
}

app.get(['/', '/api/health'], (_req, res) => {
  const { botToken, adminChatId } = getTelegramCredentials();
  res.json({
    ok: true,
    service: 'beamcall-push-server',
    version: '1.2.0',
    firebaseConfigured: Boolean(firebaseApp && messagingClient),
    firestoreConnected: Boolean(firestoreDb),
    telegramConfigured: Boolean(botToken && adminChatId),
  });
});

app.post('/api/telegram/webhook', async (req, res) => {
  const expectedSecret = (process.env.TG_WEBHOOK_SECRET || '').trim();
  if (expectedSecret) {
    const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    if (provided !== expectedSecret) {
      res.status(401).json({ ok: false });
      return;
    }
  }
  const update = req.body;
  if (update && update.callback_query) {
    await handleTelegramCallbackQuery(update.callback_query);
  }
  res.json({ ok: true });
});

app.post('/api/phone-change/request', requireFirebaseAuth, async (req, res) => {
  pruneExpiredPhoneChangeRequests();
  const { botToken, adminChatId } = getTelegramCredentials();
  if (!botToken || !adminChatId) {
    res.status(503).json({
      ok: false,
      error: 'Telegram-бот не налаштований на сервері (TG_BOT_TOKEN / TG_ADMIN_CHAT_ID).',
    });
    return;
  }

  const body = req.body || {};
  const command = typeof body.command === 'string' ? body.command.trim() : '';
  const requestedCode =
    typeof body.requestedCode === 'string' ? body.requestedCode.trim() : null;
  const currentBeamId =
    typeof body.currentBeamId === 'string' ? body.currentBeamId.trim() : '';

  if (!BEAM_ID_REGEX.test(currentBeamId)) {
    res.status(400).json({ ok: false, error: 'Некоректний поточний 8-значний BeamID.' });
    return;
  }
  if (command !== '*70747##' && !/^\*1#[0-9]{5}$/.test(command)) {
    res.status(400).json({ ok: false, error: 'Некоректна сервісна команда.' });
    return;
  }

  for (const existing of phoneChangeRequests.values()) {
    if (
      existing.uid === req.caller.uid &&
      (existing.status === 'pending_step1' || existing.status === 'pending_step2')
    ) {
      existing.status = 'cancelled';
      if (existing.timer) clearTimeout(existing.timer);
    }
  }

  const requestId = crypto.randomBytes(9).toString('base64url');
  const now = Date.now();
  const expiresAt = now + PHONE_CHANGE_TTL_MS;
  const safeEmail = (req.caller.email || req.caller.uid).slice(0, 160);
  const shownRequested = requestedCode || command;

  const entry = {
    requestId,
    uid: req.caller.uid,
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

  const text = [
    'BeamCall: Запит на зміну / відв’язку номера',
    `Користувач: ${safeEmail}`,
    `Поточний номер: ${currentBeamId}`,
    `Запитуване значення: ${shownRequested}`,
    `ID запиту: ${requestId}`,
    'Крок 1/2: Підтвердьте дію протягом 90 секунд.',
  ].join('\n');

  try {
    const tgData = await callTelegramApi(botToken, 'sendMessage', {
      chat_id: adminChatId,
      text,
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'Підтвердити', callback_data: `pc1:${requestId}` },
            { text: 'Скасувати', callback_data: `pcx:${requestId}` },
          ],
        ],
      },
    });

    if (!tgData?.ok || !tgData.result?.message_id) {
      res.status(502).json({
        ok: false,
        error: tgData?.description || 'Не вдалося надіслати запит у Telegram-бот.',
      });
      return;
    }

    entry.messageId = tgData.result.message_id;
    entry.timer = setTimeout(() => {
      void expirePhoneChangeRequest(requestId);
    }, PHONE_CHANGE_TTL_MS);
    phoneChangeRequests.set(requestId, entry);
    startTelegramCallbackPolling();

    res.json({
      ok: true,
      requestId,
      status: entry.status,
      expiresAt,
    });
  } catch {
    res.status(502).json({
      ok: false,
      error: 'Помилка з’єднання з Telegram Bot API.',
    });
  }
});

app.get('/api/phone-change/status/:requestId', requireFirebaseAuth, (req, res) => {
  pruneExpiredPhoneChangeRequests();
  const requestId = String(req.params.requestId || '').trim();
  const entry = phoneChangeRequests.get(requestId);
  if (!entry) {
    res.status(404).json({ ok: false, error: 'Запит не знайдено.' });
    return;
  }
  if (entry.uid !== req.caller.uid) {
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

app.post('/api/phone-change/consume/:requestId', requireFirebaseAuth, (req, res) => {
  pruneExpiredPhoneChangeRequests();
  const requestId = String(req.params.requestId || '').trim();
  const entry = phoneChangeRequests.get(requestId);
  if (!entry) {
    res.status(404).json({ ok: false, error: 'Запит не знайдено.' });
    return;
  }
  if (entry.uid !== req.caller.uid) {
    res.status(403).json({ ok: false, error: 'Доступ заборонено.' });
    return;
  }
  if (entry.status !== 'confirmed' || Date.now() > entry.expiresAt) {
    res.status(409).json({
      ok: false,
      error: 'Запит ще не підтверджено вдруге або вже використано/протухло.',
    });
    return;
  }
  entry.status = 'consumed';
  res.json({ ok: true, status: 'consumed' });
});

app.post('/api/push/register-token', requireFirebaseAuth, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const beamId = typeof req.body?.beamId === 'string' ? req.body.beamId.trim() : '';
  const platform =
    req.body?.platform === 'android' ||
    req.body?.platform === 'ios' ||
    req.body?.platform === 'web'
      ? req.body.platform
      : 'android';

  if (!isValidFcmToken(token)) {
    res.status(400).json({ ok: false, error: 'Invalid FCM registration token.' });
    return;
  }

  if (beamId && !BEAM_ID_REGEX.test(beamId)) {
    res.status(400).json({ ok: false, error: 'Invalid 8-digit BeamID.' });
    return;
  }

  const savedTokens = await persistUserTokens(req.caller.uid, token, {
    beamId: beamId || undefined,
    platform,
  });

  res.json({
    ok: true,
    tokenCount: savedTokens.length,
  });
});

app.post('/api/push/unregister-token', requireFirebaseAuth, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (token) {
    await deleteUserTokens(req.caller.uid, [token]);
  }
  res.json({ ok: true });
});

app.post('/api/push/incoming-call', requireFirebaseAuth, async (req, res) => {
  const body = req.body || {};
  const toUid = typeof body.toUid === 'string' ? body.toUid.trim() : '';
  const toBeamId = typeof body.toBeamId === 'string' ? body.toBeamId.trim() : '';
  const callId = typeof body.callId === 'string' ? body.callId.trim() : '';
  const claimedFromBeamId =
    typeof body.fromBeamId === 'string' ? body.fromBeamId.trim() : '';
  const rawCallerName =
    typeof body.callerName === 'string' ? body.callerName.trim() : '';
  const callType = body.callType === 'audio' ? 'audio' : 'video';

  if (!DOC_ID_REGEX.test(toUid)) {
    res.status(400).json({ ok: false, error: 'Invalid recipient UID.' });
    return;
  }
  if (!BEAM_ID_REGEX.test(toBeamId)) {
    res.status(400).json({ ok: false, error: 'Invalid recipient BeamID.' });
    return;
  }
  if (!DOC_ID_REGEX.test(callId)) {
    res.status(400).json({ ok: false, error: 'Invalid callId.' });
    return;
  }
  if (toUid === req.caller.uid) {
    res.status(400).json({ ok: false, error: 'Cannot push call to self.' });
    return;
  }

  const fromBeamId = await resolveVerifiedCallerBeamId(
    req.caller.uid,
    claimedFromBeamId
  );
  if (!BEAM_ID_REGEX.test(fromBeamId)) {
    res.status(400).json({ ok: false, error: 'Caller BeamID could not be verified.' });
    return;
  }

  const blocked = await isCallerBlockedByRecipient(toUid, fromBeamId);
  if (blocked) {
    res.status(403).json({
      ok: false,
      blocked: true,
      error: 'Recipient has blocked this BeamID.',
    });
    return;
  }

  const tokens = await resolveRecipientTokens(toUid);
  if (tokens.length === 0) {
    res.json({ ok: true, sent: 0, reason: 'no_tokens' });
    return;
  }

  const safeCallerName =
    (rawCallerName || formatBeamId(fromBeamId)).replace(/[\r\n]/g, ' ').slice(0, 60);
  const title =
    callType === 'video' ? 'Incoming video call' : 'Incoming voice call';
  const bodyText = `${safeCallerName} · BeamID ${formatBeamId(fromBeamId)}`;

  const multicastMessage = {
    tokens,
    notification: {
      title,
      body: bodyText,
    },
    data: {
      type: 'incoming_call',
      callId,
      fromUid: req.caller.uid,
      fromBeamId,
      toBeamId,
      callerName: safeCallerName,
      callType,
      sentAt: String(Date.now()),
    },
    android: {
      priority: 'high',
      ttl: CALL_TTL_MS,
      collapseKey: `call_${callId}`,
      notification: {
        channelId: ANDROID_CALL_CHANNEL_ID,
        sound: ANDROID_RINGTONE_SOUND,
        priority: 'max',
        visibility: 'public',
        defaultSound: false,
        defaultVibrateTimings: false,
        vibrateTimingsMillis: [0, 500, 300, 500],
        tag: `beamcall_call_${callId}`,
        title,
        body: bodyText,
      },
    },
  };

  try {
    const batchResult = await messagingClient.sendEachForMulticast(multicastMessage);
    const invalidTokens = [];

    batchResult.responses.forEach((resp, idx) => {
      if (!resp.success && resp.error && INVALID_TOKEN_CODES.has(resp.error.code)) {
        invalidTokens.push(tokens[idx]);
      }
    });

    if (invalidTokens.length > 0) {
      await deleteUserTokens(toUid, invalidTokens);
    }

    res.json({
      ok: true,
      sent: batchResult.successCount,
      failed: batchResult.failureCount,
    });
  } catch {
    res.status(502).json({
      ok: false,
      error: 'Failed to dispatch FCM incoming call notification.',
    });
  }
});

app.post('/api/push/send', requireFirebaseAuth, async (req, res) => {
  const body = req.body || {};
  const toUid = typeof body.toUid === 'string' ? body.toUid.trim() : '';
  const type =
    body.type === 'missed_call' || body.type === 'general' ? body.type : 'general';
  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 80)
      : 'BeamCall';
  const messageBody =
    typeof body.body === 'string' && body.body.trim()
      ? body.body.trim().slice(0, 160)
      : 'New notification';
  const callId = typeof body.callId === 'string' ? body.callId.trim().slice(0, 128) : '';
  const claimedFromBeamId =
    typeof body.fromBeamId === 'string' ? body.fromBeamId.trim() : '';
  const callType = body.callType === 'audio' ? 'audio' : 'video';

  if (!DOC_ID_REGEX.test(toUid)) {
    res.status(400).json({ ok: false, error: 'Invalid recipient UID.' });
    return;
  }

  const fromBeamId = claimedFromBeamId
    ? await resolveVerifiedCallerBeamId(req.caller.uid, claimedFromBeamId)
    : '';
  if (fromBeamId && (await isCallerBlockedByRecipient(toUid, fromBeamId))) {
    res.status(403).json({
      ok: false,
      blocked: true,
      error: 'Recipient has blocked this BeamID.',
    });
    return;
  }

  const tokens = await resolveRecipientTokens(toUid);
  if (tokens.length === 0) {
    res.json({ ok: true, sent: 0, reason: 'no_tokens' });
    return;
  }

  try {
    const batchResult = await messagingClient.sendEachForMulticast({
      tokens,
      notification: {
        title,
        body: messageBody,
      },
      data: {
        type,
        callId,
        fromUid: req.caller.uid,
        fromBeamId,
        callType,
        sentAt: String(Date.now()),
      },
      android: {
        priority: 'high',
        ttl: 60 * 60 * 1000,
        notification: {
          channelId: 'beamcall_incoming_calls_silent',
          priority: 'high',
          visibility: 'private',
          title,
          body: messageBody,
        },
      },
    });

    const invalidTokens = [];
    batchResult.responses.forEach((resp, idx) => {
      if (!resp.success && resp.error && INVALID_TOKEN_CODES.has(resp.error.code)) {
        invalidTokens.push(tokens[idx]);
      }
    });
    if (invalidTokens.length > 0) {
      await deleteUserTokens(toUid, invalidTokens);
    }

    res.json({
      ok: true,
      sent: batchResult.successCount,
      failed: batchResult.failureCount,
    });
  } catch {
    res.status(502).json({
      ok: false,
      error: 'Failed to dispatch push notification.',
    });
  }
});

app.post('/api/telegram/send-code', requireFirebaseAuth, async (req, res) => {
  const body = req.body || {};
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  const currentBeamId =
    typeof body.currentBeamId === 'string' ? body.currentBeamId.trim() : '';
  const safeEmail = (
    req.caller.email ||
    (typeof body.email === 'string' ? body.email.trim() : '') ||
    req.caller.uid
  ).slice(0, 160);

  if (!/^[0-9]{5}$/.test(code)) {
    res.status(400).json({ ok: false, error: 'Invalid 5-digit verification code.' });
    return;
  }
  if (!BEAM_ID_REGEX.test(currentBeamId)) {
    res.status(400).json({ ok: false, error: 'Invalid 8-digit BeamID.' });
    return;
  }

  const now = Date.now();
  const lastSent = telegramCooldownByUid.get(req.caller.uid) || 0;
  if (now - lastSent < 5000) {
    res.status(429).json({
      ok: false,
      error: 'Please wait a few seconds before requesting another code.',
    });
    return;
  }

  const { botToken, adminChatId } = getTelegramCredentials();
  if (!botToken || !adminChatId) {
    res.status(503).json({
      ok: false,
      error: 'Telegram bot is not configured on this server.',
    });
    return;
  }

  telegramCooldownByUid.set(req.caller.uid, now);

  const text = [
    'BeamCall ID Unlock Request',
    `User: ${safeEmail}`,
    `Current BeamID: ${currentBeamId}`,
    `Code: ${code}`,
    `Dial *1#${code} within 5 minutes.`,
  ].join('\n');

  try {
    const tgData = await callTelegramApi(botToken, 'sendMessage', {
      chat_id: adminChatId,
      text,
    });
    if (!tgData?.ok) {
      res.status(502).json({
        ok: false,
        error: tgData?.description || 'Telegram delivery failed.',
      });
      return;
    }
    res.json({ ok: true });
  } catch {
    res.status(502).json({
      ok: false,
      error: 'Could not reach Telegram Bot API.',
    });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`BeamCall Push Server v1.2 listening on port ${PORT}`);
  startTelegramCallbackPolling();
});
