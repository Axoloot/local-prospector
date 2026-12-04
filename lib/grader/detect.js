// Criterion 1: what kind of site is it?
// Technology fingerprints, in priority order: [name, regex, kind].
export const TECH = [
  ['Lovable', /lovable\.app|lovable\.dev|gpt-engineer|lovable-tagger|edit with lovable/i, 'ai'],
  ['Bolt', /bolt\.new|\.bolt\.host|stackblitz/i, 'ai'],
  ['v0', /v0\.dev|v0\.app|vusercontent\.net/i, 'ai'],
  ['Base44', /base44/i, 'ai'],
  ['Hostinger Builder', /zyrosite|zyro\.com|hostinger.*website builder|userapp\.zyrosite/i, 'builder'],
  ['Wix', /wix\.com|wixstatic\.com|_wixCIDX|wix-warmup-data/i, 'builder'],
  ['Jimdo', /jimdo|jimstatic|jimcdn/i, 'builder'],
  ['Webnode', /webnode/i, 'builder'],
  ['Squarespace', /squarespace/i, 'builder'],
  ['Weebly', /weebly|editmysite\.com/i, 'builder'],
  ['Site123', /site123|s123-cdn/i, 'builder'],
  ['GoDaddy Builder', /img1\.wsimg\.com|godaddy website builder/i, 'builder'],
  ['Google Sites', /sites\.google\.com|gstatic\.com\/atari/i, 'builder'],
  ['e-monsite', /e-monsite/i, 'builder'],
  ['Strikingly', /strikingly/i, 'builder'],
  ['SimpleSite', /simplesite/i, 'builder'],
  ['Shopify', /cdn\.shopify\.com|Shopify\.theme/i, 'ecommerce'],
  ['PrestaShop', /prestashop/i, 'ecommerce'],
  ['WooCommerce', /woocommerce/i, 'ecommerce'],
  ['Wizishop', /wizishop/i, 'ecommerce'],
  ['Webflow', /webflow/i, 'nocode'],
  ['Framer', /framerusercontent|framer\.com\/m\/|data-framer/i, 'nocode'],
  ['WordPress', /wp-content|wp-includes|wp-json/i, 'cms'],
  ['Joomla', /\/media\/jui\/|content="Joomla|\/components\/com_/i, 'cms'],
  ['Drupal', /drupal|\/sites\/default\/files/i, 'cms'],
  ['Next.js', /__NEXT_DATA__|\/_next\/static/i, 'framework'],
  ['Nuxt', /__NUXT__|\/_nuxt\//i, 'framework'],
  ['Astro', /astro-island|\/_astro\//i, 'framework'],
  ['Gatsby', /___gatsby/i, 'framework'],
  ['Vite SPA', /<script[^>]+type="module"[^>]+src="\/assets\/index-[\w-]+\.js"/i, 'framework'],
  ['Flash', /\.swf["']|shockwave-flash/i, 'legacy'],
  ['Frames', /<frameset/i, 'legacy'],
];

// Points for the "type" criterion (0-100).
const KIND_SCORE = { custom: 85, framework: 85, ecommerce: 80, nocode: 75, cms: 65, ai: 50, builder: 40, legacy: 10 };

const PARKED = /(domain (is )?for sale|ce domaine est (à|a) vendre|buy this domain|domaine (est )?en vente|sedoparking|parkingcrew|bodis\.com|this domain (has been|is) (registered|parked)|domain parking|site en construction|under construction|coming soon|bient[oô]t en ligne|en cours de construction|welcome to nginx|apache2 (ubuntu|debian) default page|it works!|index of \/|default web site page|plesk|cpanel|ovh.*(site en construction|congratulations))/i;

export function detectTech(html = '', headers = {}, finalUrl = '') {
  const hay = html.slice(0, 400_000) + ' ' + (headers['x-powered-by'] || '') + ' ' + (headers.server || '') + ' ' + finalUrl;
  const found = [];
  for (const [name, re, kind] of TECH) if (re.test(hay)) found.push({ name, kind });
  const generator = html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i)?.[1]
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']generator["']/i)?.[1] || null;
  const wpVersion = generator?.match(/WordPress\s+([\d.]+)/i)?.[1]
    || html.match(/wp-(?:includes|content)[^"']*\?ver=(\d\.\d+(?:\.\d+)?)/i)?.[1] || null;
  const jq = html.match(/jquery[.-]?(\d+\.\d+(?:\.\d+)?)(?:\.min)?\.js/i)?.[1]
    || html.match(/jquery(?:\.min)?\.js\?ver=(\d+\.\d+(?:\.\d+)?)/i)?.[1] || null;
  return { found, generator, wpVersion, jqueryVersion: jq };
}

export function isParked(html = '', text = '') {
  const short = text.length < 1500;
  return short && PARKED.test(html.slice(0, 50_000));
}

// Returns { score, kind, label, findings[] }
export function gradeType({ page, tech, text }) {
  const findings = [];
  if (!page.ok && !page.html) {
    return { score: 0, kind: 'dead', label: 'Site unreachable', findings: [{ c: 'type', sev: 3, en: `The website does not load (${page.error || page.status}).`, fr: `Le site ne s'affiche pas (${page.error || 'erreur ' + page.status}).` }] };
  }
  if (page.status >= 400) {
    return { score: 5, kind: 'dead', label: `Error ${page.status}`, findings: [{ c: 'type', sev: 3, en: `The website returns error ${page.status}.`, fr: `Le site renvoie une erreur ${page.status}.` }] };
  }
  if (isParked(page.html, text)) {
    return { score: 5, kind: 'parked', label: 'Parked or placeholder page', findings: [{ c: 'type', sev: 3, en: 'The domain shows a parked, default or "under construction" page.', fr: "Le domaine affiche une page par défaut ou « en construction »." }] };
  }
  const main = tech.found.find((t) => t.kind !== 'framework') || tech.found[0];
  const kind = main?.kind || 'custom';
  const label = main?.name || 'Custom / unknown';
  let score = KIND_SCORE[kind] ?? 70;
  if (kind === 'builder') findings.push({ c: 'type', sev: 2, en: `Built with ${label}, a DIY site builder (limited SEO and branding).`, fr: `Site réalisé avec ${label}, un constructeur grand public (référencement et image de marque limités).` });
  if (kind === 'legacy') findings.push({ c: 'type', sev: 3, en: `Uses ${label}, an obsolete technology.`, fr: `Utilise ${label}, une technologie obsolète.` });
  if (kind === 'ai') findings.push({ c: 'type', sev: 2, en: `Generated with ${label}, an AI site builder.`, fr: `Site généré avec ${label}, un outil IA.` });
  return { score, kind, label, findings };
}
