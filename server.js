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
import { toCSV } from './lib/csv.js';
import { buildOutreach } from './lib/outreach.js';
import { renderReport } from './lib/report.js';
import { chainOf } from './lib/chains.js';
import { sendEmail, smtpConfig } from './lib/mailer.js';

// Flag chains on read too, so leads saved before chain detection existed are flagged.
const annotate = (l) => { const chain = chainOf(l); return chain ? { ...l, chain } : l; };

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'web');
const PORT = Number(process.env.PORT || 3000);

// One query per category when Google Places is enabled (each page of 20 results is billed).
const GOOGLE_QUERIES = {
  food: 'restaurant', shops: 'commerce', beauty: 'coiffeur institut de beauté', craft: 'artisan',
  health: 'cabinet médical kiné', services: 'cabinet agence', tourism: 'hôtel chambre d\'hôtes', auto: 'garage automobile',
};

// Audits run one per request (the browser runs ~3 at a time). This works the same on a
// laptop and on serverless hosts like Vercel, where nothing may keep running after a response.
async function runAudit(id) {
  const lead = await store.getLead(id);
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  let audit;
  try {
    audit = await auditBusiness(lead);
  } catch (e) {
    audit = { status: 'error', error: e.message };
  }
  const patch = { audit };
  if (audit.guessedWebsite) Object.assign(patch, { website: audit.guessedWebsite, websiteGuessed: true });
  // Fill missing contact details from what the site shows.
  const c = audit.contacts;
  if (c && lead.status !== 'do-not-contact') {
    if (!lead.email && c.emails?.[0]) patch.email = c.emails[0];
    if (!lead.phone && c.phones?.[0]) patch.phone = c.phones[0];
    if (!lead.social && c.socials?.[0]) patch.social = c.socials[0];
  }
  return store.updateLead(id, patch);
}

// ---------- pipeline helpers ----------
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

function withActivity(lead, type, text) {
  const activity = [{ at: new Date().toISOString(), type, text }, ...(lead.activity || [])].slice(0, 100);
  return { activity };
}

function origin(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}

async function ensureShare(lead) {
  if (lead.shareToken) return lead.shareToken;
  const token = crypto.randomBytes(12).toString('base64url');
  await store.setShare(token, lead.id);
  await store.updateLead(lead.id, { shareToken: token });
  return token;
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
    if (raw.length > 3e6) throw new Error('Body too large');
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
  storage: store.backend,
  sendFrom: smtpConfig()?.from || null,
  serverless: !!process.env.VERCEL,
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
  let { q, lat, lon, label, radius = 1500, categories = [], useGoogle = false, useSirene = false } = body;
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
  const merged = mergeBusinesses(lists).map((b) => ({ ...b, chain: chainOf({ ...b, chain: null }) }));
  const leads = await store.upsertLeads(merged);
  const search = {
    id: crypto.randomUUID().slice(0, 8), label: label || q || `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
    lat, lon, radius, categories, at: new Date().toISOString(), ids: leads.map((l) => l.id),
  };
  await store.addSearch(search);
  return { search, leads: leads.map(annotate), warnings };
});

route('GET', '/api/searches', async () => (await store.listSearches()).map(({ ids, ...s }) => ({ ...s, count: ids.length })));

route('GET', '/api/leads', async ({ url }) => {
  const sid = url.searchParams.get('search');
  if (sid) {
    const s = await store.getSearch(sid);
    if (!s) throw Object.assign(new Error('Search not found'), { status: 404 });
    return { search: s, leads: (await store.getLeads(s.ids)).map(annotate) };
  }
  return { leads: (await store.listAllLeads()).map(annotate) };
});

route('GET', '/api/leads/:id', async ({ params }) => {
  const l = await store.getLead(decodeURIComponent(params.id));
  if (!l) throw Object.assign(new Error('Lead not found'), { status: 404 });
  return annotate(l);
});

const STATUSES = ['new', 'to-call', 'contacted', 'interested', 'meeting', 'won', 'not-interested', 'do-not-contact'];
route('PATCH', '/api/leads/:id', async ({ params, body }) => {
  const id = decodeURIComponent(params.id);
  const l = await store.getLead(id);
  if (!l) throw Object.assign(new Error('Lead not found'), { status: 404 });
  const patch = {};
  if (body.status != null) {
    if (!STATUSES.includes(body.status)) throw Object.assign(new Error('Bad status'), { status: 400 });
    patch.status = body.status;
    if (body.status === 'contacted' && !l.contactedAt) patch.contactedAt = new Date().toISOString();
  }
  if (body.notes != null) patch.notes = String(body.notes).slice(0, 5000);
  if (body.followUpAt !== undefined) {
    if (body.followUpAt && !/^\d{4}-\d{2}-\d{2}$/.test(body.followUpAt)) throw Object.assign(new Error('Bad date'), { status: 400 });
    patch.followUpAt = body.followUpAt || null;
  }
  if (patch.status && patch.status !== l.status) {
    Object.assign(patch, withActivity(l, 'status', `Status: ${patch.status}`));
    if (['won', 'not-interested', 'do-not-contact'].includes(patch.status)) patch.followUpAt = null;
  }
  for (const k of ['website', 'email', 'phone']) {
    if (body[k] !== undefined) patch[k] = body[k] ? String(body[k]).trim() : null;
  }
  if ('website' in patch && patch.website !== l.website) Object.assign(patch, { audit: null, websiteGuessed: false });
  // "Do not contact": wipe personal contact details we no longer need (RGPD objection).
  if (patch.status === 'do-not-contact') Object.assign(patch, { email: null, phone: null, notes: 'Asked not to be contacted', pitch: null, activity: [] });
  return store.updateLead(id, patch);
});

route('POST', '/api/leads/:id/audit', async ({ params }) => annotate(await runAudit(decodeURIComponent(params.id))));

route('POST', '/api/leads/:id/pitch', async ({ params }) => {
  const id = decodeURIComponent(params.id);
  const lead = await store.getLead(id);
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  const pitch = await buildPitch({ lead, audit: lead.audit?.status === 'done' ? lead.audit : null });
  pitch.createdAt = new Date().toISOString();
  await store.updateLead(id, { pitch });
  return pitch;
});

// Messages for the user to send themselves, with a link to the prospect's audit page.
route('POST', '/api/leads/:id/outreach', async ({ params, req }) => {
  const lead = await store.getLead(decodeURIComponent(params.id));
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  if (lead.status === 'do-not-contact') throw Object.assign(new Error('This business asked not to be contacted'), { status: 409 });
  const token = await ensureShare(lead);
  const shareUrl = `${origin(req)}/r/${token}`;
  const cardUrl = lead.cardAt ? `${shareUrl}/card.png?v=${Date.parse(lead.cardAt) || 0}` : null;
  return { shareUrl, cardUrl, cardFor: lead.cardFor || null, ...buildOutreach({ lead, shareUrl, cardUrl }) };
});

// The browser draws the audit card (PNG) and stores it here, so emails can show it as an image.
route('POST', '/api/leads/:id/card', async ({ params, body }) => {
  const id = decodeURIComponent(params.id);
  const lead = await store.getLead(id);
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.png || ''));
  if (!m || m[1].length > 900_000) throw Object.assign(new Error('Expected a PNG under 650 KB'), { status: 400 });
  const token = await ensureShare(lead);
  await store.setCard(token, m[1]);
  return annotate(await store.updateLead(id, { cardAt: new Date().toISOString(), cardFor: String(body.cardFor || '').slice(0, 100) }));
});

// Log a contact attempt (email or SMS opened, call made). Moves the lead to "contacted" and sets a follow-up.
const ACTIVITY_TEXT = { email: 'Email prepared', sms: 'SMS prepared', call: 'Called', note: 'Note' };
route('POST', '/api/leads/:id/activity', async ({ params, body }) => {
  const id = decodeURIComponent(params.id);
  const lead = await store.getLead(id);
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  const type = ACTIVITY_TEXT[body.type] ? body.type : 'note';
  const patch = withActivity(lead, type, String(body.text || ACTIVITY_TEXT[type]).slice(0, 500));
  if (type !== 'note' && ['new', 'to-call'].includes(lead.status)) {
    Object.assign(patch, { status: 'contacted', contactedAt: lead.contactedAt || new Date().toISOString() });
  }
  if (type !== 'note' && !lead.followUpAt) patch.followUpAt = inDays(Number(process.env.FOLLOW_UP_DAYS || 3));
  return store.updateLead(id, patch);
});

// Send one reviewed email from the user's own mailbox (OVH SMTP). Only on an explicit click.
route('POST', '/api/leads/:id/send-email', async ({ params, body }) => {
  const id = decodeURIComponent(params.id);
  const lead = await store.getLead(id);
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  if (lead.status === 'do-not-contact') throw Object.assign(new Error('This business asked not to be contacted'), { status: 409 });
  if (body.confirm !== true) throw Object.assign(new Error('Confirmation required'), { status: 400 });
  const to = String(body.to || '').trim();
  const sent = await sendEmail({ to, subject: String(body.subject || ''), body: String(body.body || ''), html: typeof body.html === 'string' ? body.html.slice(0, 50000) : undefined });
  const patch = withActivity(lead, 'email', `Email sent to ${to} from ${sent.from}: ${String(body.subject).slice(0, 80)}`);
  if (!lead.email) patch.email = to;
  if (['new', 'to-call'].includes(lead.status)) Object.assign(patch, { status: 'contacted', contactedAt: lead.contactedAt || new Date().toISOString() });
  if (!lead.followUpAt) patch.followUpAt = inDays(Number(process.env.FOLLOW_UP_DAYS || 3));
  return annotate(await store.updateLead(id, patch));
});

route('GET', '/api/followups', async () => {
  const closed = ['won', 'not-interested', 'do-not-contact'];
  const leads = (await store.listAllLeads()).filter((l) => l.followUpAt && l.followUpAt <= today() && !closed.includes(l.status));
  return leads.sort((a, b) => a.followUpAt.localeCompare(b.followUpAt));
});

route('GET', '/api/pipeline', async () => (await store.listAllLeads()).filter((l) => l.status !== 'new' || l.shareViews));

route('GET', '/api/export.csv', async ({ url }) => {
  const sid = url.searchParams.get('search');
  const s = sid && await store.getSearch(sid);
  const leads = s ? await store.getLeads(s.ids) : await store.listAllLeads();
  return { __csv: toCSV(leads.filter((l) => l.status !== 'do-not-contact')) };
});

// ---------- login ----------
// Set APP_PASSWORD to protect the whole app. Required in production, so a public deployment can't be
// used by strangers to burn your API quotas or read your leads. You sign in once on /login and stay
// signed in for 30 days (signed, HttpOnly cookie). Changing APP_PASSWORD signs out every device.
const APP_USER = process.env.APP_USER || 'admin';
const APP_PASSWORD = process.env.APP_PASSWORD || '';
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30);
const COOKIE = 'lp_session';
const sessionKey = () => crypto.createHash('sha256').update(`lp-session:${process.env.SESSION_SECRET || ''}:${APP_PASSWORD}`).digest();
const sign = (v) => crypto.createHmac('sha256', sessionKey()).update(v).digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function newSession() {
  const v = `${Date.now() + SESSION_DAYS * 864e5}.${crypto.randomBytes(9).toString('base64url')}`;
  return `${v}.${sign(v)}`;
}

function validSession(token) {
  const m = /^(\d+)\.([\w-]+)\.([\w-]+)$/.exec(token || '');
  return !!m && Number(m[1]) > Date.now() && same(m[3], sign(`${m[1]}.${m[2]}`));
}

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => {
    const i = c.indexOf('=');
    return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))];
  }));
}

export function authorized(req) {
  if (!APP_PASSWORD) return true;
  if (validSession(cookies(req)[COOKIE])) return true;
  // Scripts can still use HTTP Basic auth (user APP_USER, default "admin").
  const [scheme, value] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Basic' || !value) return false;
  return same(Buffer.from(value, 'base64').toString(), `${APP_USER}:${APP_PASSWORD}`);
}

// Slow down password guessing: 8 failed attempts per IP per 15 minutes.
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const a = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60e3);
  attempts.set(ip, a);
  return a.length >= 8;
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
}

function cookieHeader(req, value, maxAge) {
  const secure = (req.headers['x-forwarded-proto'] || '').startsWith('https') || process.env.VERCEL ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function readForm(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 1e4) throw new Error('Body too large'); }
  if ((req.headers['content-type'] || '').includes('application/json')) return JSON.parse(raw || '{}');
  return Object.fromEntries(new URLSearchParams(raw));
}

function loginPage(error = '') {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Sign in · Local Prospector</title>
<style>
:root{--bg:#f4f5f7;--card:#fff;--text:#1d2329;--muted:#67717c;--line:#dfe3e8;--accent:#2457d6;--err:#c92a2a}
@media (prefers-color-scheme:dark){:root{--bg:#0f1216;--card:#181d23;--text:#e6e9ed;--muted:#9aa4ae;--line:#2b323a;--accent:#6b93ff;--err:#ff8787}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
form{width:100%;max-width:360px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px;box-shadow:0 10px 30px rgba(0,0,0,.06)}
.logo{width:44px;height:44px;border-radius:12px;background:var(--accent);color:#fff;display:grid;place-items:center;font-weight:800;font-size:20px;margin-bottom:14px}
h1{font-size:22px;margin:0 0 4px}p{margin:0 0 20px;color:var(--muted);font-size:14px}
label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}
.pw{position:relative}input{width:100%;font:inherit;padding:11px 44px 11px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit}
input:focus{outline:2px solid var(--accent);outline-offset:1px;border-color:transparent}
.eye{position:absolute;right:6px;top:50%;transform:translateY(-50%);border:0;background:none;color:var(--muted);cursor:pointer;padding:6px;font-size:13px}
button[type=submit]{width:100%;margin-top:16px;padding:12px;border:0;border-radius:10px;background:var(--accent);color:#fff;font:600 16px/1 inherit;cursor:pointer}
.err{color:var(--err);font-size:14px;margin:10px 0 0}
</style></head><body>
<form method="post" action="/login">
  <div class="logo">LP</div>
  <h1>Local Prospector</h1>
  <p>Sign in to see your leads.</p>
  <label for="pw">Password</label>
  <div class="pw"><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
  <button class="eye" type="button" onclick="const i=document.getElementById('pw');i.type=i.type==='password'?'text':'password';this.textContent=i.type==='password'?'Show':'Hide'">Show</button></div>
  ${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
  <button type="submit">Sign in</button>
</form></body></html>`;
}

async function handleLogin(req, res, url) {
  if (url.pathname === '/logout') {
    res.writeHead(303, { location: '/login', 'set-cookie': cookieHeader(req, '', 0) });
    return res.end();
  }
  if (req.method === 'GET') {
    if (!APP_PASSWORD || authorized(req)) { res.writeHead(303, { location: '/' }); return res.end(); }
    return send(res, 200, loginPage(), 'text/html; charset=utf-8');
  }
  const ip = clientIp(req);
  if (tooManyAttempts(ip)) return send(res, 429, loginPage('Too many attempts. Try again in 15 minutes.'), 'text/html; charset=utf-8');
  const form = await readForm(req).catch(() => ({}));
  if (!APP_PASSWORD || !same(form.password || '', APP_PASSWORD)) {
    attempts.get(ip).push(Date.now());
    await new Promise((r) => setTimeout(r, 400));
    return send(res, 401, loginPage('Wrong password.'), 'text/html; charset=utf-8');
  }
  attempts.delete(ip);
  res.writeHead(303, { location: '/', 'set-cookie': cookieHeader(req, newSession(), SESSION_DAYS * 86400), 'cache-control': 'no-store' });
  return res.end();
}

// ---------- server ----------
export async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (process.env.VERCEL && !APP_PASSWORD) {
    return send(res, 503, 'Set the APP_PASSWORD environment variable in Vercel, then redeploy. Without it, anyone could use this app.', 'text/plain; charset=utf-8');
  }
  // Public audit card image (embedded in emails): no password, unguessable link, no tracking.
  const card = url.pathname.match(/^\/r\/([\w-]{10,40})\/card\.png$/);
  if (card && req.method === 'GET') {
    try {
      const b64 = await store.getCard(card[1]);
      if (!b64) return send(res, 404, 'Image introuvable', 'text/plain; charset=utf-8');
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
      return res.end(Buffer.from(b64, 'base64'));
    } catch (e) {
      console.error(e);
      return send(res, 500, 'Erreur', 'text/plain; charset=utf-8');
    }
  }
  // Public audit pages: no password, unguessable link.
  const share = url.pathname.match(/^\/r\/([\w-]{10,40})$/);
  if (share && req.method === 'GET') {
    try {
      const id = await store.leadIdForShare(share[1]);
      const lead = id && await store.getLead(id);
      if (!lead || lead.status === 'do-not-contact') return send(res, 404, 'Page introuvable', 'text/plain; charset=utf-8');
      if (!url.searchParams.has('preview')) {
        await store.updateLead(lead.id, {
          shareViews: (lead.shareViews || 0) + 1, lastViewedAt: new Date().toISOString(),
          ...(lead.shareViews ? {} : withActivity(lead, 'viewed', 'Opened the audit page')),
        });
      }
      res.setHeader('x-robots-tag', 'noindex');
      return send(res, 200, renderReport(lead), 'text/html; charset=utf-8');
    } catch (e) {
      console.error(e);
      return send(res, 500, 'Erreur', 'text/plain; charset=utf-8');
    }
  }
  if (url.pathname === '/login' || url.pathname === '/logout') return handleLogin(req, res, url);
  if (!authorized(req)) {
    if (url.pathname.startsWith('/api/')) return send(res, 401, { error: 'Signed out', login: '/login' });
    res.writeHead(303, { location: '/login', 'cache-control': 'no-store' });
    return res.end();
  }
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
}

export const server = http.createServer(handler);

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (process.env.NODE_ENV === 'production' && !APP_PASSWORD) {
    console.error('Refusing to start: set APP_PASSWORD when NODE_ENV=production (the app would be open to anyone).');
    process.exit(1);
  }
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Local Prospector running on http://localhost:${PORT}${APP_PASSWORD ? ' (password protected)' : ''}`);
    console.log(`  Google Places: ${googleEnabled() ? 'on' : 'off (OpenStreetMap only)'} · PageSpeed key: ${process.env.PAGESPEED_API_KEY ? 'yes' : 'no (rate-limited)'} · Claude: ${llmEnabled() ? 'on' : 'off (template pitches)'}`);
  });
  const stop = () => { store.flush(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
