import { fetchWithTimeout } from '../http.js';
import { chainOf } from '../chains.js';

const OVERPASS = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';

// Business categories mapped to OpenStreetMap tags. [key, value regex or null for "any"].
export const CATEGORIES = {
  food: { label: 'Restaurants & cafés', filters: [['amenity', '^(restaurant|cafe|bar|pub|fast_food|ice_cream|biergarten)$']] },
  shops: { label: 'Shops', filters: [['shop', '^(bakery|butcher|florist|clothes|shoes|gift|books|jewelry|furniture|interior_decoration|deli|wine|cheese|chocolate|confectionery|pastry|bicycle|sports|toys|art|frame|garden_centre|hardware|doityourself|pet|photo|music|tea|coffee|second_hand|boutique|fashion_accessories|bag|kitchen|lighting|electronics|computer|mobile_phone)$']] },
  beauty: { label: 'Hair & beauty', filters: [['shop', '^(hairdresser|beauty|massage|cosmetics|tattoo|nail_salon)$']] },
  craft: { label: 'Trades & craftspeople', filters: [['craft', null], ['shop', '^(trade|plumber|electrician)$']] },
  health: { label: 'Health', filters: [['amenity', '^(dentist|doctors|clinic|veterinary)$'], ['healthcare', '^(physiotherapist|psychotherapist|alternative|podiatrist|speech_therapist|optometrist)$'], ['shop', '^(optician|hearing_aids|medical_supply)$']] },
  services: { label: 'Offices & services', filters: [['office', '^(estate_agent|lawyer|accountant|insurance|architect|notary|tax_advisor|financial|therapist|coworking|travel_agent|employment_agency|it|consulting)$'], ['shop', '^(travel_agency|dry_cleaning|laundry|copyshop|funeral_directors)$']] },
  tourism: { label: 'Hotels & leisure', filters: [['tourism', '^(hotel|guest_house|camp_site|chalet|apartment|hostel|motel)$'], ['leisure', '^(fitness_centre|sports_centre|escape_game|bowling_alley|dance)$']] },
  auto: { label: 'Cars & bikes', filters: [['shop', '^(car|car_repair|motorcycle|tyres|car_parts|motorcycle_repair)$'], ['amenity', '^(car_wash|driving_school|car_rental)$']] },
};

export function buildQuery({ lat, lon, radius, categories }) {
  const cats = (categories?.length ? categories : Object.keys(CATEGORIES)).filter((c) => CATEGORIES[c]);
  const around = `(around:${Math.round(radius)},${lat},${lon})`;
  const lines = [];
  for (const c of cats) {
    for (const [key, re] of CATEGORIES[c].filters) {
      const sel = re ? `["${key}"~"${re}"]` : `["${key}"]`;
      lines.push(`  nwr["name"]${sel}${around};`);
    }
  }
  return `[out:json][timeout:90];\n(\n${lines.join('\n')}\n);\nout center tags 2000;`;
}

const SOCIAL = /(facebook\.com|fb\.com|instagram\.com|linkedin\.com|tiktok\.com|twitter\.com|x\.com|linktr\.ee|pagesjaunes\.fr|tripadvisor\.|yelp\.|google\.com\/maps|g\.page|business\.site|planity\.com|doctolib\.fr|thefork\.|lafourchette\.|ubereats\.|deliveroo\.)/i;

export function isSocialOrDirectory(url) {
  return !!url && SOCIAL.test(url);
}

export function categoryOf(t) {
  for (const k of ['shop', 'amenity', 'craft', 'office', 'healthcare', 'tourism', 'leisure']) {
    if (t[k]) return t[k] === 'yes' ? k : t[k].replace(/_/g, ' ');
  }
  return 'business';
}

export function normalize(el) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  let website = t.website || t['contact:website'] || t.url || null;
  let social = t['contact:facebook'] || t.facebook || t['contact:instagram'] || t.instagram || null;
  if (social && !/^https?:/i.test(social)) social = `https://www.facebook.com/${social.replace(/^@/, '')}`;
  if (website && isSocialOrDirectory(website)) {
    social = social || website;
    website = null;
  }
  // OpenStreetMap tags chain stores with brand / brand:wikidata (often without any website tag).
  const brand = t.brand || (t['brand:wikidata'] || t['operator:wikidata'] ? (t.operator || t.name) : null);
  const lead = {
    id: `osm:${el.type}/${el.id}`,
    source: 'osm',
    name: t.name,
    category: categoryOf(t),
    lat,
    lon,
    address: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
    postcode: t['addr:postcode'] || '',
    city: t['addr:city'] || '',
    phone: t.phone || t['contact:phone'] || t['contact:mobile'] || null,
    email: t.email || t['contact:email'] || null,
    website,
    social,
    openingHours: t.opening_hours || null,
    sourceUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    brand: brand || null,
  };
  lead.chain = chainOf(lead);
  return lead;
}

export async function searchOSM(params) {
  const query = buildQuery(params);
  const res = await fetchWithTimeout(OVERPASS, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(query),
  }, 120000);
  if (!res.ok) throw new Error(`Overpass error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return (data.elements || []).filter((e) => e.tags?.name).map(normalize).filter((b) => b.lat && b.lon);
}
