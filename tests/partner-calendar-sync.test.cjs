const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const admin = read('admin.html');
const adminResponsive = read('admin-responsive.css');
const partner = read('partner-dashboard.js');
const partnerPage = read('partner.html');
const partnerResponsive = read('partner-responsive.css');
const partnerActions = read('partner-actions.js');
const fleet = read('fleet-utils.js');
const migration = read('supabase/migrations/20261219130000_partner_calendar_reservation_visibility.sql');
const { tanaMidnight } = require(path.join(root, 'partner-dashboard.js'));

test('le menu Partenaires admin donne un accès direct à l’espace partenaire', () => {
  assert.match(admin, /data-nav-group="partners"[\s\S]*?href="partner\.html"[^>]*>Ouvrir l’espace partenaire/);
  assert.match(adminResponsive, /partner-portal-link\{grid-column:1\/-1/);
});

test('la vue calendrier partenaire ne révèle que les périodes de ses voitures et masque les données client', () => {
  assert.match(migration, /public\.has_active_partner_access\(\)/);
  assert.match(migration, /v\.owner_user_id = auth\.uid\(\) OR r\.partner_user_id = auth\.uid\(\)/);
  assert.match(migration, /r\.status <> 'cancelled'/);
  assert.match(migration, /REVOKE ALL ON public\.partner_calendar_reservations FROM PUBLIC, anon/);
  assert.match(migration, /GRANT SELECT ON public\.partner_calendar_reservations TO authenticated/);
  assert.doesNotMatch(migration, /customer_(name|phone|email|address|cin|license)|reference|total_amount|payment/);
});

test('le calendrier partenaire charge les événements du mois et ne montre pas les coordonnées des clients', () => {
  assert.match(partner, /from\('partner_calendar_reservations'\)\.select\('vehicle_id,start_at,end_at,status'\)/);
  assert.match(partner, /state\.calendarReservations = \(calendarResult\.data \|\| \[\]\)/);
  assert.match(partner, /const reservations = state\.calendarReservations\.filter/);
  assert.match(partner, /row\.status === 'pre_reserved' \? 'Pré-réservée'/);
  const calendarRenderer = partner.slice(partner.indexOf('function renderCalendar()'), partner.indexOf('function renderAll()'));
  assert.doesNotMatch(calendarRenderer, /row\.reference|row\.customer_name/);
  assert.match(partner, /calendar-month'\)\.addEventListener\('change', refreshAll\)/);
});

test('les limites du calendrier suivent le fuseau de Madagascar et rejouent un mois demandé pendant un chargement', () => {
  assert.equal(tanaMidnight(2026, 1).toISOString(), '2025-12-31T21:00:00.000Z');
  assert.equal(tanaMidnight(2026, 2).toISOString(), '2026-01-31T21:00:00.000Z');
  assert.match(partner, /if \(state\.busy\) \{ state\.refreshAgain = true; return; \}/);
  assert.match(partner, /if \(state\.refreshAgain\)[\s\S]*?queueMicrotask\(\(\) => refreshAll\(\)\)/);
});

test('les réservations du partenaire restent canoniques et bloquent le calendrier admin pour le même véhicule', () => {
  assert.match(partnerActions, /db\.rpc\('partner_create_reservation'/);
  assert.match(partnerActions, /vehicle_id:vehicleId/);
  assert.match(admin, /db\.from\('reservations'\)\.select/);
  assert.match(fleet, /item\.status !== 'cancelled' && overlaps/);
});

test('les commandes calendrier et actions restent utilisables sur mobile', () => {
  assert.match(adminResponsive, /partner-portal-link\{grid-column:1\/\-1/);
  assert.match(adminResponsive, /\.nav-submenu button,#app-view \.nav-submenu \.nav-link\{min-height:44px/);
  assert.match(partnerResponsive, /\.actions \.btn \{ flex: 1 1 100%; width: 100%; \}/);
  assert.match(partnerResponsive, /#calendar-view \{ max-width: 100%; overflow-x: auto/);
  assert.match(partnerResponsive, /font-size: 16px !important/);
  assert.match(partnerResponsive, /min-height: 52px/);
  assert.match(partnerResponsive, /#app-view \.btn\.primary,[\s\S]*?background-color: #08476f !important/);
  assert.match(partnerResponsive, /#app-view \.btn\.outline,[\s\S]*?color: #10283d !important/);
  assert.match(partnerPage, /partner-responsive\.css\?v=20261219-partner-mobile-buttons-v2/);
});
