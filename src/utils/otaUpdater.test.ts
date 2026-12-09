import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSemver, parseOtaManifest } from './otaManifest';

test('compareSemver compares major.minor.patch versions accurately', () => {
  assert.ok(compareSemver('1.2.1', '1.2.0') > 0);
  assert.ok(compareSemver('2.0.0', '1.9.9') > 0);
  assert.equal(compareSemver('1.2.0', '1.2'), 0);
  assert.ok(compareSemver('1.1.9', '1.2.0') < 0);
});

test('parseOtaManifest accepts valid HTTPS manifest and rejects invalid ones', () => {
  const valid = parseOtaManifest({
    version: '1.2.1',
    minNativeVersion: '1.2',
    url: 'https://github.com/embedyt/bc/releases/download/v1.2.1/dist.zip',
    forceUpdate: true,
    patchNotes: 'Виправлено з’єднання та додано OTA.',
  });
  assert.ok(valid);
  assert.equal(valid.version, '1.2.1');
  assert.equal(valid.forceUpdate, true);

  assert.equal(
    parseOtaManifest({
      version: '1.2.1',
      minNativeVersion: '1.2',
      url: 'http://insecure.example.com/dist.zip',
      forceUpdate: false,
      patchNotes: 'Test',
    }),
    null
  );

  assert.equal(
    parseOtaManifest({
      version: 'bad-version',
      minNativeVersion: '1.2',
      url: 'https://github.com/embedyt/bc/releases/download/v1.2.1/dist.zip',
    }),
    null
  );
});
