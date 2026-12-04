import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SITES } from './fixtures/sites.js';

// End-to-end: fake Overpass + fake websites -> search -> audits -> pitch -> CSV.
let site, overpass, app, base, lastQuery;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-'));

before(async () => {
  site = http.createServer((req, res) => {
    const html = SITES[req.url];
    res.writeHead(html ? 200 : 404, { 'content-type': 'text/html' });
    res.end(html || '');
  });
  await new Promise((r) => site.listen(0, r));
  const s = `http://127.0.0.1:${site.address().port}`;
  overpass = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    lastQuery = decodeURIComponent(body.replace(/^data=/, '').replace(/\+/g, ' '));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ elements: [
      { type: 'node', id: 1, lat: 45.9, lon: 6.12, tags: { name: 'Boulangerie Martin', shop: 'bakery', website: `${s}/old`, phone: '04 50 00 00 01' } },
      { type: 'node', id: 2, lat: 45.901, lon: 6.121, tags: { name: 'Glow Studio', shop: 'beauty', website: `${s}/vibe` } },
      { type: 'way', id: 3, center: { lat: 45.902, lon: 6.122 }, tags: { name: 'Chez Paulette', amenity: 'restaurant', 'contact:facebook': 'chezpaulette' } },
      { type: 'node', id: 4, lat: 45.903, lon: 6.123, tags: { name: 'Plomberie Durand', craft: 'plumber', email: 'durand@example.fr' } },
      { type: 'node', id: 5, lat: 45.904, lon: 6.124, tags: { name: 'Atelier Vélo', shop: 'bicycle', website: `${s}/modern` } },
      { type: 'node', id: 6, lat: 45.905, lon: 6.125, tags: { amenity: 'restaurant' } },
    ] }));
  });
  await new Promise((r) => overpass.listen(0, r));
  Object.assign(process.env, {
    OVERPASS_URL: `http://127.0.0.1:${overpass.address().port}/api/interpreter`,
    DATA_FILE: path.join(tmp, 'leads.json'), PAGESPEED_DISABLED: '1', WAYBACK_DISABLED: '1', GUESS_WEBSITES: '0', MY_NAME: 'Camille',
  });
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GOOGLE_PLACES_API_KEY;
  ({ server: app } = await import('../server.js'));
  await new Promise((r) => app.listen(0, r));
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => { app.close(); site.close(); overpass.close(); });

const j = async (p, opts) => {
  const r = await fetch(base + p, { headers: { 'content-type': 'application/json' }, ...opts });
  return { status: r.status, body: r.headers.get('content-type').includes('json') ? await r.json() : await r.text() };
};

test('search, grade, pitch and export', async () => {
  const { status, body } = await j('/api/search', { method: 'POST', body: JSON.stringify({ lat: 45.9, lon: 6.12, radius: 1000, categories: ['shops', 'food'], label: 'Annecy' }) });
  assert.equal(status, 200);
  assert.equal(body.leads.length, 5, 'unnamed businesses are skipped');
  assert.match(lastQuery, /around:1000,45.9,6.12/);
  assert.match(lastQuery, /"amenity"~/);

  const leads = [];
  for (const l of body.leads) {
    const r = await j(`/api/leads/${encodeURIComponent(l.id)}/audit`, { method: 'POST', body: '{}' });
    assert.equal(r.status, 200);
    leads.push(r.body);
  }
  const reloaded = await j(`/api/leads?search=${body.search.id}`);
  assert.ok(reloaded.body.leads.every((l) => l.audit?.status === 'done'), 'audits are saved');
  const by = Object.fromEntries(leads.map((l) => [l.name, l.audit]));
  assert.equal(by['Boulangerie Martin'].leadType, 'outdated');
  assert.equal(by['Glow Studio'].leadType, 'vibe-coded');
  assert.equal(by['Chez Paulette'].leadType, 'social-only');
  assert.equal(by['Plomberie Durand'].leadType, 'no-website');
  assert.equal(by['Atelier Vélo'].leadType, 'good');

  const id = leads.find((l) => l.name === 'Boulangerie Martin').id;
  const pitch = await j(`/api/leads/${encodeURIComponent(id)}/pitch`, { method: 'POST', body: '{}' });
  assert.equal(pitch.body.source, 'template');
  assert.match(pitch.body.opener, /Camille/);
  assert.match(pitch.body.email.body, /STOP/);

  const upd = await j(`/api/leads/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'contacted', notes: 'Rappeler mardi' }) });
  assert.equal(upd.body.status, 'contacted');
  assert.ok(upd.body.contactedAt);

  const dnc = leads.find((l) => l.name === 'Plomberie Durand').id;
  const d = await j(`/api/leads/${encodeURIComponent(dnc)}`, { method: 'PATCH', body: JSON.stringify({ status: 'do-not-contact' }) });
  assert.equal(d.body.email, null, 'contact details wiped on objection');

  const csv = await j(`/api/export.csv?search=${body.search.id}`);
  const lines = csv.body.trim().split('\n');
  assert.equal(lines.length, 5, 'header + 4 leads (do-not-contact excluded)');
  assert.match(lines[0], /^﻿?name,category,lead_type/);

  const bad = await j('/api/leads/nope', { method: 'PATCH', body: JSON.stringify({ status: 'x' }) });
  assert.equal(bad.status, 404);
});
