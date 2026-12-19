import test from 'node:test';
import assert from 'node:assert/strict';

test('Render readiness, CORS and Supabase persistence with competing workers', async t => {
  Object.assign(process.env, {
    RENDER: 'true', NODE_ENV: 'production', FRONTEND_URL: 'https://shop.example.invalid/',
    SUPABASE_URL: 'https://db.example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test',
    VNGZZ_API_KEY: 'test', CUTLUY_API_KEY: 'test', CUTLUY_WEBHOOK_SECRET: 'test',
  });
  const local = globalThis.fetch;
  let order, override;
  t.mock.method(globalThis, 'fetch', async (input, config) => {
    const url = new URL(input);
    assert.equal(url.host, 'db.example.invalid');
    const body = config.body && JSON.parse(config.body);
    if (config.method === 'GET' && url.searchParams.get('limit') === '0') return Response.json([]);
    if (url.pathname.endsWith('/package_overrides')) {
      if (config.method === 'POST') override = body;
      if (config.method === 'DELETE') override = null;
      return Response.json(override ? [override] : []);
    }
    assert.ok(url.pathname.endsWith('/provider_orders'));
    if (config.method === 'POST') order = { ...body, revision: 0 };
    if (config.method === 'PATCH') {
      if (url.searchParams.get('revision') !== 'eq.' + order.revision) return Response.json([]);
      order = { ...order, ...body };
    }
    return Response.json(new Headers(config.headers).get('accept')?.includes('object+json') ? order : [order]);
  });
  const { default: app } = await import('../src/app.js');
  const { saveLocalOrder, updateLocalOrder, getLocalOrder, readAll } = await import('../src/orders/localOrders.js');
  const { applyEdits, updateLivePackage } = await import('../src/catalog/packageEdits.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening',resolve));
  t.after(() => server.close());
  const api = 'http://127.0.0.1:' + server.address().port + '/api';
  const ready = await local(api + '/ready', { headers: { origin: 'https://shop.example.invalid' } });
  assert.equal(ready.status,200);
  assert.equal(ready.headers.get('access-control-allow-origin'), 'https://shop.example.invalid');
  delete process.env.CUTLUY_WEBHOOK_SECRET;
  const incomplete = await local(api + '/ready');
  assert.equal(incomplete.status,503);
  assert.deepEqual((await incomplete.json()).missing,['CUTLUY_WEBHOOK_SECRET']);
  const denied = await local(api + '/admin/overview', { headers: { origin: 'https://other.invalid', 'x-dev-admin': 'true' } });
  assert.equal(denied.status,401);
  assert.equal(denied.headers.get('access-control-allow-origin'),null);
  const base = { id: 'api:mlbb:test', selling_price: 10 };
  await updateLivePackage(base, { selling_price: 12 });
  assert.equal((await applyEdits([base]))[0].selling_price,12);
  await updateLivePackage(base,null);
  assert.equal((await applyEdits([base]))[0].selling_price,10);
  await saveLocalOrder({ order_number: 'T1', topup_status: 'PENDING_PAYMENT', payment_id: 'pay' });
  const claim = () => updateLocalOrder('T1',{ topup_status: 'PROCESSING' },'PENDING_PAYMENT');
  const results = await Promise.all([claim(),claim()]);
  assert.equal(results.filter(Boolean).length,1);
  assert.equal((await getLocalOrder('T1')).topup_status,'PROCESSING');
  assert.equal((await readAll(true)).T1.payment_id,'pay');
});
