import { fetchWithTimeout, readText, getJSON } from '../http.js';

// Criterion 2: when was the site last updated?
const NOW_YEAR = () => new Date().getFullYear();

export function copyrightYear(html = '') {
  const re = /(?:©|&copy;|&#169;|copyright)\s*(?:[^<\d]{0,40})?(?:(\d{4})\s*(?:-|–|—|&ndash;|&#8211;|à)\s*)?(\d{4})/gi;
  let best = null, m;
  while ((m = re.exec(html))) {
    const y = Number(m[2]);
    if (y >= 1995 && y <= NOW_YEAR() && (!best || y > best)) best = y;
  }
  return best;
}

// Footers that print the year with JavaScript always look "current" and prove nothing.
export function dynamicYear(html = '') {
  return /new Date\(\)\.getFullYear\(\)|getFullYear\(\)/.test(html) && /copyright|©|&copy;/i.test(html);
}

export function datesInContent(html = '') {
  // Dated posts: <time datetime="2023-05-02"> or article:modified_time / dateModified in JSON-LD
  const out = [];
  const re = /(?:datetime=["']|article:(?:modified|published)_time["'][^>]*content=["']|"date(?:Modified|Published)"\s*:\s*")(\d{4}-\d{2}-\d{2})/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out.filter((d) => Number(d.slice(0, 4)) <= NOW_YEAR()).sort();
}

async function sitemapLastmod(origin) {
  for (const p of ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml']) {
    try {
      const res = await fetchWithTimeout(origin + p, {}, 10000);
      if (!res.ok) continue;
      const xml = await readText(res, 600_000);
      const dates = [...xml.matchAll(/<lastmod>\s*(\d{4}-\d{2}-\d{2})/gi)].map((m) => m[1]).sort();
      if (dates.length) return dates.at(-1);
    } catch { /* ignore */ }
  }
  return null;
}

// Last time the Wayback Machine saw the homepage content change.
async function waybackLastChange(host) {
  if (process.env.WAYBACK_DISABLED) return null;
  try {
    const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(host)}&output=json&fl=timestamp&collapse=digest&limit=-3&filter=statuscode:200`;
    const rows = await getJSON(url, {}, 12000);
    const last = rows?.slice(1).map((r) => r[0]).sort().at(-1);
    return last ? `${last.slice(0, 4)}-${last.slice(4, 6)}-${last.slice(6, 8)}` : null;
  } catch {
    return null;
  }
}

function yearsSince(dateStr) {
  return (Date.now() - new Date(dateStr).getTime()) / (365.25 * 24 * 3600 * 1000);
}

export async function gradeFreshness({ page, tech }) {
  const html = page.html || '';
  const signals = {};
  const cy = copyrightYear(html);
  if (cy && !dynamicYear(html)) signals.copyright = `${cy}-12-31`;
  const content = datesInContent(html);
  if (content.length) signals.content = content.at(-1);
  const lm = page.headers?.['last-modified'];
  if (lm && yearsSince(lm) > 0.01) signals.lastModified = new Date(lm).toISOString().slice(0, 10);
  const origin = new URL(page.finalUrl).origin;
  const [sm, wb] = await Promise.all([sitemapLastmod(origin), waybackLastChange(new URL(page.finalUrl).host)]);
  if (sm) signals.sitemap = sm;
  if (wb) signals.wayback = wb;

  const findings = [];
  const dates = Object.values(signals).filter(Boolean).sort();
  const latest = dates.at(-1) || null;
  let score = 50; // unknown
  if (latest) {
    const y = yearsSince(latest);
    score = y < 1 ? 100 : y < 2 ? 80 : y < 3 ? 60 : y < 5 ? 35 : 10;
    if (y >= 2) findings.push({ c: 'freshness', sev: y >= 4 ? 3 : 2, en: `No sign of an update since ${latest.slice(0, 4)}.`, fr: `Aucune mise à jour visible depuis ${latest.slice(0, 4)}.` });
  }
  if (cy && cy < NOW_YEAR() - 1 && !dynamicYear(html)) {
    findings.push({ c: 'freshness', sev: 1, en: `Footer still says © ${cy}.`, fr: `Le pied de page affiche encore © ${cy}.` });
  }
  // Old software lowers the score a bit, even if content looks recent.
  const wp = tech.wpVersion && Number(tech.wpVersion.split('.')[0]);
  if (wp && wp < 6) { score = Math.min(score, 40); findings.push({ c: 'freshness', sev: 2, en: `Runs WordPress ${tech.wpVersion}, which is outdated and a security risk.`, fr: `Tourne sous WordPress ${tech.wpVersion}, une version obsolète (risque de sécurité).` }); }
  const jq = tech.jqueryVersion && Number(tech.jqueryVersion.split('.')[0]);
  if (jq && jq < 3) { score = Math.min(score, 55); findings.push({ c: 'freshness', sev: 1, en: `Uses jQuery ${tech.jqueryVersion} (2016 or older).`, fr: `Utilise jQuery ${tech.jqueryVersion} (2016 ou plus ancien).` }); }
  return { score, latest, signals, findings };
}
