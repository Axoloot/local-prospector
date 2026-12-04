import { templatePitch, me } from './pitch.js';

// Messages the user sends themselves (mail app, Outlook.com or phone). Nothing is sent automatically.
export function buildOutreach({ lead, shareUrl }) {
  const pitch = lead.pitch || templatePitch({ lead, audit: lead.audit?.status === 'done' ? lead.audit : null });
  const m = me();
  const to = lead.email || lead.audit?.contacts?.emails?.[0] || '';
  const phone = lead.phone || lead.audit?.contacts?.phones?.[0] || '';
  let body = pitch.email.body;
  if (shareUrl) {
    const line = `J'ai préparé un petit audit gratuit de votre présence en ligne : ${shareUrl}`;
    body = body.includes('Auriez-vous') ? body.replace('Auriez-vous', `${line}\n\nAuriez-vous`) : `${body}\n\n${line}`;
  }
  const top = lead.audit?.findings?.find((f) => f.sev >= 2)?.fr;
  const sms = [
    `Bonjour, ${m.name || '[Prénom]'}, ${m.pitchTitle || 'développeur web'}${m.city ? ` à ${m.city}` : ''}.`,
    lead.audit?.url
      ? `J'ai regardé le site de ${lead.name}${top ? ` : ${top.charAt(0).toLowerCase()}${top.slice(1).replace(/\.$/, '')}` : ''}.`
      : `${lead.name} n'a pas de site internet, je peux vous en créer un simple et efficace.`,
    shareUrl ? `Audit gratuit : ${shareUrl}` : '',
    'Je peux vous rappeler ? STOP pour ne plus être contacté.',
  ].filter(Boolean).join(' ');
  return {
    email: { to, subject: pitch.email.subject, body },
    sms: { to: phone, body: sms },
  };
}
