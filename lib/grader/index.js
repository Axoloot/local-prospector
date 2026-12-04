import { fetchPage, normalizeUrl, visibleText, pageTitle } from './fetchPage.js';
import { detectTech, gradeType } from './detect.js';
import { gradeFreshness } from './freshness.js';
import { gradeModern } from './modern.js';
import { gradeVibe } from './vibe.js';
import { runLighthouse, gradeLighthouse } from './lighthouse.js';
import { combine, letter, leadFor, isNewBusiness } from './score.js';
import { guessWebsite } from './guess.js';
import { findContacts } from './contacts.js';
import { chainOf } from '../chains.js';
import { llmVibeCheck } from '../llm.js';

// Full audit of one business. Never throws: errors are reported in the result.
export async function auditBusiness(lead) {
  const startedAt = new Date().toISOString();
  const chain = chainOf(lead);
  if (chain) {
    // Not a prospect: skip the site checks (and the PageSpeed quota).
    return {
      status: 'done', startedAt, finishedAt: startedAt, url: normalizeUrl(lead.website), quality: null, grade: '—',
      leadType: 'chain', leadScore: 0, chain, criteria: {},
      findings: [{ c: 'type', sev: 0, en: `Chain or large group (${chain}): its website is run by head office.`, fr: 'Enseigne nationale ou grand groupe.' }],
    };
  }
  let url = normalizeUrl(lead.website);
  let guessedWebsite = null;
  if (!url) {
    guessedWebsite = await guessWebsite(lead);
    url = normalizeUrl(guessedWebsite);
  }
  const extra = { guessedWebsite, newBusiness: isNewBusiness(lead.createdOn) };
  const r = url ? await auditUrl(lead, url, startedAt) : noWebsite(lead, startedAt);
  return { ...r, ...extra };
}

function noWebsite(lead, startedAt) {
  {
    const lf = leadFor({ hasWebsite: false, hasSocial: !!lead.social, createdOn: lead.createdOn });
    const findings = [lead.social
      ? { c: 'type', sev: 3, en: 'No website: only a social media or directory page.', fr: 'Pas de site web : seulement une page réseau social ou annuaire.' }
      : { c: 'type', sev: 3, en: 'No website found.', fr: 'Aucun site web trouvé.' }];
    return { status: 'done', startedAt, finishedAt: new Date().toISOString(), url: null, quality: null, grade: lead.social ? 'S' : '—', ...lf, criteria: {}, findings };
  }
}

async function auditUrl(lead, url, startedAt) {

  const page = await fetchPage(url);
  const html = page.html || '';
  const text = visibleText(html);
  const tech = detectTech(html, page.headers, page.finalUrl || url);
  const type = gradeType({ page, tech, text });

  if (['dead', 'parked'].includes(type.kind)) {
    const lf = leadFor({ hasWebsite: true, kind: type.kind, createdOn: lead.createdOn });
    return { status: 'done', startedAt, finishedAt: new Date().toISOString(), url, finalUrl: page.finalUrl, title: pageTitle(html), quality: type.score, grade: 'F', ...lf, criteria: { type }, tech, findings: type.findings };
  }

  const [freshness, lhRaw, llm, contacts] = await Promise.all([
    gradeFreshness({ page, tech }),
    runLighthouse(page.finalUrl || url),
    llmVibeCheck({ url: page.finalUrl, title: pageTitle(html), text }),
    findContacts(html, page.finalUrl || url),
  ]);
  const modern = gradeModern({ page });
  const vibe = gradeVibe({ page, text, tech }, llm);
  const lighthouse = gradeLighthouse(lhRaw);
  const criteria = { type, freshness, lighthouse, modern, vibe };
  const quality = combine(criteria);
  const lf = leadFor({ hasWebsite: true, kind: type.kind, quality, vibeVerdict: vibe.verdict, createdOn: lead.createdOn });
  const findings = Object.values(criteria).flatMap((c) => c.findings || []).sort((a, b) => b.sev - a.sev);
  return {
    status: 'done', startedAt, finishedAt: new Date().toISOString(),
    url, finalUrl: page.finalUrl, title: pageTitle(html), loadMs: page.ms,
    quality, grade: letter(quality), ...lf, criteria, tech, findings, contacts,
    lighthouseNote: lhRaw.error || (lhRaw.skipped ? 'Lighthouse skipped' : null),
  };
}
