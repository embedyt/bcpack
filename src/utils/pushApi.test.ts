import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getApiBaseUrl,
  isPushApiConfigured,
  registerFcmTokenWithServer,
  sendIncomingCallPush,
} from '../services/pushApi';

test('getApiBaseUrl normalizes valid URLs and rejects unset or unsafe schemes', () => {
  assert.equal(getApiBaseUrl(''), '');
  assert.equal(getApiBaseUrl('   '), '');
  assert.equal(getApiBaseUrl('not-a-url'), '');
  assert.equal(getApiBaseUrl('javascript:alert(1)'), '');
  assert.equal(
    getApiBaseUrl('https://beamcall-push.onrender.com///'),
    'https://beamcall-push.onrender.com'
  );
  assert.equal(
    getApiBaseUrl('http://localhost:3000/'),
    'http://localhost:3000'
  );
  assert.equal(isPushApiConfigured(''), false);
  assert.equal(isPushApiConfigured('https://beamcall-push.onrender.com'), true);
});

test('push API calls skip cleanly without throwing when VITE_API_BASE_URL is unset', async () => {
  const regResult = await registerFcmTokenWithServer(
    {
      token: 'sample_fcm_token_value_1234567890',
      beamId: '56894696',
      platform: 'android',
      idToken: 'firebase-id-token',
    },
    ''
  );
  assert.deepEqual(regResult, {
    ok: false,
    configured: false,
    skipped: true,
  });

  const callPushResult = await sendIncomingCallPush(
    {
      toUid: 'peer_uid',
      toBeamId: '12345678',
      callId: 'call_123',
      fromBeamId: '56894696',
      callerName: 'Alice',
      callType: 'video',
      idToken: 'firebase-id-token',
    },
    ''
  );
  assert.deepEqual(callPushResult, {
    ok: false,
    configured: false,
    skipped: true,
  });
});

test('sendIncomingCallPush posts expected payload when VITE_API_BASE_URL is configured', async () => {
  const origFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody = '';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    capturedAuth = headers.Authorization ?? '';
    capturedBody = String(init?.body ?? '');
    return new Response(JSON.stringify({ ok: true, sent: 1 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const res = await sendIncomingCallPush(
      {
        toUid: 'peer_uid',
        toBeamId: '12345678',
        callId: 'call_abc',
        fromBeamId: '56894696',
        callerName: 'Alice',
        callType: 'video',
        idToken: 'test-token',
      },
      'https://beamcall-push.onrender.com/'
    );

    assert.equal(capturedUrl, 'https://beamcall-push.onrender.com/api/push/incoming-call');
    assert.equal(capturedAuth, 'Bearer test-token');
    assert.match(capturedBody, /"toUid":"peer_uid"/);
    assert.equal(res.ok, true);
    assert.equal(res.configured, true);
    assert.equal(res.sent, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});
