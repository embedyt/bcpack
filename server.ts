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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4kb' }));

  const allowedCapacitorOrigins = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);

  app.use('/api/telegram', (req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin && allowedCapacitorOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/telegram/send-code', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(authHeader);
    if (!match) {
      res.status(401).json({ ok: false, error: 'Sign in required before requesting a code.' });
      return;
    }

    let caller: VerifiedFirebaseToken;
    try {
      caller = await verifyFirebaseIdToken(match[1]);
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unauthorized request.',
      });
      return;
    }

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

    const botToken = (
      process.env.TG_BOT_TOKEN ||
      process.env.VITE_TG_BOT_TOKEN ||
      ''
    ).trim();
    const adminChatId = (
      process.env.TG_ADMIN_CHAT_ID ||
      process.env.VITE_TG_ADMIN_CHAT_ID ||
      ''
    ).trim();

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
  });
}

void startServer();
