const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('l’accueil présente B2C, P2P, B2B et deux emplacements administrables', () => {
  const html = read('index.html');
  assert.match(html, /B2C/);
  assert.match(html, /P2P/);
  assert.match(html, /B2B/);
  assert.match(html, /ads-slot-booking/);
  assert.match(html, /ads-slot-fleet/);
  assert.doesNotMatch(html, /facebook.com\/share/);
});

test('les formulaires partenaires enregistrent les deux types de demandes', () => {
  const html = read('index.html');
  const js = read('partner-requests.js');
  const migration = read('20261101_partner_requests.sql');
  assert.match(html, /partner-request-form/);
  assert.match(html, /partner-vehicles-list/);
  assert.match(html, /business-route/);
  assert.match(js, /rpc\('submit_partner_request'/);
  assert.match(js, /vehicle_owner/);
  assert.match(js, /business_quote/);
  assert.match(migration, /partner_requests/);
});

test('le formulaire P2P public permet la durée, plusieurs véhicules et la saisie de tous les tarifs', () => {
  const html = read('index.html');
  const js = read('partner-requests.js');
  for (const id of ['partner-duration', 'partner-vehicles-list', 'partner-add-vehicle']) assert.match(html, new RegExp(`id="${id}"`));
  for (const key of [
    'partner_price_12h', 'partner_price_24h', 'partner_price_per_day',
    'partner_price_30_100_per_day', 'partner_price_100_200_per_day',
    'partner_price_over_200_per_day', 'partner_price_driver_per_day',
    'partner_price_delivery', 'partner_price_recovery'
  ]) assert.match(js, new RegExp(key));
  assert.match(js, /duration_months: Number\(\$\('partner-duration'\)\.value\)/);
  assert.match(js, /gps_installed:/);
  assert.match(js, /length >= 5/);
});

test('les demandes publiques utilisent le RPC sécurisé au lieu d’un insert direct bloqué par RLS', () => {
  const js = read('partner-requests.js');
  const migration = read('supabase/migrations/20261212110000_partner_request_provisioning.sql');
  assert.match(js, /db\.rpc\('submit_partner_request'/);
  assert.match(js, /p_request: \{ request_type: type, payload \}/);
  assert.doesNotMatch(js, /from\(['"]partner_requests['"]\)\.insert/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.submit_partner_request\(jsonb\) TO anon, authenticated/);
});
