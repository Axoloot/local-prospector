import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { candidateDomains, pageMatches, guessWebsite } from '../lib/grader/guess.js';
import { mergeBusinesses } from '../lib/merge.js';
import { leadFor } from '../lib/grader/score.js';
import { normalize, buildQuery } from '../lib/sources/osm.js';
import { clientsOf } from '../lib/pitch.js';

test('candidate domains from a business name', () => {
  const d = candidateDomains('Boulangerie Les Délices de Sophie', 'Annecy');
  assert.ok(d.includes('boulangerie-delices-sophie.fr') || d.includes('delices-sophie.fr'), d.join(' '));
  assert.ok(d.some((x) => x.endsWith('-annecy.fr')));
  assert.deepEqual(candidateDomains('Boulangerie'), [], 'only generic words: do not guess');
});

test('page must clearly mention the business', () => {
  assert.ok(pageMatches('Garage Dupont', 'Garage Dupont - Annecy', 'Réparation toutes marques', 'Annecy'));
  assert.ok(!pageMatches('Garage Dupont', 'Dupont Immobilier Paris', 'Agence immobilière', 'Annecy'));
  assert.ok(!pageMatches('Le Petit Zinc', 'Domaine à vendre', '', ''));
});

test('guessWebsite finds a matching site and skips parked ones', async () => {
  const srv = http.createServer((req, res) => {
    const host = req.headers['x-test-domain'];
    const pages = {
      'fleurs-lys.fr': '<title>Fleurs de Lys, fleuriste à Annecy</title><p>Bouquets et compositions</p>',
      'fleursdelys.fr': '<title>fleursdelys.fr</title><h1>Ce domaine est à vendre</h1>',
    };
    if (!pages[host]) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(pages[host]);
  });
  await new Promise((r) => srv.listen(0, r));
  const port = srv.address().port;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (url, opts = {}) => {
    const u = new URL(url);
    return origFetch(`http://127.0.0.1:${port}/`, { ...opts, headers: { ...opts.headers, 'x-test-domain': u.host } });
  };
  try {
    const url = await guessWebsite({ name: 'Fleurs de Lys', city: 'Annecy' });
    assert.equal(url, 'http://127.0.0.1:' + port + '/');
  } finally {
    globalThis.fetch = origFetch;
    srv.close();
  }
});

test('merge combines OSM and register records of the same shop', () => {
  const osm = [{ id: 'osm:1', source: 'osm', name: 'Boulangerie Martin', lat: 45.9, lon: 6.12, phone: '0450' }];
  const sir = [{ id: 'sirene:1', source: 'sirene', name: 'Martin', lat: 45.9003, lon: 6.1201, siren: '123', createdOn: '2026-01-01' },
    { id: 'sirene:2', source: 'sirene', name: 'Plomberie Durand', lat: 45.91, lon: 6.13 }];
  const m = mergeBusinesses([osm, sir]);
  assert.equal(m.length, 2);
  assert.equal(m[0].siren, '123');
  assert.deepEqual(m[0].sources, ['osm', 'sirene']);
});

test('new businesses get a bonus', () => {
  const recent = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  assert.equal(leadFor({ hasWebsite: false, createdOn: recent }).leadScore, 100);
  assert.equal(leadFor({ hasWebsite: false, createdOn: '2001-01-01' }).leadScore, 95);
});

test('OSM normalisation and query', () => {
  const b = normalize({ type: 'node', id: 9, lat: 1, lon: 2, tags: { name: 'Chez Lou', amenity: 'cafe', website: 'https://www.facebook.com/chezlou' } });
  assert.equal(b.website, null, 'a Facebook link is not a website');
  assert.equal(b.social, 'https://www.facebook.com/chezlou');
  assert.match(buildQuery({ lat: 1, lon: 2, radius: 500, categories: ['craft'] }), /nwr\["name"\]\["craft"\]\(around:500,1,2\)/);
  assert.equal(clientsOf('boulangerie'), "d'une boulangerie");
});
