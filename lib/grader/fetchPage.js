import { fetchWithTimeout, readText } from '../http.js';

export function normalizeUrl(u) {
  if (!u) return null;
  u = String(u).trim().split(/[;\s]/)[0];
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  try { return new URL(u).toString(); } catch { return null; }
}

// Fetch the homepage. Tries https first, then http. Never throws.
export async function fetchPage(url) {
  const start = Date.now();
  const tries = [url];
  if (url.startsWith('https://')) tries.push(url.replace('https://', 'http://'));
  let lastError;
  for (const u of tries) {
    try {
      const res = await fetchWithTimeout(u, { headers: { accept: 'text/html,*/*', 'accept-language': 'fr,en' } }, 20000);
      const html = await readText(res);
      return {
        ok: res.ok,
        status: res.status,
        requestedUrl: url,
        finalUrl: res.url || u,
        https: (res.url || u).startsWith('https://'),
        headers: Object.fromEntries(res.headers.entries()),
        html,
        ms: Date.now() - start,
      };
    } catch (e) {
      lastError = e;
    }
  }
  return { ok: false, status: 0, requestedUrl: url, error: lastError?.cause?.code || lastError?.message || 'unreachable', ms: Date.now() - start };
}

export function visibleText(html = '') {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/&agrave;/g, 'à')
    .replace(/&[a-z]+;|&#\d+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function pageTitle(html = '') {
  return (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
}
