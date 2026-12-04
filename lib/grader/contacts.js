import { fetchWithTimeout, readText } from '../http.js';

// Find ways to reach the business on its own website: emails, phone numbers, social pages.
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const BAD_EMAIL = /(example|exemple|domain|email|sentry|wixpress|godaddy|yourcompany|votre|nom@|name@|user@|test@|noreply|no-reply|\.(png|jpe?g|gif|webp|svg|css|js)$)/i;
// French numbers: 01 23 45 67 89, 01.23.45.67.89, +33 1 23 45 67 89, 0123456789
const PHONE = /(?:\+33\s?|0033\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b/g;
const SOCIAL = /https?:\/\/(?:www\.|m\.)?(facebook\.com|instagram\.com|linkedin\.com|tiktok\.com|x\.com|twitter\.com|youtube\.com)\/[^\s"'<>?#]+/gi;
const SOCIAL_SKIP = /\/(sharer|share|intent|dialog|plugins|tr\b|embed|watch)/i;

export function normalizePhone(p) {
  const d = p.replace(/[^\d+]/g, '').replace(/^0033/, '+33');
  const local = d.startsWith('+33') ? '0' + d.slice(3) : d;
  return local.length === 10 ? local.replace(/(\d{2})(?=\d)/g, '$1 ') : null;
}

export function extractContacts(html = '') {
  const decoded = html.replace(/&#64;|&#x40;|\[at\]|\(at\)/gi, '@').replace(/&#46;|\[dot\]|\(dot\)/gi, '.');
  const emails = new Set();
  for (const m of decoded.matchAll(/mailto:([^"'?>\s]+)/gi)) emails.add(decodeURIComponent(m[1]).toLowerCase());
  for (const m of decoded.replace(/<script[\s\S]*?<\/script>/gi, ' ').matchAll(EMAIL)) emails.add(m[0].toLowerCase());
  const phones = new Set();
  for (const m of html.matchAll(/tel:([+\d\s.()-]{9,})/gi)) { const p = normalizePhone(m[1]); if (p) phones.add(p); }
  for (const m of html.replace(/<[^>]+>/g, ' ').matchAll(PHONE)) { const p = normalizePhone(m[0]); if (p) phones.add(p); }
  const socials = new Set();
  for (const m of html.matchAll(SOCIAL)) if (!SOCIAL_SKIP.test(m[0])) socials.add(m[0].replace(/\/$/, ''));
  return {
    emails: [...emails].filter((e) => !BAD_EMAIL.test(e) && e.length < 80).slice(0, 5),
    phones: [...phones].slice(0, 4),
    socials: [...socials].slice(0, 5),
  };
}

// Contact / legal pages often hold the email (French sites must publish "mentions légales").
export function contactLinks(html, baseUrl) {
  const out = [];
  for (const m of html.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi)) {
    const [, href, label] = m;
    if (!/contact|mentions|legal|a-propos|about|qui-sommes/i.test(href + ' ' + label)) continue;
    try {
      const u = new URL(href, baseUrl);
      if (u.host === new URL(baseUrl).host && !out.includes(u.href)) out.push(u.href);
    } catch { /* bad link */ }
  }
  return out.slice(0, 2);
}

export async function findContacts(html, baseUrl) {
  const found = extractContacts(html);
  if (found.emails.length && found.phones.length) return found;
  for (const link of contactLinks(html, baseUrl)) {
    try {
      const res = await fetchWithTimeout(link, {}, 10000);
      if (!res.ok) continue;
      const more = extractContacts(await readText(res, 600_000));
      for (const k of ['emails', 'phones', 'socials']) found[k] = [...new Set([...found[k], ...more[k]])].slice(0, 5);
    } catch { /* ignore */ }
  }
  return found;
}
