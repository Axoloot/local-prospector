import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

// Optional Claude features. Enabled when ANTHROPIC_API_KEY is set.
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';
let client = null;

export function llmEnabled() {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

const VibeSchema = z.object({
  vibeCoded: z.boolean(),
  probability: z.number(),
  reason: z.string(),
});

// Second opinion on "vibe coded" from the page text. Off unless LLM_VIBE_CHECK=1 (costs a little per site).
export async function llmVibeCheck({ url, title, text }) {
  if (!llmEnabled() || !process.env.LLM_VIBE_CHECK) return null;
  try {
    const res = await getClient().messages.parse({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: 'low', format: zodOutputFormat(VibeSchema) },
      system: 'You assess small-business websites for a web designer. Judge whether the site looks quickly generated with an AI site builder or "vibe coded" (generic AI marketing copy, placeholder content, template structure with no real business details). Answer in English. probability is between 0 and 1.',
      messages: [{ role: 'user', content: `URL: ${url}\nTitle: ${title}\n\nVisible text (first 6000 characters):\n${text.slice(0, 6000)}` }],
    });
    if (res.stop_reason === 'refusal' || !res.parsed_output) return null;
    return res.parsed_output;
  } catch (e) {
    console.warn('[llm] vibe check failed:', e.message);
    return null;
  }
}

const PitchSchema = z.object({
  opener: z.string(),
  keyPoints: z.array(z.string()),
  objections: z.array(z.object({ objection: z.string(), answer: z.string() })),
  voicemail: z.string(),
  email: z.object({ subject: z.string(), body: z.string() }),
});

export async function llmPitch({ lead, audit, me }) {
  const findings = (audit?.findings || []).slice(0, 5).map((f) => `- ${f.fr}`).join('\n') || '- (pas de constat)';
  const prompt = `Prospect :
- Nom : ${lead.name}
- Activité : ${lead.category}
- Ville : ${[lead.postcode, lead.city].filter(Boolean).join(' ') || 'inconnue'}
- Site : ${audit?.url || 'aucun'}${lead.social ? `\n- Page réseau social : ${lead.social}` : ''}
- Type de prospect : ${audit?.leadType || 'inconnu'}
- Note qualité du site : ${audit?.grade || '—'}${audit?.newBusiness ? `\n- Entreprise créée récemment (${lead.createdOn})` : ''}${audit?.guessedWebsite ? '\n- Site trouvé par recherche (non listé sur les annuaires)' : ''}

Constats de l'audit :
${findings}

Moi : ${me.name || '[Prénom]'}, ${me.pitchTitle || 'développeur web freelance'} basé à ${me.city || '[ville]'}.${me.offer ? `\nMon offre : ${me.offer}` : ''}`;
  const res = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: 'medium', format: zodOutputFormat(PitchSchema) },
    system: `Tu aides un développeur web freelance à préparer un appel de prospection auprès d'un commerce ou d'une entreprise locale en France.
Écris en français, vouvoiement, ton simple, chaleureux et direct, sans jargon ni superlatifs.
- opener : ce qu'il dit au téléphone dans les 30 premières secondes. Il se présente, cite UN problème concret et vérifiable tiré de l'audit (ou l'absence de site), puis pose une question ouverte. 60 à 90 mots.
- keyPoints : 3 arguments courts liés aux constats, chacun avec le bénéfice pour l'activité (clients, réservations, appels).
- objections : réponses aux objections « j'ai déjà un site », « pas le budget », « envoyez-moi un mail », « je n'ai pas le temps », « mon neveu s'en occupe ».
- voicemail : message vocal de 20 secondes maximum.
- email : e-mail de suivi court avec le constat principal, une proposition de rendez-vous de 15 minutes, et une dernière ligne permettant de ne plus être contacté.
N'invente aucun chiffre ni fait absent des constats.
Ne dis jamais que l'audit ou le message est automatique, généré ou réalisé par une IA : c'est le travail du développeur.`,
    messages: [{ role: 'user', content: prompt }],
  });
  if (res.stop_reason === 'refusal' || !res.parsed_output) throw new Error('No pitch returned');
  return res.parsed_output;
}
