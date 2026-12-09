import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSquareCropBox, isValidAvatarDataUrl } from './avatarImage';
import { MAX_AVATAR_DATA_URL_LENGTH } from '../types/beamcall';

test('computeSquareCropBox centers square crop on landscape and portrait dimensions', () => {
  assert.deepEqual(computeSquareCropBox(800, 400), { sx: 200, sy: 0, size: 400 });
  assert.deepEqual(computeSquareCropBox(300, 600), { sx: 0, sy: 150, size: 300 });
  assert.deepEqual(computeSquareCropBox(256, 256), { sx: 0, sy: 0, size: 256 });
});

test('isValidAvatarDataUrl accepts compact image data URLs and rejects oversized or invalid strings', () => {
  assert.equal(
    isValidAvatarDataUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='),
    true
  );
  assert.equal(isValidAvatarDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isValidAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isValidAvatarDataUrl('https://example.com/avatar.png'), false);
  assert.equal(isValidAvatarDataUrl(''), false);
  const oversized = `data:image/jpeg;base64,${'A'.repeat(MAX_AVATAR_DATA_URL_LENGTH)}`;
  assert.equal(isValidAvatarDataUrl(oversized), false);
});
