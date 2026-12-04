import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownChain, chainOf } from '../lib/chains.js';
import { normalize } from '../lib/sources/osm.js';
import { auditBusiness } from '../lib/grader/index.js';

test('known chains, without catching ordinary names', () => {
  for (const n of ['Celio', 'AXA Assurances', 'Crédit Agricole des Savie', "McDonald's", 'Carrefour Market', 'La Poste', 'Optic 2000']) assert.ok(knownChain(n), n);
  for (const n of ['Action Plomberie', 'Garage Nicolas', 'Café de la Poste', 'Café du Carrefour', 'Boulangerie Au Bon Boulanger', 'Le Petit Bistrot']) assert.equal(knownChain(n), null, n);
});

test('OSM brand tags and register size mark chains', () => {
  const b = normalize({ type: 'node', id: 1, lat: 1, lon: 2, tags: { name: 'Mon Magasin', shop: 'clothes', brand: 'Celio', 'brand:wikidata': 'Q2' } });
  assert.equal(b.chain, 'Brand: Celio');
  const w = normalize({ type: 'node', id: 2, lat: 1, lon: 2, tags: { name: 'Agence Dupont', office: 'insurance', 'brand:wikidata': 'Q160' } });
  assert.ok(w.chain);
  assert.equal(normalize({ type: 'node', id: 3, lat: 1, lon: 2, tags: { name: 'Chez Lou', amenity: 'cafe' } }).chain, null);
  assert.equal(chainOf({ name: 'X', companySize: 'GE' }), 'Large company');
  assert.equal(chainOf({ name: 'X', establishments: 25 }), '25 establishments');
  assert.equal(chainOf({ name: 'X', companySize: 'PME', establishments: 2 }), null);
});

test('chains are not audited and score 0', async () => {
  const a = await auditBusiness({ name: 'Celio', website: null });
  assert.equal(a.leadType, 'chain');
  assert.equal(a.leadScore, 0);
});
