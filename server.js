import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as store from './lib/store.js';
import { geocode } from './lib/geocode.js';
import { searchOSM, CATEGORIES } from './lib/sources/osm.js';
import { searchGoogle, googleEnabled } from './lib/sources/google.js';
import { searchSirene } from './lib/sources/sirene.js';
import { mergeBusinesses } from './lib/merge.js';
import { auditBusiness } from './lib/grader/index.js';
import { buildPitch, me } from './lib/pitch.js';
import { llmEnabled } from './lib/llm.js';
import { createQueue } from './lib/queue.js';
import { toCSV } from './lib/csv.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);

// One query per category when Google Places is enabled (each page of 20 results is billed).
const GOOGLE_QUERIES = {
  food: 'restaurant', shops: 'commerce', beauty: 'coiffeur institut de beauté', craft: 'artisan',
  health: 'cabinet médical kiné', services: 'cabinet agence', tourism: 'hôtel chambre d\'hôtes', auto: 'garage automobile',
};

store.load();

const auditQueue = createQueue(async (id) => {
  const lead = store.getLead(id);
  if (!lead) return;
  store.updateLead(id, { audit: { status: 'running' } });
  try {
    const audit = await auditBusiness(lead);
    const patch = { audit };
    if (audit.guessedWebsite) Object.assign(patch, { website: audit.guessedWebsite, websiteGuessed: true });
    store.updateLead(id, patch);
  } catch (e) {
    store.updateLead(id, { audit: { status: 'error', error: e.message } });
  }
}, Number(process.env.AUDIT_CONCURRENCY || 3));

function queueAudit(ids, force = false) {
  let n = 0;
  for (const id of ids) {
    const l = store.getLead(id);
    if (!l) continue;
    if (!force && l.audit && ['done', 'queued', 'running'].includes(l.audit.status)) continue;
    store.updateLead(id, { audit: { status: 'queued' } });
    if (auditQueue.push(id)) n++;
  }
  return n;
}

// ---------- HTTP helpers ----------
function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e6) throw new Error('Body too large');
  }
  return raw ? JSON.parse(raw) : {};
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function serveStatic(req, res, pathname) {
  const file = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'Forbidden' });
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, { error: 'Not found' });
    send(res, 200, data, MIME[path.extname(file)] || 'application/octet-stream');
  });
}

// ---------- API ----------
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler });

route('GET', '/api/config', () => ({
  sirene: (process.env.COUNTRY_CODES ?? 'fr') === 'fr',
  categories: Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, v.label])),
  google: googleEnabled(),
  pagespeedKey: !!process.env.PAGESPEED_API_KEY,
  pagespeedDisabled: !!process.env.PAGESPEED_DISABLED,
  llm: llmEnabled(),
  me: me(),
}));

route('GET', '/api/geocode', async ({ url }) => {
  const q = url.searchParams.get('q');
  if (!q) throw Object.assign(new Error('Missing q'), { status: 400 });
  return geocode(q);
});

route('POST', '/api/search', async ({ body }) => {
  let { q, lat, lon, label, radius = 1500, categories = [], useGoogle = false, useSirene = false, autoAudit = true } = body;
  radius = Math.max(200, Math.min(Number(radius) || 1500, 15000));
  if ((lat == null || lon == null) && q) {
    const [hit] = await geocode(q);
    if (!hit) throw Object.assign(new Error(`Location not found: ${q}`), { status: 404 });
    ({ lat, lon } = hit);
    label = label || hit.label;
  }
  if (lat == null || lon == null) throw Object.assign(new Error('Give a place name or coordinates'), { status: 400 });
  const lists = [await searchOSM({ lat, lon, radius, categories })];
  const warnings = [];
  if (useGoogle && googleEnabled()) {
    try {
      const queries = (categories.length ? categories : Object.keys(GOOGLE_QUERIES)).map((c) => GOOGLE_QUERIES[c]).filter(Boolean);
      lists.push(await searchGoogle({ lat, lon, radius, queries }));
    } catch (e) {
      warnings.push(`Google Places failed: ${e.message}`);
    }
  }
  if (useSirene) {
    try {
      lists.push(await searchSirene({ lat, lon, radius, categories }));
    } catch (e) {
      warnings.push(`Company register search failed: ${e.message}`);
    }
  }
  const merged = mergeBusinesses(lists);
  const leads = merged.map((b) => store.upsertLead(b));
  const search = {
    id: crypto.randomUUID().slice(0, 8), label: label || q || `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
    lat, lon, radius, categories, at: new Date().toISOString(), ids: leads.map((l) => l.id),
  };
  store.addSearch(search);
  if (autoAudit) queueAudit(search.ids);
  return { search, leads: store.listLeads(search.ids), warnings };
});

route('GET', '/api/searches', () => store.listSearches().map(({ ids, ...s }) => ({ ...s, count: ids.length })));

route('GET', '/api/leads', ({ url }) => {
  const sid = url.searchParams.get('search');
  if (sid) {
    const s = store.getSearch(sid);
    if (!s) throw Object.assign(new Error('Search not found'), { status: 404 });
    return { search: s, leads: store.listLeads(s.ids), queue: auditQueue.size() };
  }
  return { leads: store.listLeads(), queue: auditQueue.size() };
});

route('GET', '/api/leads/:id', ({ params }) => {
  const l = store.getLead(decodeURIComponent(params.id));
  if (!l) throw Object.assign(new Error('Lead not found'), { status: 404 });
  return l;
});

const STATUSES = ['new', 'to-call', 'contacted', 'interested', 'meeting', 'won', 'not-interested', 'do-not-contact'];
route('PATCH', '/api/leads/:id', ({ params, body }) => {
  const id = decodeURIComponent(params.id);
  const l = store.getLead(id);
  if (!l) throw Object.assign(new Error('Lead not found'), { status: 404 });
  const patch = {};
  if (body.status != null) {
    if (!STATUSES.includes(body.status)) throw Object.assign(new Error('Bad status'), { status: 400 });
    patch.status = body.status;
    if (body.status === 'contacted' && !l.contactedAt) patch.contactedAt = new Date().toISOString();
  }
  if (body.notes != null) patch.notes = String(body.notes).slice(0, 5000);
  for (const k of ['website', 'email', 'phone']) {
    if (body[k] !== undefined) patch[k] = body[k] ? String(body[k]).trim() : null;
  }
  if ('website' in patch && patch.website !== l.website) patch.audit = null;
  // "Do not contact": wipe personal contact details we no longer need (RGPD objection).
  if (patch.status === 'do-not-contact') Object.assign(patch, { email: null, phone: null, notes: 'Asked not to be contacted', pitch: null });
  const updated = store.updateLead(id, patch);
  if ('website' in patch) queueAudit([id], true);
  return updated;
});

route('POST', '/api/audit', ({ body }) => ({ queued: queueAudit(body.ids || [], !!body.force) }));

route('POST', '/api/leads/:id/pitch', async ({ params }) => {
  const id = decodeURIComponent(params.id);
  const lead = store.getLead(id);
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  const pitch = await buildPitch({ lead, audit: lead.audit?.status === 'done' ? lead.audit : null });
  pitch.createdAt = new Date().toISOString();
  store.updateLead(id, { pitch });
  return pitch;
});

route('GET', '/api/export.csv', ({ url }) => {
  const sid = url.searchParams.get('search');
  const s = sid && store.getSearch(sid);
  const leads = s ? store.listLeads(s.ids) : store.listLeads();
  return { __csv: toCSV(leads.filter((l) => l.status !== 'do-not-contact')) };
});

// ---------- server ----------
export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
  const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
  if (!r) return send(res, 404, { error: 'Not found' });
  try {
    const params = url.pathname.match(r.re).groups || {};
    const body = ['POST', 'PATCH'].includes(req.method) ? await readBody(req) : {};
    const out = await r.handler({ req, url, params, body });
    if (out?.__csv != null) {
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="leads.csv"' });
      return res.end('﻿' + out.__csv);
    }
    send(res, 200, out);
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, { error: e.message });
  }
});

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  server.listen(PORT, () => {
    console.log(`Local Prospector running on http://localhost:${PORT}`);
    console.log(`  Google Places: ${googleEnabled() ? 'on' : 'off (OpenStreetMap only)'} · PageSpeed key: ${process.env.PAGESPEED_API_KEY ? 'yes' : 'no (rate-limited)'} · Claude: ${llmEnabled() ? 'on' : 'off (template pitches)'}`);
  });
  const stop = () => { store.flush(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
