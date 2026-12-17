const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('le nouveau dashboard admin remplace le menu visible sans supprimer les sections existantes', () => {
  const html = read('admin.html');
  const css = read('admin-dashboard.css');
  const script = read('admin-dashboard.js');
  const tabs = new Set([...html.matchAll(/data-tab="([^"]+)"/g)].map(match => match[1]));
  if (/data-tab="team-missions"/.test(read('team-admin.js'))) tabs.add('team-missions');
  const dashboardTargets = [...html.matchAll(/data-dashboard-tab="([^"]+)"/g)].map(match => match[1]);
  assert.ok(dashboardTargets.length >= 20, 'chaque rubrique doit rester atteignable par les raccourcis');
  for (const target of dashboardTargets) assert.ok(tabs.has(target), `destination inconnue: ${target}`);
  for (const id of ['revenue', 'historical-revenue', 'pending', 'confirmed', 'balance']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(css, /\.sidebar\{display:none\}/);
  assert.match(css, /@media\(max-width:680px\)/);
  assert.match(script, /navButton\(id\)/);
  assert.match(script, /dashboard-today/);
  assert.match(html, /id="logout"/);
  assert.match(html, /class="btn primary dashboard-finance-link" href="financial\.html"/);
  assert.match(html, /href="team\.html"/);
  assert.match(html, /href="index\.html"/);
  assert.equal((html.match(/admin-dashboard\.css\?v=/g) || []).length, 1);
  assert.equal((html.match(/admin-dashboard\.js\?v=/g) || []).length, 1);
});

test('les dates sont nommées explicitement et les boutons sont accessibles au clavier et au toucher', () => {
  const admin = read('admin.html');
  const financial = read('financial.html');
  const script = read('financial.js');
  const buttons = read('app-buttons.css');
  assert.match(financial, /Date de fin de contrat et véhicule/);
  assert.match(script, /<th>Date de fin de contrat<\/th>/);
  assert.match(script, /header: 'Date de fin de contrat'/);
  assert.match(script, /head: \[\['Date de fin de contrat'/);
  assert.match(admin, /app-buttons\.css\?v=/);
  assert.match(financial, /app-buttons\.css\?v=/);
  assert.match(buttons, /min-height: 44px/);
  assert.match(buttons, /:focus-visible/);
});

test('la confirmation d’une réservation vérifie le statut effectivement écrit', () => {
  const html = read('admin.html');
  const start = html.indexOf('async function setStatus(id,status)');
  const end = html.indexOf('async function setVehicleStatus', start);
  assert.ok(start >= 0 && end > start, 'la fonction admin setStatus doit être présente');
  const action = html.slice(start, end);
  assert.match(action, /\.select\('id,status'\)\.maybeSingle\(\)/);
  assert.match(action, /if\(!data\)return alert\(/);
  assert.match(action, /catch\(error\)/);
});

test('les erreurs de chargement des réservations affichent le diagnostic Supabase exact', () => {
  const html = read('admin.html');
  assert.match(html, /r\.error\.message/);
  assert.match(html, /r\.error\.code/);
  assert.match(html, /Chargement reservations échoué/);
  assert.doesNotMatch(html, /Impossible de charger les réservations avec cette session/);
});
