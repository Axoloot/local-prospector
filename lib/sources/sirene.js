import { getJSON } from '../http.js';
import { distanceM } from '../merge.js';

// Optional: French company register (SIRENE) via the free API Recherche d'Entreprises.
// Finds registered businesses that are missing from OpenStreetMap, and adds creation dates
// ("new business" leads). Limit: 7 requests per second.
const BASE = process.env.SIRENE_URL || 'https://recherche-entreprises.api.gouv.fr';

// NAF sections per app category.
const SECTIONS = { food: ['I'], shops: ['G'], beauty: ['S'], craft: ['F'], health: ['Q'], services: ['M', 'K', 'N'], tourism: ['I', 'R'], auto: ['G'] };

// Activities that are rarely website prospects (holdings, property companies, public bodies).
const SKIP_NAF = /^(64\.|65\.|66\.1|68\.|70\.10|84\.|94\.|99\.)/;

// Common NAF codes -> French activity names (same vocabulary as the pitch).
export const NAF_FR = {
  '10.71C': 'boulangerie', '10.71D': 'pâtisserie', '10.13B': 'charcuterie', '47.22Z': 'boucherie', '47.76Z': 'fleuriste',
  '56.10A': 'restaurant', '56.10C': 'restauration rapide', '56.30Z': 'bar', '56.10B': 'cafétéria', '56.21Z': 'traiteur',
  '96.02A': 'salon de coiffure', '96.02B': 'institut de beauté', '96.04Z': 'institut de bien-être', '96.09Z': 'service à la personne',
  '43.22A': 'plomberie', '43.21A': 'électricité', '43.32A': 'menuiserie', '43.34Z': 'peinture', '43.99C': 'maçonnerie', '43.91B': 'couverture',
  '45.20A': 'garage', '45.11Z': 'concession automobile', '45.40Z': 'magasin de motos', '47.71Z': 'boutique de vêtements', '47.72A': 'magasin de chaussures',
  '47.77Z': 'bijouterie', '47.61Z': 'librairie', '47.78A': 'optique', '47.29Z': 'épicerie fine', '47.25Z': 'cave à vins', '47.24Z': 'pâtisserie',
  '55.10Z': 'hôtel', '55.20Z': "chambres d'hôtes", '55.30Z': 'camping', '93.13Z': 'salle de sport', '85.53Z': 'auto-école',
  '86.23Z': 'cabinet dentaire', '86.21Z': 'cabinet médical', '86.90E': 'kinésithérapie', '75.00Z': 'clinique vétérinaire',
  '68.31Z': 'agence immobilière', '69.10Z': "cabinet d'avocat", '69.20Z': 'cabinet comptable', '71.11Z': "cabinet d'architecte",
  '66.22Z': 'assurance', '79.11Z': 'agence de voyage', '96.01B': 'pressing', '96.03Z': 'pompes funèbres', '74.20Z': 'studio photo',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toLead(r, e) {
  const naf = e.activite_principale || r.activite_principale || '';
  const name = (e.liste_enseignes?.[0] || e.nom_commercial || r.nom_complet || '').trim();
  return {
    id: `sirene:${e.siret}`,
    source: 'sirene',
    name: name.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (w) => w.toLowerCase()),
    legalName: r.nom_complet,
    category: NAF_FR[naf] || `NAF ${naf}`,
    naf,
    siren: r.siren,
    siret: e.siret,
    createdOn: e.date_creation || r.date_creation || null,
    soleTrader: !!r.complements?.est_entrepreneur_individuel,
    companySize: r.categorie_entreprise || null, // PME, ETI or GE
    establishments: r.nombre_etablissements_ouverts ?? r.nombre_etablissements ?? null,
    lat: Number(e.latitude),
    lon: Number(e.longitude),
    address: e.adresse || '',
    postcode: e.code_postal || '',
    city: e.libelle_commune || '',
    phone: null, email: null, website: null, social: null,
    sourceUrl: `https://annuaire-entreprises.data.gouv.fr/etablissement/${e.siret}`,
  };
}

export async function searchSirene({ lat, lon, radius, categories, maxPages = 6 }) {
  const cats = categories?.length ? categories : Object.keys(SECTIONS);
  const sections = [...new Set(cats.flatMap((c) => SECTIONS[c] || []))];
  const out = new Map();
  const km = Math.max(0.1, Math.min(radius / 1000, 50));
  for (const section of sections) {
    for (let page = 1; page <= maxPages; page++) {
      const url = `${BASE}/near_point?lat=${lat}&long=${lon}&radius=${km}&section_activite_principale=${section}&per_page=25&page=${page}`;
      const data = await getJSON(url, {}, 20000);
      for (const r of data.results || []) {
        for (const e of r.matching_etablissements || []) {
          if (e.etat_administratif && e.etat_administratif !== 'A') continue;
          if (!e.latitude || !e.longitude || SKIP_NAF.test(e.activite_principale || '')) continue;
          const lead = toLead(r, e);
          if (!lead.name || distanceM({ lat, lon }, lead) > radius * 1.05) continue;
          out.set(lead.id, lead);
        }
      }
      if (page >= (data.total_pages || 1)) break;
      await sleep(200);
    }
  }
  return [...out.values()];
}
