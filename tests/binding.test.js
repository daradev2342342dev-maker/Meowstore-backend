import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

for (const [name, render] of [['Render', 'true'], ['missing platform flags', '']]) {
  test('HTTP listener uses 0.0.0.0 with ' + name, { timeout: 15000 }, async t => {
    const child = spawn(process.execPath, ['src/server.js'], {
      windowsHide: true,
      env: { ...process.env, PORT: '0', NODE_ENV: 'development', RENDER: render,
        DOTENV_CONFIG_PATH: 'no-test-env-file', SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' },
    });
    t.after(() => child.kill());
    const address = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('exit', code => reject(new Error('Server exited with ' + code)));
      child.stdout.on('data', chunk => {
        const match = String(chunk).match(/listening on (.+):(\d+)/);
        if (match) resolve(match);
      });
    });
    assert.equal(address[1], '0.0.0.0');
    const response = await fetch('http://127.0.0.1:' + address[2] + '/api/health');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'OK');
  });
}
