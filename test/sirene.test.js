import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

test('SIRENE results become leads, inactive and holding companies skipped', async () => {
  let calls = 0;
  const srv = http.createServer((req, res) => {
    calls++;
    const u = new URL(req.url, 'http://x');
    assert.equal(u.pathname, '/near_point');
    assert.equal(u.searchParams.get('radius'), '1');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ total_pages: 1, results: [
      { siren: '111', nom_complet: 'SARL MARTIN', date_creation: '2025-11-02', complements: { est_entrepreneur_individuel: false }, matching_etablissements: [
        { siret: '11100001', latitude: '45.9001', longitude: '6.1201', activite_principale: '10.71C', liste_enseignes: ['BOULANGERIE MARTIN'], adresse: '1 RUE X 74000 ANNECY', etat_administratif: 'A', date_creation: '2025-11-02' },
        { siret: '11100002', latitude: '45.9002', longitude: '6.1202', activite_principale: '10.71C', etat_administratif: 'F' },
      ] },
      { siren: '222', nom_complet: 'SCI DU LAC', matching_etablissements: [{ siret: '2220001', latitude: '45.9', longitude: '6.12', activite_principale: '68.20B', etat_administratif: 'A' }] },
      { siren: '333', nom_complet: 'LOIN SAS', matching_etablissements: [{ siret: '3330001', latitude: '46.5', longitude: '6.12', activite_principale: '56.10A', etat_administratif: 'A' }] },
    ] }));
  });
  await new Promise((r) => srv.listen(0, r));
  process.env.SIRENE_URL = `http://127.0.0.1:${srv.address().port}`;
  const { searchSirene } = await import('../lib/sources/sirene.js');
  try {
    const leads = await searchSirene({ lat: 45.9, lon: 6.12, radius: 1000, categories: ['food'] });
    assert.equal(leads.length, 1);
    assert.equal(leads[0].name, 'Boulangerie Martin');
    assert.equal(leads[0].category, 'boulangerie');
    assert.equal(leads[0].createdOn, '2025-11-02');
    assert.ok(calls >= 1);
  } finally {
    srv.close();
  }
});
