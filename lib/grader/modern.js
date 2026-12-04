// Criterion 4: does the site follow today's basics?
export function gradeModern({ page }) {
  const html = page.html || '';
  const findings = [];
  const checks = [];
  const add = (key, pts, pass, en, fr, sev = 1) => {
    checks.push({ key, pts, pass });
    if (!pass && en) findings.push({ c: 'modern', sev, en, fr });
  };
  add('https', 20, page.https, 'No HTTPS: browsers show "Not secure".', 'Pas de HTTPS : le navigateur affiche « Non sécurisé ».', 3);
  add('viewport', 20, /<meta[^>]+name=["']viewport["']/i.test(html), 'Not mobile-friendly (no responsive viewport).', "Le site n'est pas adapté au mobile.", 3);
  const tables = (html.match(/<table/gi) || []).length;
  const semantic = /<(header|nav|main|footer|section|article)[\s>]/i.test(html);
  add('layout', 10, !(tables >= 3 && !semantic), 'Page layout built with tables (1990s technique).', 'Mise en page en tableaux (technique des années 90).', 2);
  add('semantic', 10, semantic, null);
  add('flash', 5, !/\.swf["']|<embed[^>]+flash|<marquee|<blink|<font /i.test(html), 'Contains obsolete HTML (Flash, marquee or font tags).', 'Contient du HTML obsolète (Flash, marquee, font).', 2);
  add('images', 10, /\.(webp|avif)\b|srcset=/i.test(html), 'Images are not optimised (no WebP or responsive images).', 'Images non optimisées (ni WebP ni images responsives).');
  add('schema', 10, /application\/ld\+json/i.test(html), 'No structured data for Google (LocalBusiness).', 'Pas de données structurées pour Google (LocalBusiness).');
  add('social', 5, /property=["']og:(title|image)/i.test(html), 'No preview when shared on social media (Open Graph).', "Aucun aperçu lors d'un partage sur les réseaux sociaux.");
  add('description', 5, /<meta[^>]+name=["']description["'][^>]+content=["'][^"']{30,}/i.test(html) || /<meta[^>]+content=["'][^"']{30,}["'][^>]+name=["']description["']/i.test(html), 'No meta description for search results.', 'Pas de description pour les résultats Google.');
  const mixed = page.https && /(src|href)=["']http:\/\/(?!www\.w3\.org)[^"']+\.(js|css|png|jpe?g|gif|webp)/i.test(html);
  add('mixed', 5, !mixed, 'Loads some files over insecure HTTP.', 'Certains fichiers sont chargés en HTTP non sécurisé.');
  // RGPD: a site with trackers should have a consent tool.
  const trackers = /googletagmanager|google-analytics|gtag\(|fbq\(|facebook\.net\/.*fbevents/i.test(html);
  const consent = /tarteaucitron|axeptio|cookiebot|didomi|onetrust|cookieyes|complianz|iubenda|cookie-law|cookie-notice|consent/i.test(html);
  add('consent', 0, !(trackers && !consent), 'Uses trackers without a visible cookie consent tool (RGPD risk).', 'Traceurs sans outil de consentement cookies visible (risque RGPD).', 2);
  const total = checks.reduce((s, c) => s + c.pts, 0);
  const got = checks.reduce((s, c) => s + (c.pass ? c.pts : 0), 0);
  return { score: Math.round((got / total) * 100), checks, findings };
}
