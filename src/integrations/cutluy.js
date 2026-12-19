import axios from 'axios';
import crypto from 'crypto';

const CUTLUY_BASE = 'https://cutluy.com/v1';

function getHeaders() {
  const key = process.env.CUTLUY_API_KEY;
  if (!key) {
    const err = new Error('CUTLUY_API_KEY is not configured in server .env');
    err.statusCode = 503;
    throw err;
  }
  return {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
}

export async function createCutLuyPayment({ amount, referenceId }) {
  const res = await axios.post(
    `${CUTLUY_BASE}/payments`,
    { amount: Number(amount), reference_id: referenceId, idempotency_key: referenceId },
    { headers: getHeaders(), timeout: 15000 }
  );
  return res.data;
}

export async function getCutLuyPayment(paymentId) {
  const res = await axios.get(`${CUTLUY_BASE}/payments/${encodeURIComponent(paymentId)}`, {
    headers: getHeaders(),
    timeout: 10000,
  });
  return res.data;
}

export function verifyCutLuyWebhook(rawBody, signatureHeader) {
  const secret = process.env.CUTLUY_WEBHOOK_SECRET;
  if (!secret || !signatureHeader || !rawBody) return false;
  const parts = Object.fromEntries(signatureHeader.split(',').map((p) => p.trim().split('=')));
  if (!parts.t || !parts.v1) return false;

  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  const fresh = Math.abs(Date.now() / 1000 - Number(parts.t)) < 300;
  try {
    return fresh && crypto.timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));
  } catch {
    return false;
  }
}
