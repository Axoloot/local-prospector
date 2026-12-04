import nodemailer from 'nodemailer';
import { me } from './pitch.js';

// Sends one email the user reviewed and clicked "Send" for. Never called automatically.
// Defaults match an OVH MX Plan mailbox (ssl0.ovh.net, port 465, SSL).
export function smtpConfig() {
  const user = process.env.SMTP_USER || process.env.MY_EMAIL;
  if (!process.env.SMTP_PASSWORD || !user) return null;
  const port = Number(process.env.SMTP_PORT || 465);
  return {
    host: process.env.SMTP_HOST || 'ssl0.ovh.net',
    port,
    secure: port === 465,
    auth: { user, pass: process.env.SMTP_PASSWORD },
    from: process.env.SMTP_FROM || process.env.MY_EMAIL || user,
  };
}

let transport = null;
export function setTransportForTests(t) { transport = t; }

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i;

export async function sendEmail({ to, subject, body, html }) {
  const cfg = smtpConfig();
  if (!cfg && !transport) throw Object.assign(new Error('Email sending is not set up (SMTP_PASSWORD missing)'), { status: 400 });
  if (!EMAIL_RE.test(to || '')) throw Object.assign(new Error('Invalid recipient address'), { status: 400 });
  if (!subject?.trim() || !body?.trim()) throw Object.assign(new Error('Subject and message are required'), { status: 400 });
  transport ||= nodemailer.createTransport({ host: cfg.host, port: cfg.port, secure: cfg.secure, auth: cfg.auth });
  const from = cfg?.from || 'test@example.org';
  const name = me().name;
  const info = await transport.sendMail({
    from: name ? { name, address: from } : from,
    replyTo: from,
    to,
    bcc: process.env.SMTP_BCC_SELF === '0' ? undefined : from, // a copy in your own inbox, since SMTP doesn't fill "Sent"
    subject: subject.slice(0, 200),
    text: body.slice(0, 10000),
    ...(html ? { html } : {}),
    headers: { 'List-Unsubscribe': `<mailto:${from}?subject=STOP>` },
  });
  return { messageId: info.messageId, from };
}
