import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBeamId,
  formatCallDuration,
  generateBeamId,
  isRawBeamIdLabel,
  isValidBeamId,
  maskBeamId,
  maskDialDisplay,
  maskEmail,
  sanitizeBeamIdDigits,
} from './beamId';

test('generateBeamId returns valid 8-digit BeamID', () => {
  const id = generateBeamId(() => 0.42);
  assert.equal(isValidBeamId(id), true);
  assert.equal(id.length, 8);
  assert.notEqual(id, '00000000');
});

test('formatBeamId formats 8 digits with center space', () => {
  assert.equal(formatBeamId('56894696'), '5689 4696');
  assert.equal(formatBeamId('5689'), '5689');
  assert.equal(formatBeamId('568946'), '5689 46');
  assert.equal(formatBeamId('5689-4696-11'), '5689 4696');
});

test('sanitizeBeamIdDigits strips non-digits and clamps to 8 chars', () => {
  assert.equal(sanitizeBeamIdDigits('56a89 46*96#1'), '56894696');
});

test('formatCallDuration formats MM:SS and HH:MM:SS cleanly', () => {
  assert.equal(formatCallDuration(0), '00:00');
  assert.equal(formatCallDuration(65), '01:05');
  assert.equal(formatCallDuration(3661), '01:01:01');
});

test('Streamer Mode masking helpers obscure BeamIDs, dial inputs, and emails', () => {
  assert.equal(maskBeamId(), '•••• ••••');
  assert.equal(maskEmail('user@example.com'), '••••••@••••');
  assert.equal(maskDialDisplay(''), '');
  assert.equal(maskDialDisplay('5689'), '••••');
  assert.equal(maskDialDisplay('56894696'), '•••• ••••');
  assert.equal(maskDialDisplay('*70747##'), '••••••••');
  assert.equal(isRawBeamIdLabel('5689 4696', '56894696'), true);
  assert.equal(isRawBeamIdLabel('56894696', '56894696'), true);
  assert.equal(isRawBeamIdLabel('Alex Rivera', '56894696'), false);
});
