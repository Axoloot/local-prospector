import { fetchWithTimeout, readText } from '../http.js';
import { slug } from '../merge.js';
import { visibleText, pageTitle } from './fetchPage.js';
import { isParked } from './detect.js';

// OpenStreetMap and SIRENE often miss websites. Before calling a business "no website",
// try the obvious domains (name.fr, name.com, name-city.fr) and keep one only if the page
// clearly mentions the business.
const GENERIC = new Set(('boulangerie patisserie restaurant cafe bar brasserie garage salon coiffure coiffeur institut beaute ' +
  'cabinet agence hotel pizzeria boucherie charcuterie fleuriste pharmacie auto ecole plomberie electricite menuiserie ' +
  'chez sarl sas eurl atelier maison boutique magasin le la les du des de et the and shop studio centre').split(' '));

export function significantWords(name) {
  return slug(name).split(' ').filter((w) => w.length > 2 && !GENERIC.has(w));
}

export function candidateDomains(name, city = '') {
  const all = slug(name).split(' ').filter((w) => w && !['sarl', 'sas', 'eurl'].includes(w));
  const sig = significantWords(name);
  if (!sig.length) return [];
  const c = slug(city).replace(/ /g, '-');
  const bases = [sig.join(''), sig.join('-'), all.join(''), all.join('-')];
  if (c) bases.push(`${sig.join('-')}-${c}`, `${sig.join('')}${c.replace(/-/g, '')}`);
  const ok = [...new Set(bases)].filter((b) => b.length >= 4 && b.length <= 50);
  const out = [...ok.map((b) => b + '.fr'), ...ok.map((b) => b + '.com')];
  return [...new Set(out)].slice(0, 10);
}

const STOP = new Set('le la les du des de et chez sarl sas eurl the and'.split(' '));

// The page must contain every word of the name, or every distinctive word plus the town.
export function pageMatches(name, title, text, city = '') {
  const words = significantWords(name);
  if (!words.length) return false;
  const hay = ` ${slug(`${title} ${text.slice(0, 20000)}`)} `;
  const has = (w) => hay.includes(` ${w} `);
  const allWords = slug(name).split(' ').filter((w) => w.length > 2 && !STOP.has(w));
  if (allWords.every(has)) return true;
  return words.every(has) && !!city && has(slug(city).split(' ')[0]);
}

export async function guessWebsite(lead, { urlFor = (d) => `https://${d}`, timeoutMs = 6000 } = {}) {
  if (process.env.GUESS_WEBSITES === '0') return null;
  for (const d of candidateDomains(lead.name, lead.city)) {
    try {
      const res = await fetchWithTimeout(urlFor(d), {}, timeoutMs);
      if (!res.ok) continue;
      const html = await readText(res, 400_000);
      const text = visibleText(html);
      if (isParked(html, text)) continue;
      if (pageMatches(lead.name, pageTitle(html), text, lead.city)) return res.url || urlFor(d);
    } catch { /* domain does not exist */ }
  }
  return null;
}
