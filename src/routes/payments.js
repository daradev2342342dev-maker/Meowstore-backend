import express from 'express';
import axios from 'axios';
import { getSupabaseOrThrow } from '../config/supabase.js';
import { createPayWayTransaction, verifyPayWayCallback } from '../integrations/abaPayway.js';
import { generateKhqrPayment } from '../integrations/abaKhqr.js';
import { submitTopUpToProvider } from '../providers/topupProvider.js';
import { verifyHmacSignature } from '../utils/crypto.js';
import { generateVngzzQr } from '../integrations/vngzz2game.js';
import { createCutLuyPayment, getCutLuyPayment, verifyCutLuyWebhook } from '../integrations/cutluy.js';
import { fulfillLocalOrder, getLocalOrder, matchesPayment, updateLocalOrder } from '../orders/localOrders.js';

const router = express.Router();

// POST /api/aba-payway/create
router.post('/aba-payway/create', async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { orderId } = req.body;
    const { data: order, error } = await supabase.from('orders').select('*').eq('id', orderId).single();
    if (error || !order) return res.status(404).json({ success: false, message: 'Order not found' });

    const paywayRes = await createPayWayTransaction({
      tranId: order.order_number,
      amount: order.total_amount,
      currency: order.currency,
      email: order.customer_email || '',
      returnUrl: `${process.env.FRONTEND_URL}/payment-result?order=${order.order_number}`,
      continueSuccessUrl: `${process.env.FRONTEND_URL}/payment-result?order=${order.order_number}`,
    });

    await supabase.from('payments').insert({
      order_id: order.id,
      payment_method_code: 'ABA_PAYWAY',
      transaction_ref: order.order_number,
      amount: order.total_amount,
      currency: order.currency,
      status: 'PENDING',
      raw_response: paywayRes,
    });

    res.json({ success: true, data: paywayRes });
  } catch (err) {
    next(err);
  }
});

// POST /api/khqr/create
router.post('/khqr/create', async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { orderId } = req.body;
    const { data: order, error } = await supabase.from('orders').select('*').eq('id', orderId).single();
    if (error || !order) return res.status(404).json({ success: false, message: 'Order not found' });

    const khqrRes = await generateKhqrPayment({
      tranId: order.order_number,
      amount: order.total_amount,
      currency: order.currency,
      callbackUrl: process.env.ABA_PAYWAY_CALLBACK_URL,
    });

    await supabase.from('payments').insert({
      order_id: order.id,
      payment_method_code: 'ABA_KHQR',
      transaction_ref: order.order_number,
      amount: order.total_amount,
      currency: order.currency,
      status: 'PENDING',
      qr_string: khqrRes.qrString || null,
      raw_response: khqrRes,
    });

    res.json({ success: true, data: khqrRes });
  } catch (err) {
    next(err);
  }
});

// POST /api/webhooks/aba-payway
router.post('/webhooks/aba-payway', async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const { tran_id: tranId, status, amount, currency, hash } = req.body;

    const isValid = verifyPayWayCallback({ tranId, status, amount, currency, hash });

    await supabase.from('webhook_events').insert({
      source: 'ABA_PAYWAY',
      event_type: 'PAYMENT_CALLBACK',
      signature_valid: isValid,
      payload: req.body,
      processed: false,
    });

    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid callback signature' });
    }

    const { data: order } = await supabase.from('orders').select('*').eq('order_number', tranId).single();
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    // Prevent duplicate processing
    if (order.payment_status === 'PAID') {
      return res.json({ success: true, message: 'Already processed' });
    }

    // Verify amount & currency match
    if (Number(amount) !== Number(order.total_amount) || currency !== order.currency) {
      return res.status(400).json({ success: false, message: 'Amount or currency mismatch' });
    }

    if (String(status) === '0' || String(status).toUpperCase() === 'APPROVED') {
      await supabase
        .from('orders')
        .update({ payment_status: 'PAID', topup_status: 'PAID' })
        .eq('id', order.id);

      await supabase
        .from('payments')
        .update({ status: 'PAID', paid_at: new Date().toISOString() })
        .eq('transaction_ref', tranId);

      // Trigger automatic top-up if provider is mapped
      const { data: mapping } = await supabase
        .from('api_products')
        .select('*, api_providers(*)')
        .eq('product_id', order.product_id)
        .eq('is_active', true)
        .maybeSingle();

      if (mapping?.api_providers) {
        try {
          const topupRes = await submitTopUpToProvider({
            provider: mapping.api_providers,
            providerProductId: mapping.provider_product_id,
            order,
            playerInfo: order.player_info,
          });
          await supabase
            .from('orders')
            .update({ topup_status: 'PROCESSING', provider_transaction_id: topupRes.providerOrderId })
            .eq('id', order.id);
        } catch (providerErr) {
          await supabase.from('orders').update({ topup_status: 'MANUAL_REVIEW' }).eq('id', order.id);
        }
      }
    }

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/webhooks/topup-provider
router.post('/webhooks/topup-provider', async (req, res, next) => {
  try {
    const supabase = getSupabaseOrThrow();
    const signature = req.headers['x-provider-signature'];
    const { reference_id: orderNumber, status, transaction_id: providerTxId } = req.body;

    const secret = process.env.TOPUP_WEBHOOK_SECRET || '';
    const isValid = secret ? verifyHmacSignature(JSON.stringify(req.body), signature, secret) : false;

    await supabase.from('webhook_events').insert({
      source: 'TOPUP_PROVIDER',
      event_type: 'DELIVERY_CALLBACK',
      signature_valid: isValid,
      payload: req.body,
      processed: isValid,
    });

    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid provider signature' });
    }

    const nextStatus = status === 'SUCCESS' ? 'SUCCESS' : status === 'FAILED' ? 'FAILED' : 'PROCESSING';
    await supabase
      .from('orders')
      .update({
        topup_status: nextStatus,
        provider_transaction_id: providerTxId,
        completed_at: nextStatus === 'SUCCESS' ? new Date().toISOString() : null,
      })
      .eq('order_number', orderNumber);

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/khqr/vngzz-generate
router.post('/khqr/vngzz-generate', async (req, res, next) => {
  try {
    const { amount, currency = 'USD', slot = 'SLOT_3' } = req.body;
    const data = await generateVngzzQr({ amount, currency, slot });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// POST /api/webhooks/vngzz-payway
router.post('/webhooks/vngzz-payway', async (req, res, next) => {
  try {
    const signature = req.headers['x-payway-signature'];
    const secret = process.env.WEBHOOK_SECRET || '';
    const isValid = secret ? verifyHmacSignature(JSON.stringify(req.body), signature, secret) : false;

    if (!isValid) {
      return res.status(401).send('Invalid webhook signature');
    }

    if (req.body?.event === 'transaction.paid') {
      console.log('Payment confirmed for tx:', req.body?.data?.transaction_id);
    }
    return res.sendStatus(200);
  } catch (err) {
    next(err);
  }
});

function khqrImageUrl(qr) {
  return `https://cutluy.com/api/render/khqr/${encodeURIComponent(qr)}.svg`;
}

// Fetch only the provider's image so the browser can export it on a canvas.
router.post('/khqr/image', async (req, res) => {
  const qr = req.body?.qr;
  if (typeof qr !== 'string' || !qr.trim() || qr.length > 4096) {
    return res.status(400).json({ message: 'Invalid KHQR data' });
  }
  try {
    const image = await axios.get(khqrImageUrl(qr), {
      responseType: 'arraybuffer', timeout: 10000, maxRedirects: 0, maxContentLength: 2097152,
    });
    if (!/^image\/svg\+xml\b/i.test(image.headers['content-type'])) {
      return res.sendStatus(502);
    }
    res.set('Cache-Control', 'no-store').type('application/octet-stream').send(image.data);
  } catch {
    res.status(502).json({ message: 'KHQR image unavailable' });
  }
});

// Resolve prices from saved orders. CutLuy uses the same idempotency key on retries.
router.post('/khqr/cutluy-create', async (req, res, next) => {
  try {
    const { referenceId } = req.body;
    const order = typeof referenceId === 'string' && await getLocalOrder(referenceId);
    if (!order?.provider_product_code || !order.game_code || !order.player_info?.player_id ||
        order.quantity !== 1 || order.payment_method_code !== 'ABA_KHQR') {
      return res.status(400).json({ message: 'Select a supported game package and verify the player ID first.' });
    }
    if (!order.payment_id && (order.payment_status !== 'PENDING' || order.topup_status !== 'PENDING_PAYMENT')) {
      return res.status(409).json({ message: 'This order is no longer waiting for payment.' });
    }
    const payment = order.payment_id
      ? await getCutLuyPayment(order.payment_id)
      : await createCutLuyPayment({ amount: order.total_amount, referenceId });
    if (!matchesPayment(await getLocalOrder(referenceId), payment)) {
      return res.status(502).json({ message: 'Payment details do not match the order.' });
    }
    if (!order.payment_id) await updateLocalOrder(referenceId, { payment_id: payment.id });
    const current = await fulfillLocalOrder(referenceId, payment);
    res.json({ success: true, data: {
      ...payment, topup_status: current?.topup_status || 'PROCESSING',
      qr_svg_url: payment.qr_string ? khqrImageUrl(payment.qr_string) : null,
    } });
  } catch (err) { next(err); }
});

router.get('/khqr/cutluy-status/:paymentId', async (req, res, next) => {
  try {
    const { paymentId } = req.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(paymentId)) return res.sendStatus(400);
    const payment = await getCutLuyPayment(paymentId);
    const reference = payment?.reference_id;
    const order = reference && await getLocalOrder(reference);
    if (!order || order.payment_id !== paymentId || !matchesPayment(order, payment)) {
      return res.status(404).json({ message: 'Matching payment not found.' });
    }
    const current = await fulfillLocalOrder(reference, payment);
    res.set('Cache-Control', 'no-store').json({ success: true, data: {
      id: payment.id, status: payment.status, topup_status: current?.topup_status || 'PROCESSING',
      provider_transaction_id: current?.provider_transaction_id,
    } });
  } catch (err) { next(err); }
});

router.post('/webhooks/cutluy', async (req, res, next) => {
  try {
    if (!verifyCutLuyWebhook(req.rawBody, req.get('X-CutLuy-Signature'))) return res.sendStatus(401);
    if (req.body?.type === 'payment.completed') {
      const payment = req.body.data?.payment;
      const order = payment?.reference_id && await getLocalOrder(payment.reference_id);
      if (!order?.payment_id || !matchesPayment(order, payment) || payment.status !== 'paid') {
        return res.sendStatus(409);
      }
      await fulfillLocalOrder(order.order_number, payment);
    }
    res.sendStatus(200);
  } catch (err) { next(err); }
});

export default router;
