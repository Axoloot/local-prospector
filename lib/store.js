import fs from 'node:fs';
import path from 'node:path';

// Storage with two backends:
// - Redis over HTTP (Upstash, e.g. the Vercel Marketplace integration) when its env vars are set,
// - otherwise a local JSON file (data/leads.json), good for running on your own computer.
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PREFIX = process.env.STORE_PREFIX || 'lp:';
const KEEP = ['status', 'notes', 'audit', 'pitch', 'createdAt', 'contactedAt', 'websiteGuessed'];

export const backend = REDIS_URL && REDIS_TOKEN ? 'redis' : 'file';

// ---------- merge rules shared by both backends ----------
function mergeLead(prev, b) {
  if (!prev) return { ...b, status: 'new', notes: '', audit: null, createdAt: new Date().toISOString() };
  const merged = { ...prev, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v != null && v !== '')) };
  for (const k of KEEP) merged[k] = prev[k];
  if (b.website && b.website !== prev.website) { merged.audit = null; merged.websiteGuessed = false; }
  return merged;
}

// ---------- file backend ----------
// On Vercel the app folder is read-only: fall back to /tmp (lost between cold starts; add Redis).
const FILE = process.env.DATA_FILE || (process.env.VERCEL ? '/tmp/leads.json' : path.resolve('data/leads.json'));
let db = null;
let timer = null;

function fileDb() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  db.leads ||= {};
  db.searches ||= [];
  return db;
}

export function flush() {
  if (backend !== 'file' || !db) return;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}

function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 300);
}

// ---------- redis backend (Upstash REST API) ----------
async function redis(commands) {
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${REDIS_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Redis error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const out = await res.json();
  const err = out.find((r) => r.error);
  if (err) throw new Error(`Redis error: ${err.error}`);
  return out.map((r) => r.result);
}

const parse = (v) => (v == null ? null : JSON.parse(v));

// ---------- public API (async for both backends) ----------
export async function getLeads(ids) {
  if (!ids.length) return [];
  if (backend === 'file') return ids.map((id) => fileDb().leads[id]).filter(Boolean);
  const out = [];
  for (let i = 0; i < ids.length; i += 500) {
    const [vals] = await redis([['HMGET', PREFIX + 'leads', ...ids.slice(i, i + 500)]]);
    out.push(...vals.map(parse).filter(Boolean));
  }
  return out;
}

export async function getLead(id) {
  return (await getLeads([id]))[0] || null;
}

async function putLeads(leads) {
  if (!leads.length) return;
  if (backend === 'file') {
    for (const l of leads) fileDb().leads[l.id] = l;
    return save();
  }
  for (let i = 0; i < leads.length; i += 200) {
    await redis([['HSET', PREFIX + 'leads', ...leads.slice(i, i + 200).flatMap((l) => [l.id, JSON.stringify(l)])]]);
  }
}

export async function upsertLeads(list) {
  const prev = await getLeads(list.map((b) => b.id));
  const byId = new Map(prev.map((l) => [l.id, l]));
  const merged = list.map((b) => mergeLead(byId.get(b.id), b));
  await putLeads(merged);
  return merged;
}

export async function updateLead(id, patch) {
  const l = await getLead(id);
  if (!l) return null;
  Object.assign(l, patch);
  await putLeads([l]);
  return l;
}

export async function listAllLeads() {
  if (backend === 'file') return Object.values(fileDb().leads);
  const [vals] = await redis([['HVALS', PREFIX + 'leads']]);
  return vals.map(parse);
}

export async function addSearch(s) {
  if (backend === 'file') {
    const d = fileDb();
    d.searches.unshift(s);
    d.searches = d.searches.slice(0, 50);
    return save();
  }
  await redis([['LPUSH', PREFIX + 'searches', JSON.stringify(s)], ['LTRIM', PREFIX + 'searches', '0', '49']]);
}

export async function listSearches() {
  if (backend === 'file') return fileDb().searches;
  const [vals] = await redis([['LRANGE', PREFIX + 'searches', '0', '49']]);
  return vals.map(parse);
}

export async function getSearch(id) {
  return (await listSearches()).find((s) => s.id === id) || null;
}

// ---------- share links (public audit pages) ----------
export async function setShare(token, id) {
  if (backend === 'file') {
    (fileDb().shares ||= {})[token] = id;
    return save();
  }
  await redis([['HSET', PREFIX + 'shares', token, id]]);
}

export async function leadIdForShare(token) {
  if (backend === 'file') return fileDb().shares?.[token] || null;
  const [id] = await redis([['HGET', PREFIX + 'shares', token]]);
  return id;
}

// ---------- audit card images (PNG shown in emails) ----------
export async function setCard(token, base64) {
  if (backend === 'file') {
    (fileDb().cards ||= {})[token] = base64;
    return save();
  }
  await redis([['HSET', PREFIX + 'cards', token, base64]]);
}

export async function getCard(token) {
  if (backend === 'file') return fileDb().cards?.[token] || null;
  const [b] = await redis([['HGET', PREFIX + 'cards', token]]);
  return b;
}
