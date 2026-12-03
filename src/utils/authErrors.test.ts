import test from 'node:test';
import assert from 'node:assert/strict';
import { mapFirebaseAuthError, validateEmailAndPassword } from './authErrors';

test('validateEmailAndPassword checks non-empty valid email and min 6-char password', () => {
  assert.equal(
    validateEmailAndPassword('', '123456'),
    'Please enter a valid email address.'
  );
  assert.equal(
    validateEmailAndPassword('not-an-email', '123456'),
    'Please enter a valid email address.'
  );
  assert.equal(
    validateEmailAndPassword('user@example.com', '12345'),
    'Password must be at least 6 characters.'
  );
  assert.equal(validateEmailAndPassword('  user@example.com  ', '123456'), null);
});

test('mapFirebaseAuthError maps required Firebase Auth error codes cleanly', () => {
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/invalid-credential' }),
    'Invalid email or password.'
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/wrong-password' }),
    'Invalid email or password.'
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/user-not-found' }),
    'Invalid email or password.'
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/email-already-in-use' }),
    'This email is already registered.'
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/weak-password' }),
    'Password must be at least 6 characters.'
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/invalid-email' }),
    'Please enter a valid email address.'
  );
  assert.equal(
    mapFirebaseAuthError({ code: 'auth/too-many-requests' }),
    'Too many attempts. Please try again later.'
  );
});
