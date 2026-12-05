/* global L */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LEAD_TYPES = {
  'no-website': 'No website', 'social-only': 'Social only', broken: 'Broken', 'vibe-coded': 'Vibe coded',
  outdated: 'Outdated', weak: 'Weak', good: 'Good', chain: 'Chain / big group', pending: 'Not graded yet',
};
const HOT = new Set(['no-website', 'social-only', 'broken', 'vibe-coded', 'outdated']);
const STATUSES = {
  new: 'New', 'to-call': 'To call', contacted: 'Contacted', interested: 'Interested', meeting: 'Meeting booked',
  won: 'Won', 'not-interested': 'Not interested', 'do-not-contact': 'Do not contact',
};
const CRITERIA = [
  ['type', 'Type'], ['freshness', 'Last update'], ['lighthouse', 'Lighthouse'], ['modern', 'Modern'], ['vibe', 'Not vibe coded'],
];

const todayStr = () => new Date().toISOString().slice(0, 10);
const CLOSED = new Set(['won', 'not-interested', 'do-not-contact']);
const isDue = (l) => l.followUpAt && l.followUpAt <= todayStr() && !CLOSED.has(l.status);
const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const outreachCache = new Map();

const color = (type) => getComputedStyle(document.documentElement).getPropertyValue(`--c-${type || 'pending'}`).trim() || '#888';
const leadTypeOf = (l) => (l.chain ? 'chain' : l.audit?.status === 'done' ? l.audit.leadType : 'pending');
const showChains = () => $('#showChains').checked || $('#filterType').value === 'chain';

const state = { config: null, search: null, leads: [], selected: null, markers: new Map() };

// ---------- audit queue (runs in the browser, 3 sites at a time) ----------
const queue = { pending: [], running: 0, concurrency: 3, timer: null };

function enqueueAudits(ids, force = false) {
  for (const id of ids) {
    const l = state.leads.find((x) => x.id === id);
    if (!l || queue.pending.includes(id)) continue;
    if (!force && l.audit && ['done', 'running'].includes(l.audit.status)) continue;
    if (l.chain && !force) continue; // chains aren't prospects: don't spend PageSpeed quota on them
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
  if (res.status === 401) { location.href = '/login'; throw new Error('Signed out'); }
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
    if (l.chain && !showChains()) continue;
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
    .filter((l) => !l.chain || showChains())
    .filter((l) => !text || l.name.toLowerCase().includes(text) || (l.category || '').toLowerCase().includes(text))
    .filter((l) => !type || (type === 'hot' ? HOT.has(leadTypeOf(l)) : type === 'new-business' ? l.audit?.newBusiness : type === 'due' ? isDue(l) : type === 'viewed' ? l.shareViews : leadTypeOf(l) === type))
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
        <div class="sub">${l.shareViews ? '<b class="hot">Opened your audit</b> · ' : ''}${isDue(l) ? '<b class="due">Follow up</b> · ' : ''}${l.audit?.newBusiness ? '<b>New</b> · ' : ''}${esc(l.category)} · ${esc(site)}${l.status !== 'new' ? ` · <span class="status-dot">${esc(STATUSES[l.status])}</span>` : ''}</div>
      </div>
      <div class="score">${l.audit?.leadScore ?? '–'}<small><span class="chip" style="background:${color(t)}">${esc(LEAD_TYPES[t])}</span></small></div>
    </li>`;
  }).join('');
  const counts = {};
  for (const l of state.leads) counts[leadTypeOf(l)] = (counts[leadTypeOf(l)] || 0) + 1;
  $('#summary').innerHTML = state.leads.length
    ? `<span><b>${state.leads.length}</b> businesses</span>` + Object.entries(counts).filter(([k]) => k !== 'chain' || showChains()).map(([k, n]) => `<span style="color:${color(k)}"><b>${n}</b> ${esc(LEAD_TYPES[k].toLowerCase())}</span>`).join('')
    : '';
  if (counts.chain && !showChains()) $('#summary').innerHTML += `<span class="muted">${counts.chain} chains and big groups hidden</span>`;
  $('#auditAll').disabled = !state.leads.length;
  $('#exportCsv').href = state.search ? `/api/export.csv?search=${state.search.id}` : '/api/export.csv';
}

$('#list').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (li) select(li.dataset.id, true);
});
for (const id of ['#filterText', '#filterType', '#filterStatus', '#showChains']) $(id).addEventListener('input', () => { renderList(); drawMarkers(state.leads); });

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
    ${l.chain ? `<p class="muted">Chain or large group: ${esc(l.chain)}. Its website is managed by head office, so it is not a prospect.</p>` : ''}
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
    ${a?.contacts && (a.contacts.emails.length + a.contacts.phones.length + a.contacts.socials.length) ? `<section><h3>Found on their website</h3><div class="kv">
      ${a.contacts.emails.length ? `<span>Emails</span><span>${a.contacts.emails.map((e) => `<a href="mailto:${esc(e)}">${esc(e)}</a>`).join('<br>')}</span>` : ''}
      ${a.contacts.phones.length ? `<span>Phones</span><span>${a.contacts.phones.map((p) => `<a href="tel:${esc(p.replace(/\s/g, ''))}">${esc(p)}</a>`).join('<br>')}</span>` : ''}
      ${a.contacts.socials.length ? `<span>Social</span><span>${a.contacts.socials.map((x) => `<a href="${esc(x)}" target="_blank" rel="noopener">${esc(x.replace(/^https?:\/\/(www\.)?/, ''))}</a>`).join('<br>')}</span>` : ''}
    </div></section>` : ''}
    ${l.status === 'do-not-contact' ? '' : `<section><h3>Reach out</h3>
      <div id="outreach" class="actions"><span class="muted"><span class="spinner"></span> Preparing messages…</span></div>
      ${l.shareViews ? `<p class="hot">They opened your audit page ${l.shareViews} time${l.shareViews > 1 ? 's' : ''}, last on ${esc(new Date(l.lastViewedAt).toLocaleString())}. Good moment to call.</p>` : ''}
    </section>`}
    <section><h3>Follow-up</h3><div class="row">
      <input type="date" id="followUp" value="${esc(l.followUpAt || '')}">
      <button class="ghost" data-days="3">+3 days</button><button class="ghost" data-days="7">+1 week</button><button class="ghost" data-days="0">Clear</button>
      ${isDue(l) ? '<span class="due">Due</span>' : ''}
    </div></section>
    <section><h3>Notes</h3><textarea id="notes" placeholder="Call notes, who you spoke to, next step…">${esc(l.notes)}</textarea></section>
    ${l.activity?.length ? `<section><h3>History</h3><ul class="timeline">${l.activity.slice(0, 15).map((x) => `<li><span class="muted">${esc(new Date(x.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</span> ${esc(x.text)}</li>`).join('')}</ul></section>` : ''}
    ${l.pitch ? `<section><h3>Last pitch</h3><div class="muted">${esc(l.pitch.source === 'claude' ? 'Written by Claude' : 'Template')} · ${esc(new Date(l.pitch.createdAt).toLocaleString())}</div><p>${esc(l.pitch.opener)}</p><button class="ghost" id="openPitch">Open teleprompter</button></section>` : ''}
  `;
  $('#closeDetail').onclick = () => { d.hidden = true; state.selected = null; renderList(); };
  $('#followUp').onchange = (e) => patch(l.id, { followUpAt: e.target.value || null });
  for (const b of d.querySelectorAll('[data-days]')) {
    b.onclick = () => {
      const n = Number(b.dataset.days);
      patch(l.id, { followUpAt: n ? new Date(Date.now() + n * 864e5).toISOString().slice(0, 10) : null });
    };
  }
  if (l.status !== 'do-not-contact') fillOutreach(l);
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
    if ('email' in body || 'phone' in body || 'website' in body) outreachCache.delete(id);
    drawMarkers(state.leads);
    renderList();
    if (state.selected === id) renderDetail(updated);
    if ('website' in body) enqueueAudits([id], true);
    if ('followUpAt' in body || 'status' in body) refreshDueCount();
  } catch (e) { banner(e.message); }
}

// ---------- outreach ----------
async function fillOutreach(l) {
  let o = outreachCache.get(l.id);
  const box = () => (state.selected === l.id ? $('#outreach') : null);
  try {
    if (!o) {
      o = await api(`/api/leads/${encodeURIComponent(l.id)}/outreach`, { method: 'POST', body: '{}' });
      // Draw the audit card once per audit and store it, so the email can show it as an image.
      if (o.cardFor !== cardKey(l)) {
        const png = drawCard(l);
        if (png) {
          const updated = await api(`/api/leads/${encodeURIComponent(l.id)}/card`, { method: 'POST', body: JSON.stringify({ png, cardFor: cardKey(l) }) });
          replaceLead(updated);
          o = await api(`/api/leads/${encodeURIComponent(l.id)}/outreach`, { method: 'POST', body: '{}' });
        }
      }
      outreachCache.set(l.id, o);
    }
  } catch (e) {
    if (box()) box().innerHTML = `<span class="muted">${esc(e.message)}</span>`;
    return;
  }
  const el = box();
  if (!el) return;
  const { email, sms, shareUrl, cardUrl } = o;
  const q = (obj) => Object.entries(obj).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const outlook = `https://outlook.live.com/mail/0/deeplink/compose?${q({ to: email.to, subject: email.subject, body: email.body })}`;
  const mailto = `mailto:${encodeURIComponent(email.to)}?${q({ subject: email.subject, body: email.body })}`;
  const phone = sms.to.replace(/\s/g, '');
  el.innerHTML = `
    <button id="copyRich" title="Copies the email with the audit image. Paste it into the message body in Outlook.">Copy email with image</button>
    <a class="btn" href="${esc(outlook)}" target="_blank" rel="noopener" data-log="email" title="Opens a ready-to-send email in Outlook.com (Hotmail)">Email in Outlook</a>
    <a class="btn ghost" href="${esc(mailto)}" data-log="email" title="Opens your default mail app">Mail app</a>
    ${phone ? `<a class="btn ghost" href="sms:${esc(phone)}?body=${encodeURIComponent(sms.body)}" data-log="sms" title="Opens your phone's messages app">SMS</a>
    <a class="btn ghost" href="tel:${esc(phone)}" data-log="call">Call</a>` : ''}
    <button class="ghost" id="copyLink">Copy audit link</button>
    <a class="btn ghost" href="${esc(shareUrl)}?preview" target="_blank" rel="noopener">Preview audit page</a>
    ${cardUrl ? `<a class="btn ghost" href="${esc(cardUrl)}" download="audit-${esc(l.name)}.png">Download audit image</a>` : ''}
    <div class="muted" style="width:100%">With image: click <b>Copy email with image</b>, then <b>Email in Outlook</b>, select the message text and paste.</div>
    ${email.to ? '' : '<div class="muted" style="width:100%">No email known yet: add one above or find it on their social page.</div>'}
    ${state.config.sendFrom ? `<details class="compose" style="width:100%"${email.to ? ' open' : ''}><summary><b>Send from ${esc(state.config.sendFrom)}</b></summary>
      <label>To <input id="cmpTo" type="email" value="${esc(email.to || '')}" placeholder="contact@their-business.fr"></label>
      <label>Subject <input id="cmpSubject" value="${esc(email.subject)}"></label>
      <label>Message <textarea id="cmpBody" rows="12">${esc(email.body)}</textarea></label>
      <button id="cmpSend">Send email</button> <span class="muted" id="cmpStatus">Nothing is sent until you click and confirm.</span>
    </details>` : ''}
    <details style="width:100%"><summary class="muted">Preview the email</summary>
      <div class="msg mailpreview">${email.html}</div><pre class="msg">${esc(sms.body)}</pre></details>`;
  for (const a of el.querySelectorAll('[data-log]')) {
    a.addEventListener('click', () => logActivity(l.id, a.dataset.log));
  }
  const send = $('#cmpSend');
  if (send) send.onclick = () => sendEmail(l.id, o);
  $('#copyRich').onclick = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([email.html], { type: 'text/html' }),
        'text/plain': new Blob([email.body], { type: 'text/plain' }),
      })]);
      $('#copyRich').textContent = 'Copied: paste it in Outlook';
    } catch { banner('Your browser blocked copying. Use "Download audit image" and attach it instead.'); }
  };
  $('#copyLink').onclick = async () => {
    try { await navigator.clipboard.writeText(shareUrl); $('#copyLink').textContent = 'Copied'; } catch { banner(shareUrl); }
  };
}

// ---------- audit card image ----------
const cardKey = (l) => (l.audit?.status === 'done' ? `${l.audit.finishedAt || ''}|${l.audit.grade || ''}|${l.audit.url ? 'site' : 'nosite'}` : 'none') + `|${l.name}`;
const CARD_LABELS = { type: 'Type de site', freshness: 'Mise à jour', lighthouse: 'Vitesse et référencement Google', modern: 'Mobile et sécurité', vibe: 'Contenu original' };
const scoreColor = (s) => (s >= 70 ? '#2b8a3e' : s >= 45 ? '#d9820b' : '#c92a2a');

function drawCard(l) {
  const a = l.audit?.status === 'done' ? l.audit : null;
  const W = 1120, H = 680;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const font = (w, px) => `${w} ${px}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  const fit = (text, max) => { let t = text; while (g.measureText(t).width > max && t.length > 4) t = t.slice(0, -2); return t === text ? t : t + '…'; };
  const round = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  g.fillStyle = '#f6f7f9'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffffff'; round(24, 24, W - 48, H - 48, 24);
  g.fillStyle = '#67717c'; g.font = font(500, 26); g.fillText('Audit de présence en ligne', 64, 84);
  g.fillStyle = '#1d2329'; g.font = font(800, 46); g.fillText(fit(l.name, W - 128), 64, 140);
  const hasSite = !!a?.url;
  const grade = hasSite ? a.grade : '?';
  const gc = !hasSite ? '#d9480f' : ({ A: '#2b8a3e', B: '#2b8a3e', C: '#d9820b', D: '#d9820b' }[grade] || '#c92a2a');
  g.fillStyle = gc; round(64, 176, 150, 150, 28);
  g.fillStyle = '#fff'; g.font = font(800, 92); g.textAlign = 'center'; g.fillText(grade, 139, 286); g.textAlign = 'left';
  g.fillStyle = '#1d2329';
  if (hasSite) {
    g.font = font(700, 32); g.fillText(`Note globale : ${a.quality ?? '–'}/100`, 244, 236);
    g.fillStyle = '#67717c'; g.font = font(400, 24); g.fillText(fit((a.finalUrl || a.url).replace(/^https?:\/\//, '').replace(/\/$/, ''), W - 320), 244, 276);
    const rows = Object.keys(CARD_LABELS).filter((k) => a.criteria?.[k]?.score != null);
    let y = 370;
    for (const k of rows) {
      const s = a.criteria[k].score;
      g.fillStyle = '#1d2329'; g.font = font(500, 24); g.fillText(CARD_LABELS[k], 64, y + 8);
      g.fillStyle = '#e3e6ea'; round(470, y - 12, 480, 22, 11);
      g.fillStyle = scoreColor(s); round(470, y - 12, Math.max(22, 4.8 * s), 22, 11);
      g.fillStyle = '#1d2329'; g.font = font(700, 24); g.fillText(`${s}`, 972, y + 8);
      y += 44;
    }
  } else {
    g.font = font(700, 32); g.fillText('Aucun site internet trouvé', 244, 236);
    g.fillStyle = '#67717c'; g.font = font(400, 24);
    g.fillText(l.social ? 'Une page sur les réseaux sociaux ne remplace pas un site' : 'Vos futurs clients vous cherchent sur Google', 244, 276);
    g.fillText('visible sur Google, rapide sur mobile, avec vos horaires', 64, 400);
    g.fillText('et un bouton pour appeler : c\'est ce que je vous propose.', 64, 436);
  }
  const who = [state.config.me?.name, state.config.me?.portfolio?.replace(/^https?:\/\//, '').replace(/\/$/, '')].filter(Boolean).join(' · ');
  if (who) { g.fillStyle = '#2457d6'; g.font = font(600, 22); g.fillText(fit(who, W - 128), 64, H - 60); }
  return c.toDataURL('image/png');
}

async function sendEmail(id, o) {
  const to = $('#cmpTo').value.trim();
  const subject = $('#cmpSubject').value.trim();
  const body = $('#cmpBody').value;
  if (!to || !subject || !body.trim()) return banner('Fill in To, Subject and Message first.');
  if (!confirm(`Send this email to ${to} from ${state.config.sendFrom}?`)) return;
  const btn = $('#cmpSend'), status = $('#cmpStatus');
  btn.disabled = true; status.textContent = 'Sending…';
  try {
    const updated = await api(`/api/leads/${encodeURIComponent(id)}/send-email`, {
      method: 'POST', body: JSON.stringify({ to, subject, body, confirm: true, ...(o && body === o.email.body ? { html: o.email.html } : {}) }),
    });
    replaceLead(updated);
    status.textContent = `Sent to ${to}. Follow-up set.`;
    redrawSoon();
  } catch (e) {
    status.textContent = '';
    banner(`Not sent: ${e.message}`);
  } finally { btn.disabled = false; }
}

async function logActivity(id, type) {
  // Let the link open first, then record it.
  setTimeout(async () => {
    try {
      const updated = await api(`/api/leads/${encodeURIComponent(id)}/activity`, { method: 'POST', body: JSON.stringify({ type }) });
      replaceLead(updated);
      redrawSoon();
    } catch (e) { banner(e.message); }
  }, 300);
}

// ---------- pipeline board ----------
const BOARD_COLS = ['to-call', 'contacted', 'interested', 'meeting', 'won', 'not-interested'];

async function openBoard() {
  const el = $('#board');
  el.hidden = false;
  el.innerHTML = '<div class="muted"><span class="spinner"></span> Loading…</div>';
  const leads = await api('/api/pipeline');
  const due = leads.filter(isDue);
  const card = (l) => `<div class="card-lead" draggable="true" data-id="${esc(l.id)}">
      <b>${esc(l.name)}</b><div class="muted">${esc(l.category)}${l.city ? ' · ' + esc(l.city) : ''}</div>
      <div>${l.shareViews ? '<span class="hot">Opened audit</span> ' : ''}${l.followUpAt ? `<span class="${isDue(l) ? 'due' : 'muted'}">Follow up ${esc(fmtDate(l.followUpAt))}</span>` : ''}</div></div>`;
  el.innerHTML = `<div class="bar-top"><b>Pipeline</b><span class="muted">Drag a card to change its status. Click to open it.</span><button id="closeBoard">Close</button></div>
    <div class="cols">
      <div class="col due-col"><h3>Follow up today (${due.length})</h3>${due.map(card).join('') || '<p class="muted">Nothing due.</p>'}</div>
      ${BOARD_COLS.map((s) => {
        const items = leads.filter((l) => l.status === s);
        return `<div class="col" data-status="${s}"><h3>${STATUSES[s]} (${items.length})</h3>${items.map(card).join('')}</div>`;
      }).join('')}
    </div>`;
  $('#closeBoard').onclick = () => { el.hidden = true; };
  for (const c of el.querySelectorAll('.card-lead')) {
    c.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', c.dataset.id));
    c.addEventListener('click', () => { el.hidden = true; openLead(leads.find((x) => x.id === c.dataset.id)); });
  }
  for (const col of el.querySelectorAll('.col[data-status]')) {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
    col.addEventListener('dragleave', () => col.classList.remove('over'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain');
      await api(`/api/leads/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status: col.dataset.status }) });
      openBoard();
    });
  }
}

function openLead(l) {
  if (!l) return;
  if (!state.leads.some((x) => x.id === l.id)) { state.leads.push(l); drawMarkers(state.leads); }
  select(l.id, true);
}

async function refreshDueCount() {
  try {
    const due = await api('/api/followups');
    $('#boardBtn').textContent = due.length ? `Pipeline · ${due.length} to follow up` : 'Pipeline';
  } catch { /* ignore */ }
}

$('#boardBtn').onclick = openBoard;

// ---------- pitch ----------
async function makePitch(l) {
  const btn = $('#pitchBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Writing…';
  try {
    const pitch = await api(`/api/leads/${encodeURIComponent(l.id)}/pitch`, { method: 'POST', body: '{}' });
    l.pitch = pitch;
    outreachCache.delete(l.id);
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
  refreshDueCount();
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
