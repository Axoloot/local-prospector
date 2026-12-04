const COLS = [
  ['name', (l) => l.name], ['category', (l) => l.category], ['lead_type', (l) => (l.chain ? 'chain' : l.audit?.leadType)],
  ['lead_score', (l) => l.audit?.leadScore], ['grade', (l) => l.audit?.grade], ['quality', (l) => l.audit?.quality],
  ['website', (l) => l.website], ['social', (l) => l.social], ['phone', (l) => l.phone], ['email', (l) => l.email],
  ['address', (l) => [l.address, l.postcode, l.city].filter(Boolean).join(' ')],
  ['type', (l) => l.audit?.criteria?.type?.label], ['last_update', (l) => l.audit?.criteria?.freshness?.latest],
  ['performance', (l) => l.audit?.criteria?.lighthouse?.lh?.performance], ['seo', (l) => l.audit?.criteria?.lighthouse?.lh?.seo],
  ['vibe_coded', (l) => l.audit?.criteria?.vibe?.verdict],
  ['top_issues', (l) => (l.audit?.findings || []).slice(0, 3).map((f) => f.en).join(' | ')],
  ['status', (l) => l.status], ['notes', (l) => l.notes], ['lat', (l) => l.lat], ['lon', (l) => l.lon], ['source', (l) => l.sourceUrl],
];

function cell(v) {
  if (v == null) return '';
  let s = String(v);
  if (/^[=+\-@]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(leads) {
  const sorted = [...leads].sort((a, b) => (b.audit?.leadScore ?? -1) - (a.audit?.leadScore ?? -1));
  return [COLS.map((c) => c[0]).join(','), ...sorted.map((l) => COLS.map(([, f]) => cell(f(l))).join(','))].join('\n');
}
