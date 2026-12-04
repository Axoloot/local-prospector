import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractContacts, contactLinks, normalizePhone } from '../lib/grader/contacts.js';

test('contact extraction', () => {
  const html = `<a href="mailto:contact@boulangerie-martin.fr">Écrire</a> info&#64;martin.fr
    <a href="tel:+33450000001">Appeler</a> Tél : 04.50.00.00.02 · image@2x.png · sentry@abc.ingest.sentry.io
    <a href="https://www.facebook.com/boulangeriemartin/">FB</a> <a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a>
    <a href="/contact">Contact</a> <a href="/mentions-legales">Mentions légales</a> <a href="https://other.fr/contact">x</a>`;
  const c = extractContacts(html);
  assert.deepEqual(c.emails, ['contact@boulangerie-martin.fr', 'info@martin.fr']);
  assert.deepEqual(c.phones, ['04 50 00 00 01', '04 50 00 00 02']);
  assert.deepEqual(c.socials, ['https://www.facebook.com/boulangeriemartin']);
  assert.deepEqual(contactLinks(html, 'https://boulangerie-martin.fr/'), ['https://boulangerie-martin.fr/contact', 'https://boulangerie-martin.fr/mentions-legales']);
  assert.equal(normalizePhone('0033 6 12 34 56 78'), '06 12 34 56 78');
});

let app, base;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-o-'));
before(async () => {
  Object.assign(process.env, { DATA_FILE: path.join(tmp, 'leads.json'), APP_PASSWORD: 'pw', MY_NAME: 'Camille', MY_EMAIL: 'camille@example.org', MY_PHONE: '06 00 00 00 00', MY_PORTFOLIO: 'https://camille.example.org', MY_SIRET: '123 456 789 00012' });
  const store = await import('../lib/store.js');
  await store.upsertLeads([
    { id: 'osm:node/1', source: 'osm', name: 'Boulangerie Martin', category: 'bakery', lat: 45.9, lon: 6.1, phone: '04 50 00 00 01', email: 'contact@martin.fr' },
    { id: 'osm:node/2', source: 'osm', name: 'Plomberie Durand', category: 'plumber', lat: 45.9, lon: 6.1 },
  ]);
  await store.updateLead('osm:node/1', { audit: { status: 'done', url: 'https://martin.fr', grade: 'E', quality: 30, leadType: 'outdated', criteria: {}, findings: [{ c: 'modern', sev: 3, en: 'Not mobile-friendly.', fr: "Le site n'est pas adapté au mobile." }] } });
  ({ server: app } = await import('../server.js'));
  await new Promise((r) => app.listen(0, r));
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => { app.close(); delete process.env.APP_PASSWORD; });

const auth = { authorization: 'Basic ' + Buffer.from('admin:pw').toString('base64'), 'content-type': 'application/json' };
const j = async (p, opts = {}) => {
  const r = await fetch(base + p, { ...opts, headers: { ...auth, ...(opts.headers || {}) } });
  const t = await r.text();
  try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; }
};

test('outreach, audit page, follow-ups and pipeline', async () => {
  const id = encodeURIComponent('osm:node/1');
  const o = await j(`/api/leads/${id}/outreach`, { method: 'POST', body: '{}', headers: { 'x-forwarded-host': 'prospect.example.fr', 'x-forwarded-proto': 'https' } });
  assert.equal(o.status, 200);
  assert.equal(o.body.email.to, 'contact@martin.fr');
  assert.match(o.body.shareUrl, /^https:\/\/prospect\.example\.fr\/r\/[\w-]{16}$/);
  assert.ok(o.body.email.body.includes(o.body.shareUrl), 'email links the audit page');
  assert.match(o.body.sms.body, /STOP/);
  // Email: audit summary, portfolio and SIRET; never says it was automatic or AI-made.
  for (const part of [o.body.email.body, o.body.email.html]) {
    assert.match(part, /Note globale : E \(30\/100\)/);
    assert.match(part, /adapté au mobile/);
    assert.match(part, /camille\.example\.org/);
    assert.match(part, /SIRET : 123 456 789 00012/);
    assert.doesNotMatch(part, /automati|généré|\bIA\b|intelligence artificielle/i);
  }
  assert.equal(o.body.cardUrl, null, 'no image until the browser draws one');
  assert.ok(o.body.sms.body.length < 320, `sms length ${o.body.sms.body.length}`);

  // Public page: no password needed, preview does not count as a view.
  const sharePath = new URL(o.body.shareUrl).pathname;
  // Audit card image: stored from the browser, served publicly, embedded in the HTML email.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  assert.equal((await j(`/api/leads/${id}/card`, { method: 'POST', body: JSON.stringify({ png: 'data:text/html;base64,AAAA' }) })).status, 400);
  const carded = await j(`/api/leads/${id}/card`, { method: 'POST', body: JSON.stringify({ png: 'data:image/png;base64,' + png, cardFor: 'k1' }) });
  assert.equal(carded.status, 200);
  const o3 = await j(`/api/leads/${id}/outreach`, { method: 'POST', body: '{}' });
  assert.equal(o3.body.cardFor, 'k1');
  assert.ok(o3.body.cardUrl.includes(`${sharePath}/card.png`));
  assert.ok(o3.body.email.html.includes(`<img src="${o3.body.cardUrl}"`));
  const img = await fetch(`${base}${sharePath}/card.png`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await img.arrayBuffer()).toString('base64'), png);
  const prev = await fetch(`${base}${sharePath}?preview`);
  assert.equal(prev.status, 200);
  const html = await prev.text();
  assert.match(html, /Boulangerie Martin/);
  assert.match(html, /adapté au mobile/);
  assert.match(html, /noindex/);
  assert.match(html, /SIRET 123 456 789 00012/);
  assert.match(html, /Voir mes réalisations/);
  assert.doesNotMatch(html, /automati/i);
  assert.ok(!html.includes('04 50 00 00 01'), "the prospect's own phone is not shown");
  assert.equal((await j(`/api/leads/${id}`)).body.shareViews, undefined);
  assert.equal((await fetch(`${base}${sharePath}`)).status, 200);
  const viewed = (await j(`/api/leads/${id}`)).body;
  assert.equal(viewed.shareViews, 1);
  assert.equal(viewed.activity[0].type, 'viewed');
  assert.equal((await fetch(`${base}/r/doesnotexist123`)).status, 404);
  assert.equal((await fetch(`${base}/api/pipeline`)).status, 401, 'API still needs the password');

  // Logging an email moves the lead to contacted with a follow-up in 3 days.
  const act = await j(`/api/leads/${id}/activity`, { method: 'POST', body: JSON.stringify({ type: 'email' }) });
  assert.equal(act.body.status, 'contacted');
  assert.equal(act.body.followUpAt, new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10));
  assert.equal((await j('/api/followups')).body.length, 0);
  const todayStr = new Date().toISOString().slice(0, 10);
  await j(`/api/leads/${id}`, { method: 'PATCH', body: JSON.stringify({ followUpAt: todayStr }) });
  assert.equal((await j('/api/followups')).body[0].name, 'Boulangerie Martin');
  assert.equal((await j(`/api/leads/${id}`, { method: 'PATCH', body: JSON.stringify({ followUpAt: 'tomorrow' }) })).status, 400);
  const won = await j(`/api/leads/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'won' }) });
  assert.equal(won.body.followUpAt, null);
  assert.equal(won.body.activity[0].text, 'Status: won');
  assert.ok((await j('/api/pipeline')).body.some((l) => l.status === 'won'));

  // No website, no email: still get messages; do-not-contact blocks outreach and hides the page.
  const id2 = encodeURIComponent('osm:node/2');
  const o2 = await j(`/api/leads/${id2}/outreach`, { method: 'POST', body: '{}' });
  assert.equal(o2.body.email.to, '');
  assert.match(o2.body.sms.body, /pas de site/);
  await j(`/api/leads/${id2}`, { method: 'PATCH', body: JSON.stringify({ status: 'do-not-contact' }) });
  assert.equal((await j(`/api/leads/${id2}/outreach`, { method: 'POST', body: '{}' })).status, 409);
  assert.equal((await fetch(base + new URL(o2.body.shareUrl).pathname)).status, 404);
});

test('send email from the app: needs confirm, sends via SMTP transport, logs it', async () => {
  const { setTransportForTests } = await import('../lib/mailer.js');
  const store = await import('../lib/store.js');
  await store.upsertLeads([{ id: 'osm:node/3', source: 'osm', name: 'Garage Petit', category: 'car_repair', lat: 45.9, lon: 6.1 }]);
  const sent = [];
  setTransportForTests({ sendMail: async (m) => { sent.push(m); return { messageId: '<x@test>' }; } });
  const url = '/api/leads/' + encodeURIComponent('osm:node/3') + '/send-email';
  const msg = { to: 'durand@example.org', subject: 'Votre site', body: 'Bonjour' };
  let r = await fetch(base + url, { method: 'POST', headers: auth, body: JSON.stringify(msg) });
  assert.equal(r.status, 400); // no confirm
  r = await fetch(base + url, { method: 'POST', headers: auth, body: JSON.stringify({ ...msg, to: 'not-an-email', confirm: true }) });
  assert.equal(r.status, 400);
  assert.equal(sent.length, 0);
  r = await fetch(base + url, { method: 'POST', headers: auth, body: JSON.stringify({ ...msg, confirm: true }) });
  assert.equal(r.status, 200);
  const lead = await r.json();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'durand@example.org');
  assert.equal(sent[0].subject, 'Votre site');
  assert.equal(lead.email, 'durand@example.org');
  assert.equal(lead.status, 'contacted');
  assert.ok(lead.followUpAt);
  assert.match(lead.activity[0].text, /Email sent to durand@example.org/);
  setTransportForTests(null);
});
