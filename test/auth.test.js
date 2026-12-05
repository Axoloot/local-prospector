import { test } from 'node:test';
import assert from 'node:assert/strict';

test('login page, session cookie and basic auth', async () => {
  process.env.APP_PASSWORD = 's3cret:pw';
  process.env.DATA_FILE = '/tmp/lp-auth-test.json';
  const { server } = await import('../server.js?auth');
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (password) => fetch(`${base}/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password }) });
  try {
    // Signed out: API says 401, pages redirect to the login page (no browser pop-up).
    const api = await fetch(`${base}/api/config`);
    assert.equal(api.status, 401);
    assert.equal(api.headers.get('www-authenticate'), null);
    const home = await fetch(`${base}/`, { redirect: 'manual' });
    assert.equal(home.status, 303);
    assert.equal(home.headers.get('location'), '/login');
    const page = await fetch(`${base}/login`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /type="password"/);

    // Wrong password: no cookie.
    const bad = await post('nope');
    assert.equal(bad.status, 401);
    assert.equal(bad.headers.get('set-cookie'), null);

    // Right password: HttpOnly session cookie that opens the API.
    const ok = await post('s3cret:pw');
    assert.equal(ok.status, 303);
    const setCookie = ok.headers.get('set-cookie');
    assert.match(setCookie, /lp_session=.+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000/);
    const cookie = setCookie.split(';')[0];
    assert.equal((await fetch(`${base}/api/config`, { headers: { cookie } })).status, 200);
    // A tampered cookie is rejected.
    assert.equal((await fetch(`${base}/api/config`, { headers: { cookie: cookie.slice(0, -2) + 'xx' } })).status, 401);
    // Signing out clears the cookie.
    const out = await fetch(`${base}/logout`, { method: 'POST', redirect: 'manual', headers: { cookie } });
    assert.match(out.headers.get('set-cookie'), /Max-Age=0/);

    // Scripts can still use HTTP Basic auth.
    const good = 'Basic ' + Buffer.from('admin:s3cret:pw').toString('base64');
    assert.equal((await fetch(`${base}/api/config`, { headers: { authorization: good } })).status, 200);

    // Too many wrong passwords from one address are slowed down.
    for (let i = 0; i < 8; i++) await post('nope');
    assert.equal((await post('s3cret:pw')).status, 429);
  } finally {
    server.close();
    delete process.env.APP_PASSWORD;
  }
});
