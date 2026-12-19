import crypto from 'crypto';
import axios from 'axios';

/**
 * Official ABA PayWay Merchant API Adapter
 * Keeps all merchant credentials on the backend.
 */
export function getPayWayConfig() {
  const merchantId = process.env.ABA_PAYWAY_MERCHANT_ID;
  const apiKey = process.env.ABA_PAYWAY_API_KEY;
  const apiUrl = process.env.ABA_PAYWAY_API_URL;
  const checkUrl = process.env.ABA_PAYWAY_CHECK_URL;

  if (!merchantId || !apiKey || merchantId.includes('your_')) {
    return { configured: false };
  }
  return { configured: true, merchantId, apiKey, apiUrl, checkUrl };
}

export function generatePayWayHash(str, apiKey) {
  return crypto.createHmac('sha512', apiKey).update(str).digest('base64');
}

export async function createPayWayTransaction({ tranId, amount, currency = 'USD', email = '', returnUrl, continueSuccessUrl }) {
  const cfg = getPayWayConfig();
  if (!cfg.configured) {
    const err = new Error('ABA PayWay merchant credentials are not configured on the server.');
    err.statusCode = 503;
    err.code = 'PAYWAY_NOT_CONFIGURED';
    throw err;
  }

  const reqTime = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const formattedAmount = Number(amount).toFixed(2);
  const hashInput = `${reqTime}${cfg.merchantId}${tranId}${formattedAmount}${email}${returnUrl || ''}${continueSuccessUrl || ''}`;
  const hash = generatePayWayHash(hashInput, cfg.apiKey);

  const payload = {
    req_time: reqTime,
    merchant_id: cfg.merchantId,
    tran_id: tranId,
    amount: formattedAmount,
    currency,
    email,
    return_url: returnUrl,
    continue_success_url: continueSuccessUrl,
    hash,
  };

  const response = await axios.post(cfg.apiUrl, payload, { timeout: 15000 });
  return response.data;
}

export function verifyPayWayCallback({ tranId, status, amount, currency, hash }) {
  const cfg = getPayWayConfig();
  if (!cfg.configured) return false;
  if (!tranId || !hash) return false;

  const expected = generatePayWayHash(`${tranId}${status}${amount}${currency}`, cfg.apiKey);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(hash));
  } catch {
    return false;
  }
}
