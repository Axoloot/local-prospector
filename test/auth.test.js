import { test } from 'node:test';
import assert from 'node:assert/strict';

test('password protection', async () => {
  process.env.APP_PASSWORD = 's3cret:pw';
  process.env.DATA_FILE = '/tmp/lp-auth-test.json';
  const { server } = await import('../server.js?auth');
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/config`)).status, 401);
    const bad = 'Basic ' + Buffer.from('admin:nope').toString('base64');
    assert.equal((await fetch(`${base}/api/config`, { headers: { authorization: bad } })).status, 401);
    const good = 'Basic ' + Buffer.from('admin:s3cret:pw').toString('base64');
    assert.equal((await fetch(`${base}/api/config`, { headers: { authorization: good } })).status, 200);
  } finally {
    server.close();
    delete process.env.APP_PASSWORD;
  }
});
