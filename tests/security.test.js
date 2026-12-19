import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptSecret, decryptSecret, verifyHmacSignature } from '../src/utils/crypto.js';

test('encryptSecret and decryptSecret round-trip', () => {
  const secret = 'sk_live_meow_topup_secret_123';
  const encrypted = encryptSecret(secret);
  assert.notEqual(encrypted, secret);
  assert.equal(decryptSecret(encrypted), secret);
});

test('verifyHmacSignature validates matching signature and rejects tampered payload', async () => {
  const payload = JSON.stringify({ order: 'MEOW-123', status: 'SUCCESS' });
  const secret = 'webhook_secret_key';
  const crypto = await import('crypto');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(verifyHmacSignature(payload, sig, secret), true);
  assert.equal(verifyHmacSignature(payload + 'tamper', sig, secret), false);
});
