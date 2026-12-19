import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import axios from 'axios';

test('checkout to KHQR to delivery, including retries and asynchronous completion', async t => {
  const cwd = process.cwd();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'meow-payments-'));
  process.chdir(temp);
  t.after(() => {
    process.chdir(cwd);
    fs.rmSync(temp, { recursive: true });
  });
  Object.assign(process.env, {
    SUPABASE_URL: 'https://db.example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test',
    VNGZZ_API_KEY: 'test', CUTLUY_API_KEY: 'test', CUTLUY_WEBHOOK_SECRET: 'test',
  });
  const fetchLocal = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).startsWith('http://127.0.0.1:')) return fetchLocal(url, options);
    if (String(url).includes('/products?')) return Response.json([{
      id: '00000000-0000-0000-0000-000000000001', game_id: 'game', games: { slug: 'mobile-legends' },
      sku: 'api:mlbb:sku', name: 'Custom', selling_price: 1.25,
    }]);
    const rows = String(url).includes('/games?') ? [{ id: 'game', name: 'Mobile Legends', slug: 'mobile-legends' }] : [];
    return Response.json(rows);
  });
  const payment = { id: 'payment_1', amount: '1.10', currency: 'USD', status: 'pending', qr_string: 'test' };
  let submissions = 0;
  let charges = 0;
  t.mock.method(axios, 'get', async url => {
    if (url.endsWith('/check_id')) return { data: { valid: true } };
    if (url.endsWith('/products')) return { data: { products: [{ product_code: 'sku', price: 1 }] } };
    if (url.endsWith('/check_order')) return { data: { order_status: 'COMPLETED', order_id: 'tx' } };
    assert.ok(url.endsWith('/payments/payment_1'));
    return { data: payment };
  });
  t.mock.method(axios, 'post', async (url, body) => {
    if (url.endsWith('/payments')) {
      charges++;
      assert.equal(body.amount, 1.1);
      assert.equal(body.idempotency_key, payment.reference_id);
      return { data: payment };
    }
    assert.ok(url.endsWith('/create_order'));
    assert.equal(body.product_code, 'sku');
    assert.equal(body.game_user_id, '123456');
    submissions++;
    return { data: { success: true, status: 'SUCCESS', order_status: 'PROCESSING', order_id: 'tx' } };
  });
  const { default: app } = await import('../src/app.js');
  const { reconcileOrder, getLocalOrder, matchesPayment } = await import('../src/orders/localOrders.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const api = 'http://127.0.0.1:' + server.address().port + '/api/';
  const post = (route, payload, extra = {}) => fetchLocal(api + route, {
    method: 'POST', headers: { 'content-type': 'application/json', ...extra },
    body: JSON.stringify(payload, null, 2),
  });
  const mapped = await post('checkout', { productId: '00000000-0000-0000-0000-000000000001',
    playerInfo: { player_id: '123456', server_id: '55' } });
  const saved = (await mapped.json()).data;
  assert.equal(mapped.status,201);
  assert.equal(saved.total_amount,1.25);
  assert.equal((await getLocalOrder(saved.order_number)).provider_product_code,'sku');
  const checkout = await post('checkout', { productId: 'api:mlbb:sku', playerInfo: { player_id: '123456', server_id: '55' } });
  const response = await checkout.json();
  assert.equal(checkout.status, 201, response.message);
  const ref = response.data.order_number;
  payment.reference_id = ref;
  const current = () => getLocalOrder(ref);
  for (const change of [{ amount: 0 }, { amount: '1.09' }, { amount: null }, { currency: 'KHR' }, { reference_id: '' }]) {
    assert.equal(matchesPayment(await current(), { ...payment, ...change }), false);
  }
  const create = () => post('khqr/cutluy-create', { amount: 0.01, referenceId: ref });
  assert.equal((await create()).status, 200);
  assert.equal((await create()).status, 200);
  assert.equal(charges, 1);
  payment.status = 'paid';
  const event = { type: 'payment.completed', data: { payment } };
  const stamp = Math.floor(Date.now() / 1000);
  const signature = crypto.createHmac('sha256','test').update(stamp + '.' + JSON.stringify(event, null, 2)).digest('hex');
  const webhook = () => post('webhooks/cutluy', event, { 'x-cutluy-signature': 't=' + stamp + ',v1=' + signature });
  assert.equal((await post('webhooks/cutluy', event)).status, 401);
  assert.equal(submissions, 0);
  assert.equal((await webhook()).status, 200);
  assert.equal((await current()).topup_status, 'PROCESSING');
  assert.equal((await webhook()).status, 200);
  assert.equal((await fetchLocal(api + 'khqr/cutluy-status/payment_1')).status, 200);
  await reconcileOrder(await current());
  assert.equal((await current()).topup_status, 'SUCCESS');
  assert.equal(submissions, 1);
  const tracking = await (await fetchLocal(api + 'tracking/' + ref)).json();
  assert.equal(tracking.data.topup_status, 'SUCCESS');
});
