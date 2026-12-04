import { getJSON } from '../http.js';

// Criterion 3: Google Lighthouse via the free PageSpeed Insights API (mobile).
// Without PAGESPEED_API_KEY Google rate-limits hard; a free key allows 25,000 checks a day.
export async function runLighthouse(url) {
  if (process.env.PAGESPEED_DISABLED) return { skipped: true, reason: 'disabled' };
  const params = new URLSearchParams({ url, strategy: 'mobile', locale: 'fr' });
  for (const c of ['performance', 'seo', 'accessibility', 'best-practices']) params.append('category', c);
  if (process.env.PAGESPEED_API_KEY) params.set('key', process.env.PAGESPEED_API_KEY);
  let data;
  try {
    data = await getJSON(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params}`, {}, 120000);
  } catch (e) {
    return { error: e.status === 429 ? 'PageSpeed quota reached (add a free PAGESPEED_API_KEY)' : e.message };
  }
  const lr = data.lighthouseResult;
  if (!lr) return { error: 'No Lighthouse result' };
  const cat = (k) => (lr.categories?.[k]?.score != null ? Math.round(lr.categories[k].score * 100) : null);
  const a = lr.audits || {};
  const num = (k) => a[k]?.numericValue ?? null;
  const failing = Object.values(a)
    .filter((x) => x.score != null && x.score < 0.5 && x.details?.type === 'opportunity')
    .sort((x, y) => (y.details?.overallSavingsMs || 0) - (x.details?.overallSavingsMs || 0))
    .slice(0, 5)
    .map((x) => x.title);
  return {
    performance: cat('performance'),
    seo: cat('seo'),
    accessibility: cat('accessibility'),
    bestPractices: cat('best-practices'),
    lcpMs: num('largest-contentful-paint'),
    cls: num('cumulative-layout-shift'),
    pageWeightKb: num('total-byte-weight') ? Math.round(num('total-byte-weight') / 1024) : null,
    opportunities: failing,
  };
}

export function gradeLighthouse(lh) {
  if (!lh || lh.skipped || lh.error) return { score: null, lh, findings: [] };
  const parts = [lh.performance, lh.seo, lh.accessibility, lh.bestPractices].filter((v) => v != null);
  // Performance counts double: it is what visitors feel.
  const score = Math.round(((lh.performance ?? 0) * 2 + (lh.seo ?? 0) + (lh.accessibility ?? 0) + (lh.bestPractices ?? 0)) / (parts.length + 1));
  const findings = [];
  if (lh.performance != null && lh.performance < 50) findings.push({ c: 'lighthouse', sev: 3, en: `Very slow on mobile (performance ${lh.performance}/100${lh.lcpMs ? `, main content shows after ${(lh.lcpMs / 1000).toFixed(1)} s` : ''}).`, fr: `Très lent sur mobile (performance ${lh.performance}/100${lh.lcpMs ? `, contenu principal affiché après ${(lh.lcpMs / 1000).toFixed(1).replace('.', ',')} s` : ''}).` });
  else if (lh.performance != null && lh.performance < 75) findings.push({ c: 'lighthouse', sev: 2, en: `Slow on mobile (performance ${lh.performance}/100).`, fr: `Lent sur mobile (performance ${lh.performance}/100).` });
  if (lh.seo != null && lh.seo < 80) findings.push({ c: 'lighthouse', sev: 2, en: `Weak Google SEO basics (SEO ${lh.seo}/100).`, fr: `Bases du référencement Google faibles (SEO ${lh.seo}/100).` });
  if (lh.accessibility != null && lh.accessibility < 70) findings.push({ c: 'lighthouse', sev: 1, en: `Poor accessibility (${lh.accessibility}/100).`, fr: `Accessibilité insuffisante (${lh.accessibility}/100).` });
  if (lh.pageWeightKb && lh.pageWeightKb > 5000) findings.push({ c: 'lighthouse', sev: 1, en: `Heavy page (${(lh.pageWeightKb / 1024).toFixed(1)} MB).`, fr: `Page très lourde (${(lh.pageWeightKb / 1024).toFixed(1).replace('.', ',')} Mo).` });
  return { score, lh, findings };
}
