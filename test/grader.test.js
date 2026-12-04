import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { SITES } from './fixtures/sites.js';

process.env.PAGESPEED_DISABLED = '1';
process.env.WAYBACK_DISABLED = '1';
process.env.GUESS_WEBSITES = '0';
delete process.env.ANTHROPIC_API_KEY;

const { auditBusiness } = await import('../lib/grader/index.js');
const { copyrightYear, dynamicYear } = await import('../lib/grader/freshness.js');
const { combine, letter } = await import('../lib/grader/score.js');

let site, base;
before(async () => {
  site = http.createServer((req, res) => {
    const html = SITES[req.url];
    res.writeHead(html ? 200 : 404, { 'content-type': 'text/html' });
    res.end(html || 'not found');
  });
  await new Promise((r) => site.listen(0, r));
  base = `http://127.0.0.1:${site.address().port}`;
});
after(() => site.close());

test('no website gives the top lead type', async () => {
  const a = await auditBusiness({ name: 'X', website: null });
  assert.equal(a.leadType, 'no-website');
  assert.equal(a.leadScore, 95);
  const s = await auditBusiness({ name: 'X', website: null, social: 'https://facebook.com/x' });
  assert.equal(s.leadType, 'social-only');
});

test('old table-layout site is graded low', async () => {
  const a = await auditBusiness({ name: 'Boulangerie', website: `${base}/old` });
  assert.equal(a.status, 'done');
  assert.ok(a.quality < 55, `quality ${a.quality}`);
  assert.ok(['D', 'E', 'F'].includes(a.grade), a.grade);
  assert.equal(a.leadType, 'outdated');
  assert.equal(a.criteria.freshness.latest.slice(0, 4), '2014');
  assert.ok(a.findings.some((f) => /mobile/i.test(f.en)));
  assert.ok(a.findings.some((f) => /jQuery 1\.8\.3/.test(f.en)));
});

test('modern site is graded well', async () => {
  const a = await auditBusiness({ name: 'Atelier', website: `${base}/modern` });
  assert.ok(a.criteria.modern.score >= 70, `modern ${a.criteria.modern.score}`);
  assert.equal(a.criteria.freshness.score, 100);
  assert.equal(a.criteria.vibe.verdict, 'unlikely');
  assert.ok(a.quality > 70, `quality ${a.quality}`);
});

test('vibe coded site is detected', async () => {
  const a = await auditBusiness({ name: 'Glow', website: `${base}/vibe` });
  assert.equal(a.criteria.vibe.verdict, 'likely');
  assert.equal(a.leadType, 'vibe-coded');
  assert.equal(a.criteria.type.label, 'Lovable');
});

test('parked and dead sites are broken leads', async () => {
  const p = await auditBusiness({ name: 'Garage', website: `${base}/parked` });
  assert.equal(p.leadType, 'broken');
  const d = await auditBusiness({ name: 'Gone', website: `${base}/missing` });
  assert.equal(d.leadType, 'broken');
  const u = await auditBusiness({ name: 'Nowhere', website: 'http://127.0.0.1:1' });
  assert.equal(u.leadType, 'broken');
});

test('copyright parsing', () => {
  assert.equal(copyrightYear('© 2009-2016 Foo'), 2016);
  assert.equal(copyrightYear('Copyright &copy; 2019 Bar'), 2019);
  assert.equal(copyrightYear('no year here'), null);
  assert.ok(dynamicYear('© <script>document.write(new Date().getFullYear())</script>'));
});

test('missing criteria are reweighted', () => {
  assert.equal(combine({ type: { score: 80 }, modern: { score: 40 }, lighthouse: { score: null } }), 65);
  assert.equal(letter(90), 'A');
  assert.equal(letter(10), 'F');
});
