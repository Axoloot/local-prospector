// Criterion 5: does the site look "vibe coded" (quickly generated with an AI builder)?
const FREE_HOSTS = /\.(lovable\.app|vercel\.app|netlify\.app|pages\.dev|onrender\.com|replit\.app|repl\.co|bolt\.host|web\.app|firebaseapp\.com|github\.io|glitch\.me|surge\.sh|base44\.app|framer\.website|webflow\.io)$/i;
const PLACEHOLDER = /(lorem ipsum|your company|votre entreprise ici|example@|123 main st|\(555\)|01 23 45 67 89|john doe|jane doe|acme)/i;
const AI_COPY = [
  /elevate your/i, /unlock the (power|potential)/i, /seamless(ly)?/i, /cutting-edge/i, /in today's fast-paced/i,
  /transform(ez)? votre/i, /à la pointe de/i, /une expérience (unique|inoubliable|inégalée)/i, /sublim(er|ez)/i,
  /l'excellence (au service|à votre)/i, /passion et (savoir-faire|expertise)/i, /votre partenaire de confiance/i,
  /n'attendez plus/i, /plongez dans/i, /découvrez l'art/i,
];
const SHADCN = /data-radix-|lucide|class="[^"]*\b(bg-gradient-to-[a-z]+|backdrop-blur|rounded-2xl|tracking-tight)\b/i;
const EMOJI = /\p{Extended_Pictographic}/gu;

export function vibeSignals({ page, text, tech }) {
  const html = page.html || '';
  const signals = [];
  let p = 0;
  const host = (() => { try { return new URL(page.finalUrl).host; } catch { return ''; } })();
  if (FREE_HOSTS.test(host)) { p += 0.35; signals.push({ en: `Hosted on a free subdomain (${host}).`, fr: `Hébergé sur un sous-domaine gratuit (${host}).` }); }
  if (tech.found.some((t) => t.kind === 'ai')) { p += 0.5; signals.push({ en: 'AI builder fingerprint found in the code.', fr: "Empreinte d'un outil de génération IA dans le code." }); }
  if (text.length < 250 && /<div id=["'](root|app)["']><\/div>/i.test(html)) {
    p += 0.2; signals.push({ en: 'Empty HTML until JavaScript runs: Google sees almost nothing.', fr: 'Page vide sans JavaScript : Google ne voit presque rien.' });
  }
  if (PLACEHOLDER.test(text)) { p += 0.25; signals.push({ en: 'Placeholder text left on the page.', fr: 'Texte de démonstration resté sur la page.' }); }
  const copyHits = AI_COPY.filter((re) => re.test(text)).length;
  if (copyHits) { p += Math.min(0.3, copyHits * 0.1); signals.push({ en: `${copyHits} generic AI-style marketing phrase(s).`, fr: `${copyHits} formule(s) marketing génériques typiques de l'IA.` }); }
  if (SHADCN.test(html) && /tailwind|--tw-|class="[^"]*\b(px|py|text|bg)-/i.test(html)) { p += 0.1; signals.push({ en: 'Stock Tailwind / shadcn look.', fr: 'Design Tailwind/shadcn standard.' }); }
  const headings = (html.match(/<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>/gi) || []).join(' ');
  if ((headings.match(EMOJI) || []).length >= 3) { p += 0.1; signals.push({ en: 'Emoji in many headings.', fr: 'Émojis dans de nombreux titres.' }); }
  return { probability: Math.min(1, Number(p.toFixed(2))), signals };
}

export function gradeVibe(input, llm = null) {
  const { probability, signals } = vibeSignals(input);
  let prob = probability;
  if (llm && typeof llm.probability === 'number') prob = Math.min(1, (prob + llm.probability) / 2 + (llm.vibeCoded ? 0.1 : 0));
  const verdict = prob >= 0.5 ? 'likely' : prob >= 0.25 ? 'possible' : 'unlikely';
  const findings = [];
  if (verdict !== 'unlikely') {
    findings.push({ c: 'vibe', sev: verdict === 'likely' ? 2 : 1, en: `Looks ${verdict === 'likely' ? '' : 'possibly '}AI-generated / vibe coded: ${signals.map((s) => s.en).join(' ')}`, fr: `Le site semble ${verdict === 'likely' ? '' : 'peut-être '}généré par IA : ${signals.map((s) => s.fr).join(' ')}` });
  }
  return { score: Math.round(100 - prob * 100), probability: prob, verdict, signals, llm, findings };
}
