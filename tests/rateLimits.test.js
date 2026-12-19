import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';

test('payment polling cannot exhaust homepage, admin or checkout quotas', async t => {
  process.env.SUPABASE_URL = '';
  process.env.CUTLUY_API_KEY = 'test';
  t.mock.method(axios, 'get', async () => ({ data: { status: 'pending' } }));
  const { default: app } = await import('../src/app.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const get = path => fetch('http://127.0.0.1:' + server.address().port + '/api/' + path);
  for (let i = 0; i < 60; i++) {
    const response = await get('khqr/cutluy-status/test');
    // An unlinked payment must not expose provider details.
    assert.equal(response.status, 404);
    await response.json();
  }
  const blocked = await get('khqr/cutluy-status/test');
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal((await blocked.json()).code, 'RATE_LIMITED');
  for (const path of ['games', 'site-content']) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('ratelimit-limit'), '120');
  }
  const admin = await get('admin/overview');
  assert.equal(admin.status, 401);
  assert.equal(admin.headers.get('ratelimit-remaining'), '89');
  assert.equal((await get('health')).headers.get('ratelimit-remaining'), null);
  assert.equal((await get('users/me')).headers.get('ratelimit-remaining'), '199');
});
