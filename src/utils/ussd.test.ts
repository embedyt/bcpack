import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUssdSession,
  generateFiveDigitCode,
  isUssdSequence,
  parseUssdCommand,
  sanitizeDialpadInput,
  sendTelegramVerificationCode,
  verifyUssdSessionCode,
} from './ussd';
import { USSD_CODE_TTL_MS } from '../types/beamcall';

test('sanitizeDialpadInput preserves USSD symbols or clamps numeric IDs to 8 digits', () => {
  assert.equal(sanitizeDialpadInput('*70747##'), '*70747##');
  assert.equal(sanitizeDialpadInput('*1#12345'), '*1#12345');
  assert.equal(sanitizeDialpadInput('5689 4696 99'), '56894696');
});

test('isUssdSequence detects * and # commands', () => {
  assert.equal(isUssdSequence('*70747##'), true);
  assert.equal(isUssdSequence('*1#12345'), true);
  assert.equal(isUssdSequence('56894696'), false);
});

test('parseUssdCommand parses *70747## and *1#XXXXX strictly', () => {
  assert.deepEqual(parseUssdCommand('*70747##'), { type: 'REQUEST_CODE' });
  assert.deepEqual(parseUssdCommand('*1#48291'), { type: 'VERIFY_CODE', code: '48291' });
  assert.deepEqual(parseUssdCommand('*1#4829'), { type: 'NONE' });
  assert.deepEqual(parseUssdCommand('*999#'), { type: 'NONE' });
});

test('generateFiveDigitCode and verifyUssdSessionCode enforce 5-digit match and 5-minute TTL', () => {
  const code = generateFiveDigitCode(() => 0.5);
  assert.match(code, /^[0-9]{5}$/);

  const now = 1_700_000_000_000;
  const session = createUssdSession(now, () => 0.25);
  assert.equal(verifyUssdSessionCode(null, session.code, now).valid, false);
  assert.equal(verifyUssdSessionCode(session, '00000', now).valid, false);
  assert.equal(verifyUssdSessionCode(session, session.code, now + 10_000).valid, true);
  assert.equal(
    verifyUssdSessionCode(session, session.code, now + USSD_CODE_TTL_MS + 1).valid,
    false
  );
});

test('sendTelegramVerificationCode returns explicit failure when server & fallback are unconfigured', async () => {
  const res = await sendTelegramVerificationCode({
    code: '12345',
    email: 'user@example.com',
    currentBeamId: '12345678',
  });
  assert.equal(res.ok, false);
  assert.ok(res.error && res.error.length > 0);
});
