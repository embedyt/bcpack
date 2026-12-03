import {
  USSD_CODE_TTL_MS,
  UssdVerificationSession,
} from '../types/beamcall';

export type ParsedUssdCommand =
  | { type: 'REQUEST_CODE' }
  | { type: 'VERIFY_CODE'; code: string }
  | { type: 'NONE' };

export function sanitizeDialpadInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9*#]/g, '');
  if (cleaned.includes('*') || cleaned.includes('#')) {
    return cleaned.slice(0, 16);
  }
  return cleaned.slice(0, 8);
}

export function isUssdSequence(raw: string): boolean {
  return raw.includes('*') || raw.includes('#');
}

export function parseUssdCommand(raw: string): ParsedUssdCommand {
  const trimmed = raw.trim();
  if (trimmed === '*70747##') {
    return { type: 'REQUEST_CODE' };
  }
  const match = /^\*1#([0-9]{5})$/.exec(trimmed);
  if (match) {
    return { type: 'VERIFY_CODE', code: match[1] };
  }
  return { type: 'NONE' };
}

export function generateFiveDigitCode(
  randomFn: () => number = Math.random
): string {
  const value = Math.floor(10000 + randomFn() * 90000);
  return String(Math.min(99999, Math.max(10000, value)));
}

export function createUssdSession(
  nowMs: number = Date.now(),
  randomFn: () => number = Math.random
): UssdVerificationSession {
  return {
    code: generateFiveDigitCode(randomFn),
    expiresAt: nowMs + USSD_CODE_TTL_MS,
  };
}

export function verifyUssdSessionCode(
  session: UssdVerificationSession | null,
  enteredCode: string,
  nowMs: number = Date.now()
): { valid: boolean; reason?: string } {
  if (!session) {
    return { valid: false, reason: 'Request a verification code first.' };
  }
  if (nowMs > session.expiresAt) {
    return { valid: false, reason: 'Verification code expired.' };
  }
  if (session.code !== enteredCode) {
    return { valid: false, reason: 'Invalid verification code.' };
  }
  return { valid: true };
}

export interface TelegramDeliveryResult {
  ok: boolean;
  error?: string;
}

async function postDirectTelegramMessage(params: {
  token: string;
  chatId: string;
  code: string;
  email: string;
  currentBeamId: string;
}): Promise<TelegramDeliveryResult> {
  const text = `BeamCall ID Unlock Request\nUser: ${params.email}\nCurrent BeamID: ${params.currentBeamId}\nCode: ${params.code}\nDial *1#${params.code} within 5 minutes.`;
  const endpoint = `https://api.telegram.org/bot${params.token}/sendMessage`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: params.chatId,
        text,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.description || `Telegram delivery failed (HTTP ${res.status}).`,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach Telegram Bot API.',
    };
  }
}

export async function sendTelegramVerificationCode(params: {
  code: string;
  email: string;
  currentBeamId: string;
  idToken?: string;
  botToken?: string;
  adminChatId?: string;
}): Promise<TelegramDeliveryResult> {
  if (params.botToken && params.adminChatId) {
    return postDirectTelegramMessage({
      token: params.botToken,
      chatId: params.adminChatId,
      code: params.code,
      email: params.email,
      currentBeamId: params.currentBeamId,
    });
  }

  const apiBase =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL.trim().replace(/\/+$/, '')
      : '';
  const apiEndpoint = apiBase
    ? `${apiBase}/api/telegram/send-code`
    : '/api/telegram/send-code';

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.idToken) {
      headers.Authorization = `Bearer ${params.idToken}`;
    }

    const res = await fetch(apiEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        code: params.code,
        email: params.email,
        currentBeamId: params.currentBeamId,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson
      ? ((await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
        } | null)
      : null;

    if (res.ok && data?.ok) {
      return { ok: true };
    }

    if (res.status !== 404 && isJson) {
      return {
        ok: false,
        error: data?.error || `Verification delivery failed (HTTP ${res.status}).`,
      };
    }
  } catch {
    // Fall through to static/Capacitor fallback if configured
  }

  const fallbackToken =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_TG_BOT_TOKEN
      : undefined;
  const fallbackChatId =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_TG_ADMIN_CHAT_ID
      : undefined;

  if (fallbackToken && fallbackChatId) {
    return postDirectTelegramMessage({
      token: fallbackToken,
      chatId: fallbackChatId,
      code: params.code,
      email: params.email,
      currentBeamId: params.currentBeamId,
    });
  }

  return {
    ok: false,
    error:
      'Telegram bot is not configured. Add TG_BOT_TOKEN and TG_ADMIN_CHAT_ID in Settings -> Secrets.',
  };
}
