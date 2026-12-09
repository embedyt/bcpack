import {
  PhoneChangeStepStatus,
  USSD_CODE_TTL_MS,
  UssdVerificationSession,
} from '../types/beamcall';
import { getApiBaseUrl } from '../services/pushApi';

export type ParsedUssdCommand =
  | { type: 'SERVICE_INFO' }
  | { type: 'SERVICE_TUTOR' }
  | { type: 'SERVICE_DIAGNOSTICS' }
  | { type: 'SERVICE_CANCEL' }
  | { type: 'SERVICE_REDIAL_LAST' }
  | { type: 'SERVICE_TEST_LINK' }
  | { type: 'SERVICE_EMERGENCY_RESET' }
  | { type: 'PHONE_CHANGE_CODE'; code: string; command: string }
  | { type: 'PHONE_CHANGE_UNLOCK'; command: '*70747##' }
  | { type: 'NONE' };

export const SERVICE_CODE_LABELS: Record<string, string> = {
  '*1#': 'Інфо про клієнт і статус',
  '*2#': 'Тутор по дзвінках і кодах',
  '*3#': 'Діагностика API, push і бота',
  '*0#': 'Миттєве скасування дії',
  '*9#': 'Швидкий виклик останнього ID',
  '*77#': 'Тест зв’язку, рингтону та вібрації',
  '*404#': 'Аварійне скидання стану і кешу',
  '*70747##': 'Запит зміни номера (Telegram 2FA)',
};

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
  switch (trimmed) {
    case '*1#':
      return { type: 'SERVICE_INFO' };
    case '*2#':
      return { type: 'SERVICE_TUTOR' };
    case '*3#':
      return { type: 'SERVICE_DIAGNOSTICS' };
    case '*0#':
      return { type: 'SERVICE_CANCEL' };
    case '*9#':
      return { type: 'SERVICE_REDIAL_LAST' };
    case '*77#':
      return { type: 'SERVICE_TEST_LINK' };
    case '*404#':
      return { type: 'SERVICE_EMERGENCY_RESET' };
    case '*70747##':
      return { type: 'PHONE_CHANGE_UNLOCK', command: '*70747##' };
    default: {
      const match = /^\*1#([0-9]{5})$/.exec(trimmed);
      if (match) {
        return {
          type: 'PHONE_CHANGE_CODE',
          code: match[1],
          command: `*1#${match[1]}`,
        };
      }
      return { type: 'NONE' };
    }
  }
}

export function getServiceCodeHint(raw: string): string | null {
  const trimmed = raw.trim();
  if (SERVICE_CODE_LABELS[trimmed]) {
    return SERVICE_CODE_LABELS[trimmed];
  }
  if (/^\*1#[0-9]{5}$/.test(trimmed)) {
    return 'Запит зміни номера (Telegram 2FA)';
  }
  if (trimmed.startsWith('*1#') && trimmed.length < 8) {
    return 'Продовжуйте вводити 5 цифр (*1#XXXXX) або натисніть виклик для Інфо (*1#)';
  }
  return null;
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

export interface PhoneChangeRequestResult {
  ok: boolean;
  requestId?: string;
  expiresAt?: number;
  status?: PhoneChangeStepStatus;
  error?: string;
}

export async function requestPhoneChangeConfirmation(params: {
  command: string;
  requestedCode?: string | null;
  email: string;
  currentBeamId: string;
  idToken: string;
}): Promise<PhoneChangeRequestResult> {
  const apiBase = getApiBaseUrl();
  const endpoint = apiBase
    ? `${apiBase}/api/phone-change/request`
    : '/api/phone-change/request';

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
      body: JSON.stringify({
        command: params.command,
        requestedCode: params.requestedCode ?? null,
        email: params.email,
        currentBeamId: params.currentBeamId,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? ((await res.json().catch(() => null)) as {
          ok?: boolean;
          requestId?: string;
          expiresAt?: number;
          status?: PhoneChangeStepStatus;
          error?: string;
        } | null)
      : null;

    if (!res.ok || !data?.ok || !data.requestId) {
      return {
        ok: false,
        error:
          data?.error ||
          (res.status === 404
            ? 'Бекенд підтвердження не підключено. Перевірте VITE_API_BASE_URL.'
            : `Помилка запиту зміни номера (HTTP ${res.status}).`),
      };
    }

    return {
      ok: true,
      requestId: data.requestId,
      expiresAt: data.expiresAt,
      status: data.status ?? 'pending_step1',
    };
  } catch {
    return {
      ok: false,
      error: 'Не вдалося з’єднатися з бекендом для підтвердження в Telegram.',
    };
  }
}

export async function pollPhoneChangeStatus(params: {
  requestId: string;
  idToken: string;
}): Promise<{
  ok: boolean;
  status?: PhoneChangeStepStatus;
  expiresAt?: number;
  error?: string;
}> {
  const apiBase = getApiBaseUrl();
  const endpoint = apiBase
    ? `${apiBase}/api/phone-change/status/${encodeURIComponent(params.requestId)}`
    : `/api/phone-change/status/${encodeURIComponent(params.requestId)}`;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.idToken}`,
      },
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      status?: PhoneChangeStepStatus;
      expiresAt?: number;
      error?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `Status check failed (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      status: data.status,
      expiresAt: data.expiresAt,
    };
  } catch {
    return {
      ok: false,
      error: 'Network error while polling Telegram confirmation.',
    };
  }
}

export async function consumePhoneChangeRequest(params: {
  requestId: string;
  idToken: string;
}): Promise<{ ok: boolean; error?: string }> {
  const apiBase = getApiBaseUrl();
  const endpoint = apiBase
    ? `${apiBase}/api/phone-change/consume/${encodeURIComponent(params.requestId)}`
    : `/api/phone-change/consume/${encodeURIComponent(params.requestId)}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `Failed to consume request (HTTP ${res.status}).`,
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Failed to finalize confirmation token.' };
  }
}

export interface TelegramDeliveryResult {
  ok: boolean;
  error?: string;
}

export async function sendTelegramVerificationCode(params: {
  code: string;
  email: string;
  currentBeamId: string;
  idToken?: string;
}): Promise<TelegramDeliveryResult> {
  const apiBase = getApiBaseUrl();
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

    return {
      ok: false,
      error: data?.error || `Verification delivery failed (HTTP ${res.status}).`,
    };
  } catch {
    return {
      ok: false,
      error:
        'Backend / Telegram bot is not configured. Set VITE_API_BASE_URL or TG_BOT_TOKEN and TG_ADMIN_CHAT_ID.',
    };
  }
}
