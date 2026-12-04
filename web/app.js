/* global L */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LEAD_TYPES = {
  'no-website': 'No website', 'social-only': 'Social only', broken: 'Broken', 'vibe-coded': 'Vibe coded',
  outdated: 'Outdated', weak: 'Weak', good: 'Good', pending: 'Not graded yet',
};
const HOT = new Set(['no-website', 'social-only', 'broken', 'vibe-coded', 'outdated']);
const STATUSES = {
  new: 'New', 'to-call': 'To call', contacted: 'Contacted', interested: 'Interested', meeting: 'Meeting booked',
  won: 'Won', 'not-interested': 'Not interested', 'do-not-contact': 'Do not contact',
};
const CRITERIA = [
  ['type', 'Type'], ['freshness', 'Last update'], ['lighthouse', 'Lighthouse'], ['modern', 'Modern'], ['vibe', 'Not vibe coded'],
];

const color = (type) => getComputedStyle(document.documentElement).getPropertyValue(`--c-${type || 'pending'}`).trim() || '#888';
const leadTypeOf = (l) => (l.audit?.status === 'done' ? l.audit.leadType : 'pending');

const state = { config: null, search: null, leads: [], selected: null, markers: new Map() };

// ---------- audit queue (runs in the browser, 3 sites at a time) ----------
const queue = { pending: [], running: 0, concurrency: 3, timer: null };

function enqueueAudits(ids, force = false) {
  for (const id of ids) {
    const l = state.leads.find((x) => x.id === id);
    if (!l || queue.pending.includes(id)) continue;
    if (!force && l.audit && ['done', 'running'].includes(l.audit.status)) continue;
    l.audit = { status: 'queued' };
    queue.pending.push(id);
  }
  pump();
  redrawSoon();
}

function pump() {
  while (queue.running < queue.concurrency && queue.pending.length) {
    const id = queue.pending.shift();
    const l = state.leads.find((x) => x.id === id);
    if (!l) continue;
    queue.running++;
    l.audit = { status: 'running' };
    api(`/api/leads/${encodeURIComponent(id)}/audit`, { method: 'POST', body: '{}' })
      .then((updated) => replaceLead(updated))
      .catch((e) => { l.audit = { status: 'error', error: e.message }; })
      .finally(() => { queue.running--; pump(); redrawSoon(); });
  }
  const left = queue.pending.length + queue.running;
  $('#queueInfo').innerHTML = left ? `<span class="spinner"></span> Grading websites… ${left} left` : '';
}

function replaceLead(updated) {
  const i = state.leads.findIndex((x) => x.id === updated.id);
  if (i >= 0) state.leads[i] = updated;
}

// Batch redraws while many audits finish.
function redrawSoon() {
  clearTimeout(queue.timer);
  queue.timer = setTimeout(() => {
    drawMarkers(state.leads);
    renderList();
    if (state.selected) {
      const l = state.leads.find((x) => x.id === state.selected);
      const active = document.activeElement;
      if (l && !(active && $('#detail').contains(active) && ['TEXTAREA', 'INPUT', 'SELECT'].includes(active.tagName))) renderDetail(l);
    }
  }, 150);
}

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function banner(msg) {
  const b = $('#banner');
  b.hidden = !msg;
  b.textContent = msg || '';
}

// ---------- map ----------
const map = L.map('map', { zoomControl: true }).setView([46.6, 2.4], 6);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
let circle = null;

function drawLegend() {
  $('#legend').innerHTML = Object.entries(LEAD_TYPES).map(([k, v]) => `<div><i style="background:${color(k)}"></i>${v}</div>`).join('');
}

function drawMarkers(leads) {
  for (const m of state.markers.values()) m.remove();
  state.markers.clear();
  for (const l of leads) {
    const t = leadTypeOf(l);
    const m = L.circleMarker([l.lat, l.lon], {
      radius: HOT.has(t) ? 8 : 6, weight: 2, color: '#fff', fillColor: color(t), fillOpacity: 0.95,
    }).addTo(map);
    m.bindTooltip(`${esc(l.name)} · ${esc(LEAD_TYPES[t])}${l.audit?.grade ? ' · ' + esc(l.audit.grade) : ''}`);
    m.on('click', () => select(l.id, true));
    state.markers.set(l.id, m);
  }
}

// ---------- list ----------
function filtered() {
  const text = $('#filterText').value.trim().toLowerCase();
  const type = $('#filterType').value;
  const status = $('#filterStatus').value;
  return state.leads
    .filter((l) => !text || l.name.toLowerCase().includes(text) || (l.category || '').toLowerCase().includes(text))
    .filter((l) => !type || (type === 'hot' ? HOT.has(leadTypeOf(l)) : type === 'new-business' ? l.audit?.newBusiness : leadTypeOf(l) === type))
    .filter((l) => !status || l.status === status)
    .sort((a, b) => (b.audit?.leadScore ?? -1) - (a.audit?.leadScore ?? -1) || a.name.localeCompare(b.name));
}

function gradeBox(l, cls = 'grade') {
  const t = leadTypeOf(l);
  const g = l.audit?.status === 'done' ? l.audit.grade
    : l.audit?.status === 'error' ? '!' : '<span class="spinner"></span>';
  return `<div class="${cls}" style="background:${color(t)}" title="${esc(LEAD_TYPES[t])}">${g}</div>`;
}

function renderList() {
  const items = filtered();
  $('#empty').hidden = state.leads.length > 0;
  $('#list').innerHTML = items.map((l) => {
    const t = leadTypeOf(l);
    const site = l.website ? new URL(/^https?:/.test(l.website) ? l.website : 'https://' + l.website).host.replace(/^www\./, '') : (l.social ? 'social page only' : 'no website');
    return `<li data-id="${esc(l.id)}" class="${state.selected === l.id ? 'sel' : ''}">
      ${gradeBox(l)}
      <div style="min-width:0">
        <div class="name">${esc(l.name)}</div>
        <div class="sub">${l.audit?.newBusiness ? '<b>New</b> · ' : ''}${esc(l.category)} · ${esc(site)}${l.status !== 'new' ? ` · <span class="status-dot">${esc(STATUSES[l.status])}</span>` : ''}</div>
      </div>
      <div class="score">${l.audit?.leadScore ?? '–'}<small><span class="chip" style="background:${color(t)}">${esc(LEAD_TYPES[t])}</span></small></div>
    </li>`;
  }).join('');
  const counts = {};
  for (const l of state.leads) counts[leadTypeOf(l)] = (counts[leadTypeOf(l)] || 0) + 1;
  $('#summary').innerHTML = state.leads.length
    ? `<span><b>${state.leads.length}</b> businesses</span>` + Object.entries(counts).map(([k, n]) => `<span style="color:${color(k)}"><b>${n}</b> ${esc(LEAD_TYPES[k].toLowerCase())}</span>`).join('')
    : '';
  $('#auditAll').disabled = !state.leads.length;
  $('#exportCsv').href = state.search ? `/api/export.csv?search=${state.search.id}` : '/api/export.csv';
}

$('#list').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (li) select(li.dataset.id, true);
});
for (const id of ['#filterText', '#filterType', '#filterStatus']) $(id).addEventListener('input', renderList);

// ---------- detail ----------
function select(id, pan) {
  state.selected = id;
  const l = state.leads.find((x) => x.id === id);
  if (!l) return;
  if (pan) map.setView([l.lat, l.lon], Math.max(map.getZoom(), 16));
  renderList();
  renderDetail(l);
}

function bar(score) {
  if (score == null) return '<div class="bar"></div>';
  const c = score >= 70 ? 'var(--c-good)' : score >= 45 ? 'var(--c-outdated)' : 'var(--c-broken)';
  return `<div class="bar"><span style="width:${score}%;background:${c}"></span></div>`;
}

function critValue(k, c) {
  if (!c) return '–';
  if (k === 'type') return esc(c.label);
  if (k === 'freshness') return c.latest ? esc(c.latest.slice(0, 7)) : 'unknown';
  if (k === 'vibe') return esc(c.verdict);
  return c.score ?? '–';
}

function renderDetail(l) {
  const a = l.audit;
  const d = $('#detail');
  d.hidden = false;
  const lh = a?.criteria?.lighthouse?.lh;
  const tel = l.phone ? `<a href="tel:${esc(l.phone.replace(/\s/g, ''))}">${esc(l.phone)}</a>` : '–';
  d.innerHTML = `
    <button class="ghost close" id="closeDetail" aria-label="Close">✕</button>
    <h2>${esc(l.name)}</h2>
    <div class="muted">${esc(l.category)} · ${esc([l.address, l.postcode, l.city].filter(Boolean).join(', ') || 'address unknown')}</div>
    <div class="hero">${gradeBox(l)}
      <div><div><b>${esc(LEAD_TYPES[leadTypeOf(l)])}</b>${a?.leadScore != null ? ` · lead score ${a.leadScore}/100` : ''}</div>
      <div class="muted">${a?.status === 'done' ? (a.quality != null ? `Website quality ${a.quality}/100` : '') : a?.status === 'error' ? esc(a.error) : 'Audit in progress…'}</div></div>
    </div>
    <div class="actions">
      <button id="pitchBtn">Pitch script</button>
      <button class="ghost" id="reaudit">Re-audit</button>
      <select id="status">${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${l.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </div>
    <section><h3>Contact</h3><div class="kv">
      <span>Phone</span><span>${tel}</span>
      <span>Email</span><span>${l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : '–'}</span>
      <span>Website</span><span class="row"><input id="websiteInput" value="${esc(l.website || '')}" placeholder="Add the site if you know it" style="flex:1;min-width:0"><button class="ghost" id="saveWebsite">Save</button></span>
      <span>Social</span><span>${l.social ? `<a href="${esc(l.social)}" target="_blank" rel="noopener">${esc(l.social)}</a>` : '–'}</span>
      ${l.websiteGuessed ? '<span></span><span class="muted">Website found by trying likely domain names. Check it is theirs.</span>' : ''}
      ${l.siren ? `<span>Company</span><span>${esc(l.legalName || '')} · SIREN ${esc(l.siren)}${l.createdOn ? ` · created ${esc(l.createdOn)}` : ''}${l.soleTrader ? ' · sole trader' : ''}</span>` : ''}
      <span>Source</span><span><a href="${esc(l.sourceUrl)}" target="_blank" rel="noopener">${esc((l.sources || [l.source]).join(' + '))}</a>${a?.finalUrl ? ` · <a href="${esc(a.finalUrl)}" target="_blank" rel="noopener">open site</a>` : ''}</span>
    </div></section>
    ${a?.status === 'done' && a.url ? `<section><h3>Grade breakdown</h3>
      ${CRITERIA.map(([k, label]) => `<div class="crit"><span>${label}</span>${bar(a.criteria?.[k]?.score)}<span class="val">${critValue(k, a.criteria?.[k])}</span></div>`).join('')}
      ${lh && lh.performance != null ? `<div class="muted">Lighthouse mobile: performance ${lh.performance}, SEO ${lh.seo}, accessibility ${lh.accessibility}, best practices ${lh.bestPractices}${lh.lcpMs ? ` · LCP ${(lh.lcpMs / 1000).toFixed(1)} s` : ''}</div>` : ''}
      ${a.lighthouseNote ? `<div class="muted">Lighthouse: ${esc(a.lighthouseNote)}</div>` : ''}
      ${a.tech?.found?.length ? `<div class="muted">Detected: ${esc(a.tech.found.map((t) => t.name).join(', '))}${a.tech.wpVersion ? ` · WordPress ${esc(a.tech.wpVersion)}` : ''}</div>` : ''}
    </section>` : ''}
    ${a?.findings?.length ? `<section><h3>What to pitch</h3><ul class="findings">${a.findings.map((f) => `<li class="sev${f.sev}">${esc(f.en)}</li>`).join('')}</ul></section>` : ''}
    <section><h3>Notes</h3><textarea id="notes" placeholder="Call notes, who you spoke to, next step…">${esc(l.notes)}</textarea></section>
    ${l.pitch ? `<section><h3>Last pitch</h3><div class="muted">${esc(l.pitch.source === 'claude' ? 'Written by Claude' : 'Template')} · ${esc(new Date(l.pitch.createdAt).toLocaleString())}</div><p>${esc(l.pitch.opener)}</p><button class="ghost" id="openPitch">Open teleprompter</button></section>` : ''}
  `;
  $('#closeDetail').onclick = () => { d.hidden = true; state.selected = null; renderList(); };
  $('#status').onchange = (e) => patch(l.id, { status: e.target.value });
  $('#notes').onchange = (e) => patch(l.id, { notes: e.target.value });
  $('#saveWebsite').onclick = () => patch(l.id, { website: $('#websiteInput').value.trim() || null });
  $('#reaudit').onclick = () => enqueueAudits([l.id], true);
  $('#pitchBtn').onclick = () => makePitch(l);
  if ($('#openPitch')) $('#openPitch').onclick = () => showPrompter(l, l.pitch);
}

async function patch(id, body) {
  try {
    const updated = await api(`/api/leads/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
    replaceLead(updated);
    drawMarkers(state.leads);
    renderList();
    if (state.selected === id) renderDetail(updated);
    if ('website' in body) enqueueAudits([id], true);
  } catch (e) { banner(e.message); }
}

// ---------- pitch ----------
async function makePitch(l) {
  const btn = $('#pitchBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Writing…';
  try {
    const pitch = await api(`/api/leads/${encodeURIComponent(l.id)}/pitch`, { method: 'POST', body: '{}' });
    l.pitch = pitch;
    showPrompter(l, pitch);
    renderDetail(l);
  } catch (e) {
    banner(`Pitch failed: ${e.message}`);
    btn.disabled = false;
    btn.textContent = 'Pitch script';
  }
}

function showPrompter(l, p) {
  const el = $('#prompter');
  el.hidden = false;
  const email = `Objet : ${p.email.subject}\n\n${p.email.body}`;
  el.innerHTML = `
    <div class="bar-top">
      <div><b>${esc(l.name)}</b> <span class="muted">${l.phone ? esc(l.phone) : 'no phone listed'} · ${esc(p.source === 'claude' ? 'written by Claude' : 'template')}</span></div>
      <div class="row">
        <button class="ghost" id="speak" title="Read aloud with your browser's voice">▶ Listen</button>
        <button class="ghost" id="copyEmail">Copy email</button>
        <button id="closePrompter">Close</button>
      </div>
    </div>
    <h3>Opener</h3>
    <div class="opener">${esc(p.opener)}</div>
    <h3>Key points</h3>
    <ul style="font-size:18px">${p.keyPoints.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>
    <h3>Objections</h3>
    ${p.objections.map((o) => `<details><summary>${esc(o.objection)}</summary><p>${esc(o.answer)}</p></details>`).join('')}
    <h3>Voicemail</h3>
    <pre>${esc(p.voicemail)}</pre>
    <h3>Follow-up email</h3>
    <pre>${esc(email)}</pre>`;
  $('#closePrompter').onclick = () => { speechSynthesis?.cancel(); el.hidden = true; };
  $('#copyEmail').onclick = async () => {
    try { await navigator.clipboard.writeText(email); $('#copyEmail').textContent = 'Copied'; } catch { banner('Could not copy: select the text instead.'); }
  };
  $('#speak').onclick = () => {
    if (!('speechSynthesis' in window)) return banner('Your browser cannot read text aloud.');
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); $('#speak').textContent = '▶ Listen'; return; }
    const u = new SpeechSynthesisUtterance(p.opener);
    u.lang = 'fr-FR';
    u.onend = () => { $('#speak').textContent = '▶ Listen'; };
    speechSynthesis.speak(u);
    $('#speak').textContent = '■ Stop';
  };
}

// ---------- search ----------
function selectedCategories() {
  return [...document.querySelectorAll('#catList input:checked')].map((i) => i.value);
}

function updateCatSummary() {
  const n = selectedCategories().length;
  const total = Object.keys(state.config.categories).length;
  $('#catSummary').textContent = n === 0 || n === total ? 'All categories' : `${n} categor${n > 1 ? 'ies' : 'y'}`;
}

$('#searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#searchBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Searching…';
  banner('');
  try {
    const out = await api('/api/search', {
      method: 'POST',
      body: JSON.stringify({ q: $('#q').value.trim(), radius: Number($('#radius').value), categories: selectedCategories(), useGoogle: $('#useGoogle').checked, useSirene: $('#useSirene').checked }),
    });
    if (out.warnings?.length) banner(out.warnings.join(' · '));
    showSearch(out.search, out.leads, true);
    loadHistory();
  } catch (err) {
    banner(`Search failed: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Search';
  }
});

function showSearch(search, leads, fit) {
  state.search = search;
  state.leads = leads;
  $('#detail').hidden = true;
  state.selected = null;
  if (circle) circle.remove();
  circle = L.circle([search.lat, search.lon], { radius: search.radius, color: color('weak'), weight: 1, fillOpacity: 0.03 }).addTo(map);
  if (fit) map.fitBounds(circle.getBounds());
  drawMarkers(leads);
  renderList();
  try { localStorage.setItem('lastSearch', search.id); } catch { /* private mode */ }
  queue.pending = [];
  enqueueAudits(leads.map((l) => l.id));
}

$('#auditAll').onclick = () => enqueueAudits(state.leads.filter((l) => l.audit?.status !== 'done').map((l) => l.id));

async function loadHistory() {
  const list = await api('/api/searches');
  $('#history').innerHTML = '<option value="">Previous searches…</option>' +
    list.map((s) => `<option value="${s.id}">${esc(s.label.split(',')[0])} · ${s.radius >= 1000 ? s.radius / 1000 + ' km' : s.radius + ' m'} · ${s.count}</option>`).join('');
  return list;
}

$('#history').onchange = async (e) => {
  if (!e.target.value) return;
  const out = await api(`/api/leads?search=${e.target.value}`);
  showSearch(out.search, out.leads, true);
};

// ---------- boot ----------
(async function boot() {
  state.config = await api('/api/config');
  $('#catList').innerHTML = Object.entries(state.config.categories)
    .map(([k, v]) => `<label><input type="checkbox" value="${k}"> ${esc(v)}</label>`).join('');
  $('#catList').addEventListener('change', updateCatSummary);
  $('#googleToggle').hidden = !state.config.google;
  $('#sireneToggle').hidden = !state.config.sirene;
  $('#filterStatus').innerHTML = '<option value="">Any status</option>' + Object.entries(STATUSES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  drawLegend();
  const notes = [];
  if (!state.config.pagespeedKey && !state.config.pagespeedDisabled) notes.push('No PAGESPEED_API_KEY: Google will rate-limit Lighthouse checks. A free key takes 2 minutes (see README).');
  if (state.config.serverless && state.config.storage === 'file') notes.push('No database connected: leads and statuses will be lost. Add the Upstash Redis integration in Vercel (see README).');
  if (notes.length) banner(notes.join(' '));
  const list = await loadHistory();
  let last = null;
  try { last = localStorage.getItem('lastSearch'); } catch { /* ignore */ }
  const s = list.find((x) => x.id === last) || list[0];
  if (s) {
    const out = await api(`/api/leads?search=${s.id}`);
    showSearch(out.search, out.leads, true);
  }
})().catch((e) => banner(e.message));
