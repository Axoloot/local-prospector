import { slug } from './merge.js';

// National chains, franchises and big groups: they have a head-office website and a marketing
// department, so they are not prospects for a freelance web developer.
const PHRASES = `celio|jules|brice|bonobo|kiabi|camaieu|promod|etam|undiz|jennyfer|pimkie|bershka|zara|h&m|mango|primark|uniqlo|c&a|kiko|
la halle|gemo|eram|minelli|besson chaussures|san marina|foot locker|courir|jd sports|go sport|intersport|decathlon|sport 2000|
sephora|yves rocher|nocibe|marionnaud|l'occitane|lush|rituals|the body shop|douglas|
afflelou|alain afflelou|optic 2000|krys|atol|grand optical|generale d'optique|optical center|lissac|audika|amplifon|
axa|mma|maaf|macif|maif|groupama|allianz|generali|matmut|gan assurances|swiss life|aviva|harmonie mutuelle|mgen|
credit agricole|bnp paribas|societe generale|lcl|caisse d'epargne|banque populaire|cic|credit mutuel|hsbc|la banque postale|
la poste|orange|sfr|bouygues telecom|
carrefour|carrefour market|carrefour city|carrefour express|carrefour contact|leclerc|e.leclerc|centre leclerc|bureau de poste|intermarche|auchan|lidl|aldi|monoprix|franprix|casino|petit casino|picard|super u|hyper u|u express|
systeme u|netto|leader price|spar|vival|proxi|coccinelle|cora|match|biocoop|naturalia|la vie claire|grand frais|
mcdonald's|mcdonalds|burger king|kfc|quick|subway|domino's|dominos pizza|pizza hut|starbucks|brioche doree|la mie caline|
marie blachere|o'tacos|five guys|del arte|buffalo grill|courtepaille|hippopotamus|flunch|poivre rouge|columbus cafe|pomme de pain|
darty|fnac|boulanger|cultura|conforama|ikea|maisons du monde|gifi|la foir'fouille|action|normal|hema|flying tiger|king jouet|
joueclub|la grande recre|cash converters|easy cash|nicolas|v and b|cavavin|histoire d'or|marc orian|pandora|swarovski|claire's|
jeff de bruges|leonidas|speedy|norauto|midas|feu vert|point s|euromaster|vulco|
century 21|orpi|laforet|guy hoquet|era immobilier|foncia|nestenn|stephane plaza|square habitat|
ibis|ibis budget|ibis styles|novotel|mercure|campanile|kyriad|b&b hotel|premiere classe|best western|
basic-fit|basic fit|fitness park|keep cool|l'orange bleue|neoness|
franck provost|jean louis david|dessange|saint algue|tchip|camille albane|
leroy merlin|castorama|brico depot|bricomarche|mr bricolage|weldom|point p|
totalenergies|esso|shell|avia|pharmacie lafayette`.split('|').map((s) => slug(s.trim())).filter(Boolean);

// Chain names that are also everyday words or first names only count when they are the whole name.
const STRICT = new Set(['action', 'normal', 'match', 'quick', 'orange', 'casino', 'shell', 'mango', 'lush', 'mercure', 'spar', 'avia',
  'cora', 'douglas', 'nicolas', 'eram', 'atol', 'kiko', 'jules', 'brice', 'boulanger', 'proxi', 'vival', 'point s', 'etam', 'hema',
  'ibis', 'courir', 'la poste', 'carrefour', 'picard', 'leclerc', 'casino', 'mercure', 'lissac', 'speedy', 'cultura', 'midas', 'era immobilier', 'normal', 'gemo', 'darty', 'fnac'].map(slug));
const LOOSE = [...new Set(PHRASES)].filter((p) => !STRICT.has(p));

const RE = new RegExp(`(^| )(${LOOSE.sort((a, b) => b.length - a.length).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})( |$)`);

export function knownChain(name = '') {
  const n = slug(name);
  if (!n) return null;
  if (STRICT.has(n)) return n;
  const m = n.match(RE);
  return m ? m[2] : null;
}

// Returns a short reason when the business is a chain or big group, else null.
export function chainOf(lead) {
  if (lead.chain) return lead.chain;
  if (lead.brand) return `Brand: ${lead.brand}`;
  const k = knownChain(lead.name) || knownChain(lead.legalName);
  if (k) return `Known chain (${k})`;
  if (lead.companySize && ['GE', 'ETI'].includes(lead.companySize)) return lead.companySize === 'GE' ? 'Large company' : 'Mid-size group';
  if (lead.establishments >= 10) return `${lead.establishments} establishments`;
  return null;
}
