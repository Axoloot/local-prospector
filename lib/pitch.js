import { llmEnabled, llmPitch } from './llm.js';

// Builds a French call script for a lead. Uses Claude when configured, otherwise a template.
export function me() {
  return {
    name: process.env.MY_NAME || '',
    city: process.env.MY_CITY || '',
    pitchTitle: process.env.MY_TITLE || 'développeur web freelance',
    offer: process.env.MY_OFFER || '',
    phone: process.env.MY_PHONE || '',
    email: process.env.MY_EMAIL || '',
    portfolio: process.env.MY_PORTFOLIO || '',
    siret: process.env.MY_SIRET || '',
  };
}

// Email signature: name, title, phone, portfolio and SIRET (each only when set).
export function signature(m = me()) {
  return [
    m.name || '[Prénom Nom]',
    m.pitchTitle ? `${m.pitchTitle.charAt(0).toUpperCase()}${m.pitchTitle.slice(1)}${m.city ? ` à ${m.city}` : ''}` : '',
    m.phone,
    m.portfolio ? `Portfolio : ${m.portfolio}` : '',
    m.siret ? `SIRET : ${m.siret}` : '',
  ].filter(Boolean).join('\n');
}

const HOOK = {
  'no-website': "j'ai cherché votre activité en ligne et je n'ai pas trouvé de site internet",
  'social-only': "j'ai vu que vous êtes présents sur les réseaux sociaux, mais que vous n'avez pas de site internet à vous",
  broken: "j'ai voulu consulter votre site internet, mais il ne s'affiche pas correctement",
  'vibe-coded': "j'ai regardé votre site internet : il a l'air d'avoir été généré rapidement, et Google a du mal à le lire",
  outdated: "j'ai regardé votre site internet, et il commence à dater",
  weak: "j'ai regardé votre site internet, et j'ai repéré quelques points qui vous font sans doute perdre des clients",
  good: "j'ai regardé votre site internet, il est plutôt réussi, et j'ai noté deux ou trois améliorations possibles",
};

// French names for common OpenStreetMap categories, used in the spoken pitch.
const FR = {
  bakery: 'boulangerie', butcher: 'boucherie', florist: 'fleuriste', clothes: 'boutique de vêtements', shoes: 'magasin de chaussures',
  restaurant: 'restaurant', cafe: 'café', bar: 'bar', pub: 'pub', 'fast food': 'restauration rapide', 'ice cream': 'glacier',
  hairdresser: 'salon de coiffure', beauty: 'institut de beauté', massage: 'massage', tattoo: 'salon de tatouage',
  plumber: 'plomberie', electrician: 'électricité', carpenter: 'menuiserie', painter: 'peinture', builder: 'bâtiment',
  dentist: 'cabinet dentaire', doctors: 'cabinet médical', veterinary: 'clinique vétérinaire', physiotherapist: 'kinésithérapie',
  optician: 'optique', 'estate agent': 'agence immobilière', lawyer: "cabinet d'avocat", accountant: 'cabinet comptable',
  insurance: 'assurance', architect: "cabinet d'architecte", notary: 'étude notariale', hotel: 'hôtel', 'guest house': "chambres d'hôtes",
  'camp site': 'camping', 'fitness centre': 'salle de sport', 'car repair': 'garage', car: 'concession automobile', bicycle: 'magasin de vélos',
  'driving school': 'auto-école', 'car wash': 'station de lavage', jewelry: 'bijouterie', books: 'librairie', gift: 'boutique de cadeaux',
  deli: 'épicerie fine', wine: 'cave à vins', cheese: 'fromagerie', chocolate: 'chocolaterie', pastry: 'pâtisserie', pet: 'animalerie',
  'travel agency': 'agence de voyage', 'dry cleaning': 'pressing', laundry: 'laverie', 'funeral directors': 'pompes funèbres',
};
import { NAF_FR } from './sources/sirene.js';
const KNOWN_FR = new Set([...Object.values(FR), ...Object.values(NAF_FR)]);
export const frCategory = (c = '') => FR[c.toLowerCase()] || (KNOWN_FR.has(c) ? c : null);

const MASC = ['garage', 'cabinet', 'salon', 'restaurant', 'café', 'bar', 'pub', 'magasin', 'hôtel', 'glacier', 'institut', 'camping', 'pressing', 'fleuriste', 'massage'];
// "d'une boulangerie", "d'un garage", or "de votre activité".
export function clientsOf(category) {
  const fr = frCategory(category);
  if (!fr) return 'de votre activité';
  if (fr.endsWith('ie') && !MASC.some((w) => fr.startsWith(w)) || fr.startsWith('agence') || fr.startsWith('boutique') || fr.startsWith('clinique') || fr.startsWith('salle') || fr.startsWith('auto-école') || fr.startsWith('station') || fr.startsWith('cave') || fr.startsWith('assurance') || fr.startsWith('optique') || fr.startsWith('étude') || fr.startsWith('concession') || fr.startsWith('laverie') || fr.startsWith('restauration') || fr.startsWith('épicerie') || fr.startsWith('animalerie') || fr.startsWith('kiné') || fr.startsWith('peinture') || fr.startsWith('électricité')) return `d'une ${fr}`;
  return `d'un ${fr}`;
}

const BENEFIT = {
  type: 'un site professionnel inspire plus confiance aux nouveaux clients',
  freshness: 'des horaires et des infos à jour évitent les appels perdus et les clients déçus',
  lighthouse: 'un site rapide sur mobile garde les visiteurs et remonte mieux sur Google',
  modern: 'la majorité des visites se font sur téléphone, et Google favorise les sites sécurisés et adaptés au mobile',
  vibe: 'un site avec vos vraies photos et vos vrais textes se distingue et se référence mieux',
};

export function templatePitch({ lead, audit }) {
  const m = me();
  const who = m.name ? `${m.name}, ${m.pitchTitle}${m.city ? ` à ${m.city}` : ''}` : `[Prénom], ${m.pitchTitle}${m.city ? ` à ${m.city}` : ''}`;
  const type = audit?.leadType || (lead.website ? 'weak' : 'no-website');
  const top = (audit?.findings || []).filter((f) => f.c !== 'type' || type !== 'no-website').slice(0, 3);
  const firstFinding = top[0]?.fr ? ` Par exemple : ${top[0].fr.charAt(0).toLowerCase()}${top[0].fr.slice(1)}` : '';
  const congrats = audit?.newBusiness ? " Et félicitations pour l'ouverture, j'ai vu que l'activité est toute récente." : '';
  const opener = `Bonjour, ${who}. Je vous appelle parce que ${HOOK[type] || HOOK.weak}.${congrats}${firstFinding} ` +
    `Aujourd'hui, la plupart des clients ${clientsOf(lead.category)} vous cherchent d'abord sur Google et sur leur téléphone. ` +
    `Est-ce que c'est un sujet auquel vous avez déjà pensé ?`;
  const keyPoints = top.length
    ? top.map((f) => `${f.fr} Pourquoi c'est important : ${BENEFIT[f.c] || 'chaque détail compte pour être choisi plutôt qu\'un concurrent'}.`)
    : ['Un site clair sur mobile, avec vos horaires, vos photos et un bouton pour appeler.', 'Être trouvé sur Google quand on cherche votre activité dans le quartier.', "Un site qui vous appartient, que vous pouvez modifier vous-même."];
  return {
    source: 'template',
    opener,
    keyPoints,
    objections: [
      { objection: "J'ai déjà un site.", answer: "Bien sûr, je l'ai regardé. Je vous propose juste de vous montrer en 15 minutes ce que je changerais, et vous jugez si ça vaut le coup." },
      { objection: "Je n'ai pas le budget.", answer: "Je comprends. On peut partir d'une version simple, à prix fixe, et un seul nouveau client par mois suffit souvent à la rembourser." },
      { objection: 'Envoyez-moi un mail.', answer: "Avec plaisir. Je vous envoie le petit audit de votre site aujourd'hui. Quelle est la meilleure adresse ?" },
      { objection: "Je n'ai pas le temps.", answer: "Justement, je m'occupe de tout. Il me faut 30 minutes de votre temps au total. Quel moment de la semaine est le plus calme pour vous ?" },
      { objection: "C'est mon neveu qui s'en occupe.", answer: "Très bien. Je peux lui envoyer mes remarques directement, ça lui fera gagner du temps." },
    ],
    voicemail: `Bonjour, ${who}. J'ai regardé la présence en ligne de ${lead.name} et j'ai quelques idées simples pour vous amener plus de clients. Je vous rappelle demain, ou rappelez-moi${m.phone ? ` au ${m.phone}` : ''}. Bonne journée !`,
    email: {
      subject: `${lead.name} : quelques idées pour votre site internet`,
      body: `Bonjour,\n\nJe suis ${who}. ${HOOK[type] ? HOOK[type].charAt(0).toUpperCase() + HOOK[type].slice(1) : ''}.\n\n` +
        (top.length ? `Ce que j'ai remarqué :\n${top.map((f) => `- ${f.fr}`).join('\n')}\n\n` : '') +
        `Auriez-vous 15 minutes cette semaine pour que je vous montre ce que je propose ?\n\nBien cordialement,\n${signature(m)}\n\n` +
        `Si vous ne souhaitez plus recevoir de message de ma part, répondez simplement « STOP ».`,
    },
  };
}

export async function buildPitch({ lead, audit }) {
  if (llmEnabled()) {
    try {
      return { source: 'claude', ...(await llmPitch({ lead, audit, me: me() })) };
    } catch (e) {
      console.warn('[pitch] Claude failed, using template:', e.message);
    }
  }
  return templatePitch({ lead, audit });
}
