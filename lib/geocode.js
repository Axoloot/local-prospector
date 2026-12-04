import { getJSON } from './http.js';

const NOMINATIM = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org';

// Turn "Annecy" or "74000" into coordinates with OpenStreetMap Nominatim (free, 1 req/s).
export async function geocode(q) {
  const country = process.env.COUNTRY_CODES ?? 'fr';
  const url = `${NOMINATIM}/search?format=jsonv2&limit=5&addressdetails=0` +
    (country ? `&countrycodes=${country}` : '') + `&q=${encodeURIComponent(q)}`;
  const data = await getJSON(url, { headers: { 'accept-language': 'fr,en' } });
  return data.map((d) => ({
    label: d.display_name,
    lat: Number(d.lat),
    lon: Number(d.lon),
    bbox: d.boundingbox?.map(Number),
  }));
}
