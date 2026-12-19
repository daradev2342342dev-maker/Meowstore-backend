import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';

test('local readiness and admin reads report a Supabase outage', async t => {
  Object.assign(process.env, {
    NODE_ENV: 'test', RENDER: 'false', STORE_STORAGE: 'local',
    SUPABASE_URL: 'https://db.example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test',
  });
  const local = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
  const { default: app } = await import('../src/app.js');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const api = 'http://127.0.0.1:' + server.address().port + '/api/';
  for (const path of ['ready', 'admin/overview', 'admin/catalog']) {
    const response = await local(api + path, { headers: { 'x-dev-admin': 'true' } });
    assert.equal(response.status, 503, path);
    assert.equal((await response.json()).code, 'DATABASE_UNAVAILABLE');
  }
});
