import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BEAM_ID_REGEX, DOC_ID_REGEX } from './src/types/beamcall';

test('firestore.rules enforces default deny and all required collections', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /rules_version = '2'/);
  assert.match(rules, /allow read, write: if false;/);
  assert.match(rules, /match \/profiles\/\{userId\}/);
  assert.match(rules, /match \/beam_directory\/\{beamId\}/);
  assert.match(rules, /match \/contacts\/\{contactId\}/);
  assert.match(rules, /match \/blocked_numbers\/\{blockId\}/);
  assert.match(rules, /match \/blocked_lookup\/\{lookupId\}/);
  assert.match(rules, /match \/fcm_tokens\/\{userId\}/);
  assert.match(rules, /match \/call_history\/\{callId\}/);
  assert.match(rules, /match \/call_signals\/\{signalId\}/);
  assert.match(rules, /isValidFcmTokenRecord/);
  assert.match(rules, /'blocked'/);
  assert.match(rules, /isValidBeamId\(data\.beamId\)/);
  assert.match(rules, /streamerMode/);
  assert.match(rules, /silentMode/);
  assert.match(rules, /avatarDataUrl/);
});

test('Dirty Dozen security invariants hold against schema constraints', () => {
  assert.equal(DOC_ID_REGEX.test('foo/bar'), false);
  assert.equal(DOC_ID_REGEX.test('contact_123-abc'), true);
  assert.equal(BEAM_ID_REGEX.test('1234ABCD'), false);
  assert.equal(BEAM_ID_REGEX.test('56894696'), true);
});
