import { CallType, PushPlatform } from '../types/beamcall';

export interface PushApiResult {
  ok: boolean;
  configured: boolean;
  skipped?: boolean;
  blocked?: boolean;
  sent?: number;
  error?: string;
}

const REQUEST_TIMEOUT_MS = 8000;

export function getApiBaseUrl(override?: string): string {
  const raw =
    typeof override === 'string'
      ? override
      : typeof import.meta !== 'undefined' &&
          import.meta.env &&
          typeof import.meta.env.VITE_API_BASE_URL === 'string'
        ? import.meta.env.VITE_API_BASE_URL
        : '';

  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isPushApiConfigured(override?: string): boolean {
  return Boolean(getApiBaseUrl(override));
}

async function postPushEndpoint(
  path: string,
  payload: Record<string, unknown>,
  idToken: string,
  baseUrlOverride?: string
): Promise<PushApiResult> {
  const baseUrl = getApiBaseUrl(baseUrlOverride);
  if (!baseUrl) {
    return {
      ok: false,
      configured: false,
      skipped: true,
    };
  }
  if (!idToken) {
    return {
      ok: false,
      configured: true,
      error: 'Missing authentication token.',
    };
  }

  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller !== null
      ? globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
      : null;

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      ...(controller ? { signal: controller.signal } : {}),
    });

    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
      blocked?: boolean;
      sent?: number;
      error?: string;
    } | null;

    if (!response.ok || !data?.ok) {
      return {
        ok: false,
        configured: true,
        blocked: Boolean(data?.blocked),
        error: data?.error || `Push server error (HTTP ${response.status}).`,
      };
    }

    return {
      ok: true,
      configured: true,
      sent: typeof data.sent === 'number' ? data.sent : undefined,
    };
  } catch {
    return {
      ok: false,
      configured: true,
      error: 'Unable to reach push notification server.',
    };
  } finally {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
    }
  }
}

export function registerFcmTokenWithServer(
  params: {
    token: string;
    beamId?: string;
    platform: PushPlatform;
    idToken: string;
  },
  baseUrlOverride?: string
): Promise<PushApiResult> {
  return postPushEndpoint(
    '/api/push/register-token',
    {
      token: params.token,
      beamId: params.beamId,
      platform: params.platform,
    },
    params.idToken,
    baseUrlOverride
  );
}

export function unregisterFcmTokenWithServer(
  params: {
    token: string;
    idToken: string;
  },
  baseUrlOverride?: string
): Promise<PushApiResult> {
  return postPushEndpoint(
    '/api/push/unregister-token',
    {
      token: params.token,
    },
    params.idToken,
    baseUrlOverride
  );
}

export function sendIncomingCallPush(
  params: {
    toUid: string;
    toBeamId: string;
    callId: string;
    fromBeamId: string;
    callerName: string;
    callType: CallType;
    idToken: string;
  },
  baseUrlOverride?: string
): Promise<PushApiResult> {
  return postPushEndpoint(
    '/api/push/incoming-call',
    {
      toUid: params.toUid,
      toBeamId: params.toBeamId,
      callId: params.callId,
      fromBeamId: params.fromBeamId,
      callerName: params.callerName,
      callType: params.callType,
    },
    params.idToken,
    baseUrlOverride
  );
}

export function sendMissedCallPush(
  params: {
    toUid: string;
    fromBeamId: string;
    callId: string;
    callerName: string;
    callType: CallType;
    idToken: string;
  },
  baseUrlOverride?: string
): Promise<PushApiResult> {
  const formattedId = `${params.fromBeamId.slice(0, 4)} ${params.fromBeamId.slice(4)}`;
  return postPushEndpoint(
    '/api/push/send',
    {
      toUid: params.toUid,
      fromBeamId: params.fromBeamId,
      callId: params.callId,
      callType: params.callType,
      type: 'missed_call',
      title: `Missed ${params.callType === 'video' ? 'video' : 'voice'} call`,
      body: `${params.callerName} · BeamID ${formattedId}`,
    },
    params.idToken,
    baseUrlOverride
  );
}
