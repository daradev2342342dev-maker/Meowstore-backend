import crypto from 'crypto';
import axios from 'axios';

/**
 * Official ABA KHQR Merchant Integration Adapter
 * Does NOT generate fake QR codes. Requires real merchant credentials.
 */
export function getKhqrConfig() {
  const merchantId = process.env.ABA_KHQR_MERCHANT_ID;
  const apiKey = process.env.ABA_KHQR_API_KEY;
  const apiUrl = process.env.ABA_KHQR_API_URL;

  if (!merchantId || !apiKey || merchantId.includes('your_')) {
    return { configured: false };
  }
  return { configured: true, merchantId, apiKey, apiUrl };
}

export async function generateKhqrPayment({ tranId, amount, currency = 'USD', callbackUrl }) {
  const cfg = getKhqrConfig();
  if (!cfg.configured) {
    const err = new Error('ABA KHQR merchant credentials are not configured on the server.');
    err.statusCode = 503;
    err.code = 'KHQR_NOT_CONFIGURED';
    throw err;
  }

  const reqTime = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const formattedAmount = Number(amount).toFixed(2);
  const hash = crypto
    .createHmac('sha512', cfg.apiKey)
    .update(`${reqTime}${cfg.merchantId}${tranId}${formattedAmount}${currency}`)
    .digest('base64');

  const response = await axios.post(
    cfg.apiUrl,
    {
      req_time: reqTime,
      merchant_id: cfg.merchantId,
      tran_id: tranId,
      amount: formattedAmount,
      currency,
      callback_url: callbackUrl,
      hash,
    },
    { timeout: 15000 }
  );

  return response.data;
}
