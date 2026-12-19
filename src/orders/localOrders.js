import { hosted, table, query } from '../config/hosted.js';
import fs from 'fs';
import path from 'path';
import { getCutLuyPayment } from '../integrations/cutluy.js';
import { checkProviderOrder, createProviderOrder } from '../integrations/vngzz2game.js';

const filePath = path.join(process.cwd(), 'data', 'local-orders.json');
const inflight = new Set();

export async function readAll(pendingOnly = false) {
  if (hosted) {
    const result = {};
    for (let start = 0; ; start += 500) {
      let req = table('provider_orders').select('order_number,payload').order('order_number').range(start, start + 499);
      if (pendingOnly) req = req.or('payload->>payment_status.eq.PENDING,payload->>topup_status.eq.PROCESSING')
        .not('payload->>payment_id','is',null);
      const rows = await query(req);
      for (const row of rows) result[row.order_number] = row.payload;
      if (rows.length < 500) return result;
    }
  }
  return readFile();
}

function readFile() {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return {};
  }
}

function writeAll(orders) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath + '.tmp', JSON.stringify(orders, null, 2));
  fs.renameSync(filePath + '.tmp', filePath);
}

export async function saveLocalOrder(order) {
  if (hosted) {
    await query(table('provider_orders').insert({ order_number: order.order_number, payload: order }));
    return order;
  }
  const orders = readFile();
  orders[order.order_number] = order;
  writeAll(orders);
  return order;
}

export async function getLocalOrder(orderNumber) {
  if (hosted) {
    const row = await query(table('provider_orders').select('payload').eq('order_number',orderNumber).maybeSingle());
    return row?.payload || null;
  }
  const orders = readFile();
  return Object.hasOwn(orders, orderNumber) ? orders[orderNumber] : null;
}

export async function updateLocalOrder(orderNumber, patch, expectedState) {
  if (hosted) {
    // Compare revisions so a webhook and a poll cannot both submit the same top-up.
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await query(table('provider_orders').select('payload,revision').eq('order_number', orderNumber).single());
      if (expectedState && row.payload.topup_status !== expectedState) return null;
      if (patch.payment_id && row.payload.payment_id && patch.payment_id !== row.payload.payment_id) throw new Error('Payment conflict');
      const payload = { ...row.payload, ...patch, updated_at: new Date().toISOString() };
      const updated = await query(table('provider_orders').update({ payload, revision: row.revision + 1 })
        .eq('order_number', orderNumber).eq('revision',row.revision).select('revision'));
      if (updated.length) return payload;
    }
    throw Object.assign(new Error('Order changed. Retry.'), { statusCode: 409 });
  }
  const orders = readFile();
  if (!orders[orderNumber] || (expectedState && orders[orderNumber].topup_status !== expectedState)) return null;
  orders[orderNumber] = { ...orders[orderNumber], ...patch, updated_at: new Date().toISOString() };
  writeAll(orders);
  return orders[orderNumber];
}

function cents(amount) {
  if (!['string', 'number'].includes(typeof amount) || !/^\d+(?:\.\d{1,2})?$/.test(String(amount))) return null;
  const value = Math.round(Number(amount) * 100);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function matchesPayment(order, payment) {
  return Boolean(order && payment?.id && payment.reference_id === order.order_number &&
    (!order.payment_id || order.payment_id === payment.id) &&
    payment.currency === 'USD' && order.currency === 'USD' &&
    cents(order.total_amount) && cents(order.total_amount) === cents(payment.amount));
}

function recordResult(order, result) {
  const data = result?.data ?? result;
  const status = String(data?.order_status || result?.order_status || data?.status || '').toUpperCase();
  const reference = data?.reference ?? result?.reference;
  const transaction = data?.order_id || result?.order_id || data?.transaction_id || result?.transaction_id;
  let state = 'MANUAL_REVIEW';
  if ((!reference || reference === order.order_number) &&
      (!transaction || !order.provider_transaction_id || order.provider_transaction_id === transaction)) {
    if (result?.success === false || data?.success === false || ['FAILED','ERROR','REJECTED','CANCELLED'].includes(status)) state = 'FAILED';
    else if (['PROCESSING','PENDING','IN_PROGRESS','QUEUED'].includes(status)) state = 'PROCESSING';
    else if (['SUCCESS','COMPLETED','DELIVERED','SUCCEEDED'].includes(status) &&
      (data?.order_status || result?.order_status || transaction)) state = 'SUCCESS';
  }
  return updateLocalOrder(order.order_number, {
    topup_status: state,
    provider_transaction_id: transaction || order.provider_transaction_id || null,
    provider_response: result,
    completed_at: state === 'SUCCESS' ? new Date().toISOString() : null,
  }, 'PROCESSING');
}

export async function fulfillLocalOrder(orderNumber, payment) {
  const order = await getLocalOrder(orderNumber);
  if (!matchesPayment(order, payment) || order.payment_id !== payment.id ||
      order.topup_status !== 'PENDING_PAYMENT' || inflight.has(orderNumber)) return order;
  if (['failed', 'expired'].includes(payment.status)) {
    return (await updateLocalOrder(orderNumber, { payment_status: payment.status.toUpperCase() }, 'PENDING_PAYMENT')) || getLocalOrder(orderNumber);
  }
  if (payment.status !== 'paid') return order;
  if (!order.provider_product_code || !order.game_code || !order.player_info?.player_id || order.quantity !== 1) {
    return updateLocalOrder(orderNumber, { payment_status: 'PAID', topup_status: 'MANUAL_REVIEW' });
  }
  // Persist the claim before submitting. Retries may check the reference, never submit it twice.
  const claimed = await updateLocalOrder(orderNumber, { topup_status: 'PROCESSING', payment_status: 'PAID', submitted_at: new Date().toISOString() }, 'PENDING_PAYMENT');
  if (!claimed) return getLocalOrder(orderNumber);
  inflight.add(orderNumber);
  try {
    const result = await createProviderOrder({
      gameCode: order.game_code, productCode: order.provider_product_code,
      gameUserId: order.player_info.player_id, serverId: order.player_info.server_id, reference: orderNumber,
    });
    return await recordResult(order, result);
  } catch (err) {
    return updateLocalOrder(orderNumber, { topup_status: 'MANUAL_REVIEW', provider_error: err.message }, 'PROCESSING');
  } finally {
    inflight.delete(orderNumber);
  }
}

// Only follow payments bound by this server. No replay of historical or unlinked orders.
export async function reconcileOrder(order) {
  const ref = order.order_number;
  if (!order.payment_id || inflight.has(ref)) return;
  if (order.payment_status === 'PENDING') {
    const payment = await getCutLuyPayment(order.payment_id);
    return fulfillLocalOrder(ref, payment);
  }
  if (order.payment_status !== 'PAID' || order.topup_status !== 'PROCESSING') return;
  if (Date.now() - Date.parse(order.submitted_at) > 30 * 60_000) {
    return updateLocalOrder(ref, { topup_status: 'MANUAL_REVIEW' });
  }
  inflight.add(ref);
  try {
    return await recordResult(order, await checkProviderOrder(ref));
  } finally {
    inflight.delete(ref);
  }
}

export function startReconciliation() {
  async function tick() {
    try {
      const orders = Object.values(await readAll(true)).filter(o => o.payment_id &&
        (o.payment_status === 'PENDING' || o.topup_status === 'PROCESSING'));
      for (let i = 0; i < orders.length; i += 4) {
        const results = await Promise.allSettled(orders.slice(i, i + 4).map(async o => reconcileOrder(await getLocalOrder(o.order_number))));
        if (results.some(r => r.status === 'rejected')) console.warn('Order status check failed. Will retry.');
      }
    } catch {
      console.error('Could not reconcile local orders.');
    } finally {
      setTimeout(tick, 15000).unref();
    }
  }
  setTimeout(tick, 15000).unref();
}
