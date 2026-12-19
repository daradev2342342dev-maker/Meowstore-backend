import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import axios from 'axios';

test('provider edits are shared by admin, storefront and checkout', async t => {
  const cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meow-packages-'));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true });
  });
  process.env.NODE_ENV = 'test';
  process.env.SUPABASE_URL = '';
  process.env.VNGZZ_API_KEY = 'test';
  t.mock.method(axios, 'get', async () => ({ data: { products: [
    { product_code: 'demo/1', name: 'Starter', price: 1 },
    { product_code: 'demo2', name: 'Second', price: 2 },
  ] } }));
  const { default: app } = await import('../src/app.js');
  const { findLiveProduct } = await import('../src/catalog/livePackages.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const api = 'http://127.0.0.1:' + server.address().port + '/api';
  const id = 'api:mlbb:demo/1';
  const url = api + '/admin/products/' + encodeURIComponent(id);
  const headers = { 'x-dev-admin': 'true', 'content-type': 'application/json' };
  const put = patch => fetch(url, { method: 'PUT', headers, body: JSON.stringify(patch) });
  const game = async () => (await (await fetch(api + '/games/mobile-legends')).json()).data;
  assert.equal((await fetch(url, { method: 'PUT' })).status, 401);
  for (const patch of [{ cost_price: 1 }, { provider_product_code: 'other' }, { selling_price: -2 }, { name: ' ' }]) {
    assert.equal((await put(patch)).status, 400);
  }
  const edited = await put({ name: 'New', selling_price: 3.45, display_order: 2 });
  assert.equal(edited.status, 200);
  assert.equal((await game()).products[1].name, 'New');
  assert.equal((await findLiveProduct(id)).selling_price, 3.45);
  const admin = await (await fetch(api + '/admin/catalog', { headers })).json();
  assert.equal(admin.data.products.find(p => p.id === id).customized, true);
  assert.equal((await fetch(url + '/toggle', { headers, method: 'PATCH' })).status, 200);
  assert.equal((await game()).products.length, 1);
  assert.equal(await findLiveProduct(id), null);
  const hidden = await (await fetch(api + '/products')).json();
  assert.ok(!hidden.data.some(p => p.id === id));
  assert.equal((await fetch(url + '/overrides', { headers, method: 'DELETE' })).status, 200);
  assert.equal((await findLiveProduct(id)).selling_price, 1.1);
  assert.equal((await game()).products[0].name, 'Starter');
  const fields = { quantity: 86, bonus_quantity: 8, product_type: 'Diamonds', region: 'KH' };
  for (const patch of [{ quantity: -1 }, { bonus_quantity: 0.1 }, { product_type: '' }, { region: ' ' }]) {
    const res = await fetch(api + '/admin/products', { method: 'POST', headers,
      body: JSON.stringify({ game_id: (await game()).id, name: 'Invalid', sku: id, selling_price: 2, ...patch }) });
    assert.equal(res.status, 400);
  }
  assert.equal((await put(fields)).status, 400);
  const create = game_id => fetch(api + '/admin/products', { method: 'POST', headers,
    body: JSON.stringify({ game_id, name: 'Custom', selling_price: 2, sku: id, ...fields }) });
  assert.equal((await create('mcgg-1')).status, 400);
  assert.equal((await create((await game()).id)).status, 201);
  const custom = async () => (await game()).products.find(p => p.name === 'Custom');
  const saved = await custom();
  for (const [key,value] of Object.entries(fields)) assert.equal(saved[key], value);
  assert.equal(saved.can_top_up, true);
  assert.equal((await custom()).sku, undefined);
  await fetch(url + '/toggle', { headers, method: 'PATCH' });
  assert.equal((await custom()).can_top_up, false);
});
