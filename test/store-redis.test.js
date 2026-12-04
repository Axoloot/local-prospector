import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// A tiny fake of the Upstash REST pipeline API, enough for the store.
test('Redis backend (Upstash REST) stores leads and searches', async () => {
  const hashes = {}, lists = {};
  let auth;
  const srv = http.createServer(async (req, res) => {
    auth = req.headers.authorization;
    let raw = '';
    for await (const c of req) raw += c;
    const out = JSON.parse(raw).map(([cmd, key, ...args]) => {
      const h = (hashes[key] ||= {}), l = (lists[key] ||= []);
      switch (cmd) {
        case 'HSET': for (let i = 0; i < args.length; i += 2) h[args[i]] = args[i + 1]; return { result: args.length / 2 };
        case 'HMGET': return { result: args.map((f) => h[f] ?? null) };
        case 'HVALS': return { result: Object.values(h) };
        case 'LPUSH': l.unshift(...args); return { result: l.length };
        case 'LTRIM': lists[key] = l.slice(Number(args[0]), Number(args[1]) + 1); return { result: 'OK' };
        case 'LRANGE': return { result: l.slice(Number(args[0]), Number(args[1]) + 1) };
        default: return { error: `unknown ${cmd}` };
      }
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out));
  });
  await new Promise((r) => srv.listen(0, r));
  process.env.KV_REST_API_URL = `http://127.0.0.1:${srv.address().port}`;
  process.env.KV_REST_API_TOKEN = 'tok';
  const store = await import('../lib/store.js?redis');
  try {
    assert.equal(store.backend, 'redis');
    const [a] = await store.upsertLeads([{ id: 'osm:1', name: 'A', website: 'a.fr' }]);
    assert.equal(a.status, 'new');
    await store.updateLead('osm:1', { status: 'contacted', audit: { status: 'done' } });
    const [again] = await store.upsertLeads([{ id: 'osm:1', name: 'A', website: 'a.fr', phone: '01' }]);
    assert.equal(again.status, 'contacted', 'status kept when the same business is found again');
    assert.equal(again.audit.status, 'done');
    assert.equal(again.phone, '01');
    await store.addSearch({ id: 's1', ids: ['osm:1'] });
    assert.equal((await store.getSearch('s1')).ids[0], 'osm:1');
    assert.equal((await store.listAllLeads()).length, 1);
    assert.equal(auth, 'Bearer tok');
  } finally {
    srv.close();
  }
});
