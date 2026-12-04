// Combine the five criteria into a quality grade (A-F) and a lead score (0-100, higher = better prospect).
export const WEIGHTS = { type: 25, freshness: 20, lighthouse: 25, modern: 15, vibe: 15 };

export function letter(score) {
  if (score == null) return '?';
  return score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : score >= 40 ? 'D' : score >= 25 ? 'E' : 'F';
}

export function combine(criteria) {
  let sum = 0, w = 0;
  for (const [k, weight] of Object.entries(WEIGHTS)) {
    const s = criteria[k]?.score;
    if (s == null) continue; // missing criterion (e.g. PageSpeed quota): reweight the others
    sum += s * weight;
    w += weight;
  }
  return w ? Math.round(sum / w) : null;
}

export function isNewBusiness(createdOn, months = 18) {
  if (!createdOn) return false;
  const age = (Date.now() - new Date(createdOn).getTime()) / (30.44 * 24 * 3600 * 1000);
  return age >= 0 && age <= months;
}

export function leadFor(args) {
  const out = baseLead(args);
  if (isNewBusiness(args.createdOn)) out.leadScore = Math.min(100, out.leadScore + 5);
  return out;
}

function baseLead({ hasWebsite, hasSocial, kind, quality, vibeVerdict }) {
  if (!hasWebsite) {
    return hasSocial
      ? { leadType: 'social-only', leadScore: 90 }
      : { leadType: 'no-website', leadScore: 95 };
  }
  if (kind === 'dead' || kind === 'parked') return { leadType: 'broken', leadScore: 92 };
  let leadScore = 100 - (quality ?? 50);
  let leadType = quality >= 70 ? 'good' : quality >= 55 ? 'weak' : 'outdated';
  if (vibeVerdict === 'likely') { leadType = 'vibe-coded'; leadScore = Math.min(100, leadScore + 15); }
  return { leadType, leadScore: Math.max(0, Math.min(100, leadScore)) };
}
