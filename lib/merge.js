// Merge duplicates from several sources (same business in OSM and Google).
export function slug(s = '') {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\b(sarl|sas|eurl|sa|et|le|la|les|de|du|des|chez|l|d)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

export function distanceM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function similar(a, b) {
  const x = slug(a), y = slug(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const wx = new Set(x.split(' ')), wy = y.split(' ');
  const common = wy.filter((w) => w.length > 2 && wx.has(w)).length;
  return common >= Math.min(2, Math.min(wx.size, wy.length));
}

export function mergeBusinesses(lists) {
  const out = [];
  for (const list of lists) {
    for (const b of list) {
      const dup = out.find((o) => distanceM(o, b) < 120 && similar(o.name, b.name));
      if (!dup) { out.push({ ...b, sources: [b.source] }); continue; }
      for (const k of ['website', 'social', 'phone', 'email', 'address', 'postcode', 'city', 'rating', 'reviews', 'siren', 'siret', 'naf', 'legalName', 'createdOn', 'soleTrader', 'brand', 'chain', 'companySize', 'establishments']) {
        if (!dup[k] && b[k]) dup[k] = b[k];
      }
      dup.sources = [...new Set([...dup.sources, b.source])];
      dup.alt = [...(dup.alt || []), b.id];
    }
  }
  return out;
}
