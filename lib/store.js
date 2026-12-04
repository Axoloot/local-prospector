import fs from 'node:fs';
import path from 'node:path';

// Tiny JSON-file store: good for a few thousand leads, no database to install.
const FILE = process.env.DATA_FILE || path.resolve('data/leads.json');
let db = { leads: {}, searches: [] };
let timer = null;

export function load() {
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* first run */ }
  db.leads ||= {};
  db.searches ||= [];
  // Audits interrupted by a restart go back to the queue state the UI understands.
  for (const l of Object.values(db.leads)) {
    if (l.audit && ['queued', 'running'].includes(l.audit.status)) l.audit = { status: 'error', error: 'Interrupted, run again' };
  }
}

export function flush() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}

export function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 500);
}

const KEEP = ['status', 'notes', 'audit', 'pitch', 'createdAt', 'contactedAt'];

export function upsertLead(b) {
  const prev = db.leads[b.id];
  if (prev) {
    const merged = { ...prev, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v != null && v !== '')) };
    for (const k of KEEP) merged[k] = prev[k];
    // A new website value invalidates the old audit.
    if (b.website && b.website !== prev.website) merged.audit = null;
    db.leads[b.id] = merged;
  } else {
    db.leads[b.id] = { ...b, status: 'new', notes: '', audit: null, createdAt: new Date().toISOString() };
  }
  save();
  return db.leads[b.id];
}

export const getLead = (id) => db.leads[id];

export function updateLead(id, patch) {
  const l = db.leads[id];
  if (!l) return null;
  Object.assign(l, patch);
  save();
  return l;
}

export function listLeads(ids) {
  if (ids) return ids.map((id) => db.leads[id]).filter(Boolean);
  return Object.values(db.leads);
}

export function addSearch(s) {
  db.searches.unshift(s);
  db.searches = db.searches.slice(0, 50);
  save();
}

export const listSearches = () => db.searches;
export const getSearch = (id) => db.searches.find((s) => s.id === id);
