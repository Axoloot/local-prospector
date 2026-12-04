import { me } from './pitch.js';

// Public, password-free page a prospect can open from the email: their website audit, in French.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const LABELS = { type: 'Type de site', freshness: 'Mise à jour', lighthouse: 'Vitesse et référencement (Google Lighthouse)', modern: 'Standards actuels (mobile, sécurité)', vibe: 'Contenu original' };

function bar(score) {
  if (score == null) return '<div class="bar"><span style="width:0"></span></div>';
  const c = score >= 70 ? '#2b8a3e' : score >= 45 ? '#d9820b' : '#c92a2a';
  return `<div class="bar"><span style="width:${score}%;background:${c}"></span></div>`;
}

export function renderReport(lead) {
  const a = lead.audit?.status === 'done' ? lead.audit : null;
  const m = me();
  const hasSite = !!a?.url;
  const grade = hasSite ? a.grade : null;
  const findings = (a?.findings || []).filter((f) => f.fr).slice(0, 6);
  const lh = a?.criteria?.lighthouse?.lh;
  const benefits = [
    'Être trouvé sur Google quand un client cherche votre activité près de chez lui',
    'Un site rapide et lisible sur téléphone, avec vos horaires et un bouton pour appeler',
    'Vos vraies photos, vos avis clients et vos services, au même endroit',
    'Un site qui vous appartient, que vous pouvez mettre à jour facilement',
  ];
  const contact = [m.phone && `<a class="btn" href="tel:${esc(m.phone.replace(/\s/g, ''))}">Appeler ${esc(m.phone)}</a>`,
    m.portfolio && `<a class="btn ghost" href="${esc(m.portfolio)}" target="_blank" rel="noopener">Voir mes réalisations</a>`,
    m.email && `<a class="btn ghost" href="mailto:${esc(m.email)}?subject=${encodeURIComponent(`Audit ${lead.name}`)}">Écrire un e-mail</a>`].filter(Boolean).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Audit de présence en ligne · ${esc(lead.name)}</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--text:#1d2329;--muted:#67717c;--line:#e3e6ea;--accent:#2457d6}
@media (prefers-color-scheme:dark){:root{--bg:#111418;--card:#1a1f25;--text:#e6e9ed;--muted:#9aa4ae;--line:#2b323a;--accent:#6b93ff}}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text)}
main{max-width:760px;margin:0 auto;padding:32px 16px 64px}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px;margin:16px 0}
h1{font-size:28px;line-height:1.2;margin:4px 0 6px}h2{font-size:18px;margin:0 0 12px}.muted{color:var(--muted)}
.hero{display:flex;gap:18px;align-items:center}.grade{flex:none;width:84px;height:84px;border-radius:18px;display:grid;place-items:center;font-size:42px;font-weight:800;color:#fff}
.crit{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;align-items:center;margin:10px 0}.bar{height:10px;background:var(--line);border-radius:99px;overflow:hidden}.bar span{display:block;height:100%}
ul{padding-left:20px}li{margin:6px 0}.btn{display:inline-block;background:var(--accent);color:#fff;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:600;margin:6px 8px 0 0}
.btn.ghost{background:transparent;color:var(--text);border:1px solid var(--line)}@media(max-width:560px){.crit{grid-template-columns:1fr}.hero{flex-direction:column;align-items:flex-start}}
</style></head><body><main>
<div class="muted">Audit gratuit préparé par ${esc(m.name || 'votre développeur web')}${m.city ? `, ${esc(m.city)}` : ''}</div>
<h1>${esc(lead.name)}</h1>
<div class="card hero">
  <div class="grade" style="background:${!hasSite ? '#d9480f' : ({ A: '#2b8a3e', B: '#2b8a3e', C: '#d9820b', D: '#d9820b' }[grade] || '#c92a2a')}">${hasSite ? esc(grade) : '?'}</div>
  <div>${hasSite
    ? `<b>Note globale de votre site : ${esc(grade)}</b> (${a.quality ?? '–'}/100)<div class="muted">${esc(a.finalUrl || a.url)}</div>`
    : `<b>Nous n'avons pas trouvé de site internet pour votre activité.</b><div class="muted">${lead.social ? 'Vous avez une page sur les réseaux sociaux, mais elle ne remplace pas un site visible sur Google.' : "Vos futurs clients vous cherchent sur Google : aujourd'hui, ils trouvent vos concurrents."}</div>`}</div>
</div>
${hasSite && a.criteria ? `<div class="card"><h2>Le détail</h2>${Object.entries(LABELS).filter(([k]) => a.criteria[k]?.score != null).map(([k, l]) => `<div class="crit"><span>${l}</span>${bar(a.criteria[k].score)}</div>`).join('')}
${lh?.performance != null ? `<p class="muted">Sur mobile, Google mesure une performance de ${lh.performance}/100 et un référencement de ${lh.seo}/100.${lh.lcpMs ? ` Le contenu principal s'affiche après ${(lh.lcpMs / 1000).toFixed(1).replace('.', ',')} secondes.` : ''}</p>` : ''}</div>` : ''}
${findings.length && hasSite ? `<div class="card"><h2>Ce que nous avons remarqué</h2><ul>${findings.map((f) => `<li>${esc(f.fr)}</li>`).join('')}</ul></div>` : ''}
<div class="card"><h2>Ce qu'un site bien fait vous apporte</h2><ul>${benefits.map((b) => `<li>${b}</li>`).join('')}</ul></div>
<div class="card"><h2>On en parle ?</h2><p>Je vous propose un échange de 15 minutes, sans engagement, pour vous montrer ce que je ferais pour ${esc(lead.name)}.</p>${contact || '<p class="muted">Répondez simplement à mon message.</p>'}</div>
<p class="muted" style="font-size:13px">${[m.name, m.portfolio && `<a href="${esc(m.portfolio)}">${esc(m.portfolio.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>`, m.siret && `SIRET ${esc(m.siret)}`].filter(Boolean).join(' · ')}</p>
<p class="muted" style="font-size:13px">Audit réalisé à partir d'informations publiques${a?.finishedAt ? ` le ${new Date(a.finishedAt).toLocaleDateString('fr-FR')}` : ''}. Vous ne souhaitez plus être contacté ? Répondez « STOP » à mon message.</p>
</main></body></html>`;
}
