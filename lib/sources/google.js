import { getJSON } from '../http.js';
import { isSocialOrDirectory } from './osm.js';

// Optional: Google Places API (New). Only used when GOOGLE_PLACES_API_KEY is set.
// Google bills these calls (free monthly caps, then about $32-35 per 1,000 searches).
const FIELDS = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.location',
  'places.websiteUri', 'places.nationalPhoneNumber', 'places.primaryTypeDisplayName',
  'places.googleMapsUri', 'places.rating', 'places.userRatingCount', 'places.businessStatus',
  'nextPageToken',
].join(',');

export function googleEnabled() {
  return !!process.env.GOOGLE_PLACES_API_KEY;
}

export async function searchGoogle({ lat, lon, radius, queries, maxPages = 3 }) {
  const out = [];
  for (const textQuery of queries) {
    let pageToken;
    for (let page = 0; page < maxPages; page++) {
      const body = {
        textQuery,
        languageCode: 'fr',
        pageSize: 20,
        locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: Math.min(radius, 50000) } },
        ...(pageToken ? { pageToken } : {}),
      };
      const data = await getJSON('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-Goog-Api-Key': process.env.GOOGLE_PLACES_API_KEY,
          'X-Goog-FieldMask': FIELDS,
        },
        body: JSON.stringify(body),
      });
      for (const p of data.places || []) {
        if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') continue;
        let website = p.websiteUri || null;
        let social = null;
        if (website && isSocialOrDirectory(website)) { social = website; website = null; }
        out.push({
          id: `google:${p.id}`,
          source: 'google',
          name: p.displayName?.text,
          category: p.primaryTypeDisplayName?.text || textQuery,
          lat: p.location?.latitude,
          lon: p.location?.longitude,
          address: p.formattedAddress || '',
          postcode: '', city: '',
          phone: p.nationalPhoneNumber || null,
          email: null,
          website, social,
          rating: p.rating ?? null,
          reviews: p.userRatingCount ?? null,
          sourceUrl: p.googleMapsUri,
        });
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
  }
  return out;
}
