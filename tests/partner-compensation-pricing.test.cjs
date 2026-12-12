const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/manage-partner-account/index.ts'), 'utf8');
const quoteMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261118130000_partner_write_guards.sql'), 'utf8');
const provisioningMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261212110000_partner_request_provisioning.sql'), 'utf8');
const requestsAdmin = fs.readFileSync(path.join(root, 'partner-requests-admin.js'), 'utf8');
const actions = fs.readFileSync(path.join(root, 'partner-actions.js'), 'utf8');
const dashboard = fs.readFileSync(path.join(root, 'partner-dashboard.js'), 'utf8');

test('les tarifs de location client ajoutent 30 000 Ar par jour seulement en per_booking', () => {
  const rates = edge.match(/function normalizedVehicleRates\([\s\S]*?\n}\n/);
  assert.ok(rates, 'normalizedVehicleRates doit exister');
  assert.match(rates[0], /rate \+ \(mode === "per_booking" \? 30000 : 0\)/);
  assert.match(rates[0], /price_12h: clientRentalRate\(rate12\)/);
  assert.match(rates[0], /price_24h: clientRentalRate\(rate24\)/);
  assert.match(rates[0], /price_per_day: clientRentalRate\(daily \?\? rate12\)/);
  assert.match(rates[0], /price_30_100_per_day: clientRentalRate\(band30\)/);
  assert.match(rates[0], /price_100_200_per_day: clientRentalRate\(band100\)/);
  assert.match(rates[0], /price_over_200_per_day: clientRentalRate\(band200\)/);
  assert.match(rates[0], /driver_fee: driver[\s\S]*?delivery_fee: delivery[\s\S]*?recovery_fee: recovery/);
  assert.doesNotMatch(rates[0], /clientRentalRate\(driver\)|clientRentalRate\(delivery\)|clientRentalRate\(recovery\)/);
});

test('le devis serveur multiplie les prix de location publiés selon la durée, sans frais fixe de compensation', () => {
  assert.match(quoteMigration, /v_rental := v_band_rate \* v_days/);
  assert.match(quoteMigration, /v_rate24 \* ceil\(v_hours\/24\.0\)::integer/);
  assert.match(quoteMigration, /v_rental\+v_delivery\+v_recovery\+v_chauffeur/);
  assert.doesNotMatch(quoteMigration, /v_partner_booking_fee|partnerFee/);
});

test('le forfait mensuel partenaire reste à 150 000 Ar et ne modifie pas le prix client', () => {
  assert.match(provisioningMigration, /partner_monthly_fee numeric NOT NULL DEFAULT 150000/);
  assert.match(edge, /partner_compensation_mode: compensationMode, partner_monthly_fee: monthlyFee/);
  assert.match(requestsAdmin, /Par jour — prix client \+30 000 Ar\/jour/);
  assert.match(requestsAdmin, /Forfaitaire — 150 000 Ar\/mois partenaire, prix client au tarif proposé/);
  assert.doesNotMatch(requestsAdmin, /if \(value === 'monthly'\) option\.disabled = true/);
});

test('le devis partenaire n’ajoute pas une seconde marge unique au total', () => {
  assert.match(dashboard, /partner_compensation_mode/);
  assert.doesNotMatch(actions, /partnerFee|forfait unique/);
  assert.match(actions, /tarif incluant \+30 000 Ar\/jour/);
  assert.match(actions, /total:rental\+deliveryFee\+recoveryFee\+driverFee/);
  assert.doesNotMatch(actions, /tarif client mensuel n’est pas encore défini/);
});
