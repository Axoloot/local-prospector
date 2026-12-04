import { templatePitch, me, signature } from './pitch.js';
import { LABELS } from './report.js';

// Messages the user sends themselves (mail app, Outlook.com or phone). Nothing is sent without them.
// The email carries a short audit summary (plain text), and an HTML version with the audit card image.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SHORT = { type: 'Type de site', freshness: 'Mise à jour', lighthouse: 'Vitesse et référencement Google', modern: 'Mobile et sécurité', vibe: 'Contenu original' };
const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);

// Audit summary lines, in French, for the email body.
export function auditSummary(lead) {
  const a = lead.audit?.status === 'done' ? lead.audit : null;
  if (!a?.url) {
    return {
      title: `Ce que j'ai constaté pour ${lead.name}`,
      lines: [
        "Je n'ai pas trouvé de site internet pour votre activité.",
        lead.social ? "Vous avez une page sur les réseaux sociaux, mais elle n'apparaît pas comme un site dans Google." : "Vos futurs clients vous cherchent sur Google : aujourd'hui, ils trouvent surtout vos concurrents.",
      ],
      points: [],
    };
  }
  const crit = Object.keys(LABELS).filter((k) => a.criteria?.[k]?.score != null).map((k) => `${SHORT[k]} : ${a.criteria[k].score}/100`);
  const lh = a.criteria?.lighthouse?.lh;
  return {
    title: `L'audit de votre site en bref`,
    lines: [
      `Note globale : ${a.grade} (${a.quality ?? '–'}/100)`,
      ...crit,
      ...(lh?.lcpMs ? [`Sur mobile, le contenu principal s'affiche après ${(lh.lcpMs / 1000).toFixed(1).replace('.', ',')} secondes.`] : []),
    ],
    points: (a.findings || []).filter((f) => f.fr && f.sev >= 1).slice(0, 3).map((f) => f.fr),
  };
}

export function buildEmail({ lead, shareUrl, cardUrl }) {
  const m = me();
  const pitch = lead.pitch || templatePitch({ lead, audit: lead.audit?.status === 'done' ? lead.audit : null });
  const sum = auditSummary(lead);
  const intro = `Je suis ${m.name || '[Prénom]'}, ${m.pitchTitle}${m.city ? ` à ${m.city}` : ''}. ` +
    (lead.audit?.url ? `J'ai pris le temps de regarder le site de ${lead.name} et je vous partage ce que j'ai relevé.` : `J'ai cherché ${lead.name} en ligne et je vous partage ce que j'ai relevé.`);
  const ask = 'Auriez-vous 15 minutes cette semaine pour que je vous montre ce que je ferais concrètement ?';
  const stop = 'Si vous ne souhaitez plus recevoir de message de ma part, répondez simplement « STOP ».';
  const sig = signature(m);
  const text = [
    'Bonjour,', intro,
    `${sum.title} :\n${sum.lines.map((l) => `- ${l}`).join('\n')}`,
    sum.points.length ? `Les points à améliorer en priorité :\n${sum.points.map((p) => `- ${p}`).join('\n')}` : '',
    shareUrl ? `Le détail complet : ${shareUrl}` : '',
    m.portfolio ? `Vous pouvez voir mes réalisations ici : ${m.portfolio}` : '',
    ask, `Bien cordialement,\n${sig}`, stop,
  ].filter(Boolean).join('\n\n');

  const p = (s) => `<p style="margin:0 0 14px">${s}</p>`;
  const ul = (items) => `<ul style="margin:0 0 14px;padding-left:20px">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1d2329">` +
    p('Bonjour,') + p(esc(intro)) +
    (cardUrl ? `<p style="margin:0 0 14px"><a href="${esc(shareUrl || cardUrl)}"><img src="${esc(cardUrl)}" alt="Audit de ${esc(lead.name)}" width="560" style="max-width:100%;border:1px solid #e3e6ea;border-radius:10px"></a></p>` : '') +
    p(`<b>${esc(sum.title)}</b>`) + ul(sum.lines) +
    (sum.points.length ? p('<b>Les points à améliorer en priorité</b>') + ul(sum.points) : '') +
    (shareUrl ? p(`Le détail complet : <a href="${esc(shareUrl)}">${esc(shareUrl)}</a>`) : '') +
    (m.portfolio ? p(`Mes réalisations : <a href="${esc(m.portfolio)}">${esc(m.portfolio)}</a>`) : '') +
    p(esc(ask)) + p(`Bien cordialement,<br>${sig.split('\n').map(esc).join('<br>')}`) +
    `<p style="margin:0;color:#67717c;font-size:12px">${esc(stop)}</p></div>`;

  return { subject: pitch.email?.subject || `${lead.name} : quelques idées pour votre site internet`, text, html };
}

export function buildOutreach({ lead, shareUrl, cardUrl }) {
  const m = me();
  const to = lead.email || lead.audit?.contacts?.emails?.[0] || '';
  const phone = lead.phone || lead.audit?.contacts?.phones?.[0] || '';
  const mail = buildEmail({ lead, shareUrl, cardUrl });
  const top = lead.audit?.findings?.find((f) => f.sev >= 2)?.fr;
  const sms = [
    `Bonjour, ${m.name || '[Prénom]'}, ${m.pitchTitle || 'développeur web'}${m.city ? ` à ${m.city}` : ''}.`,
    lead.audit?.url
      ? `J'ai regardé le site de ${lead.name}${top ? ` : ${lc(top).replace(/\.$/, '')}` : ''}.`
      : `${lead.name} n'a pas de site internet, je peux vous en créer un simple et efficace.`,
    shareUrl ? `Audit gratuit : ${shareUrl}` : '',
    m.portfolio ? `Mes réalisations : ${m.portfolio}` : '',
    'Je peux vous rappeler ? STOP pour ne plus être contacté.',
  ].filter(Boolean).join(' ');
  return {
    email: { to, subject: mail.subject, body: mail.text, html: mail.html },
    sms: { to: phone, body: sms },
  };
}
