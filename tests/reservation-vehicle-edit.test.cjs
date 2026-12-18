const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'reservation-vehicle-editor.js'), 'utf8');
function pricing() {
  const context = { window: { rentCarSupabase: {} }, console, setTimeout };
  vm.runInNewContext(source, context);
  return context.window.RentCarVehiclePricing;
}

const baseReservation = {
  id: 'period-1',
  vehicle_id: 'old-car',
  start_at: '2026-12-20T08:00:00Z',
  end_at: '2026-12-22T08:00:00Z',
  days: 2,
  distance_band: '0_30',
  delivery_fee: 10000,
  recovery_fee: 5000,
  promo_discount: 0,
  total_amount: 0,
  extra_driver_requested: false
};

test('le remplacement recalcule le tarif avec les prix de la nouvelle voiture', () => {
  const result = pricing().estimateForVehicle(baseReservation, { price_12h: 70000, price_24h: 120000 });
  assert.equal(result.rate12, 70000);
  assert.equal(result.rate24, 120000);
  assert.equal(result.rental, 240000);
  assert.equal(result.total, 255000);
});

test('le remplacement conserve l’acompte et ne modifie pas les paiements existants', () => {
  const editor = source;
  assert.match(editor, /deposit_amount: Number\(reservation\.deposit_amount \|\| 0\)/);
  assert.match(editor, /payment_status:/);
  assert.doesNotMatch(editor, /from\('payments'\).*delete|from\("payments"\).*delete/);
  assert.match(editor, /Acompte et paiements conservés/);
});

test('un véhicule réservé sur une période chevauchante est rejeté', () => {
  const { overlapsReservation } = pricing();
  const reservation = { ...baseReservation };
  const otherPeriod = { id: 'period-2', vehicle_id: 'new-car', status: 'reserved', start_at: '2026-12-21T00:00:00Z', end_at: '2026-12-23T00:00:00Z' };
  assert.equal(overlapsReservation('new-car', reservation, [reservation, otherPeriod], []), true);
});

test('les périodes liées sont prises en compte sans bloquer une période distincte', () => {
  const { overlapsReservation } = pricing();
  const reservation = { ...baseReservation, booking_group_id: 'group-1' };
  const linkedPeriod = { id: 'period-2', booking_group_id: 'group-1', vehicle_id: 'new-car', status: 'reserved', start_at: '2026-12-22T08:00:00Z', end_at: '2026-12-24T08:00:00Z' };
  assert.equal(overlapsReservation('new-car', reservation, [reservation, linkedPeriod], []), false);
  linkedPeriod.start_at = '2026-12-21T12:00:00Z';
  assert.equal(overlapsReservation('new-car', reservation, [reservation, linkedPeriod], []), true);
});

test('une maintenance chevauchante rend le véhicule indisponible', () => {
  const { overlapsReservation } = pricing();
  const maintenance = { vehicle_id: 'new-car', start_at: '2026-12-20T12:00:00Z', end_at: '2026-12-20T18:00:00Z' };
  assert.equal(overlapsReservation('new-car', baseReservation, [], [maintenance]), true);
});

test('l’ancien véhicule peut être libéré uniquement s’il n’a pas une autre période active', () => {
  const { canReleaseVehicle } = pricing();
  const otherPeriod = { id: 'period-3', vehicle_id: 'old-car', status: 'reserved', start_at: '2026-12-24T08:00:00Z', end_at: '2026-12-25T08:00:00Z' };
  assert.equal(canReleaseVehicle('old-car', baseReservation, [baseReservation], []), true);
  assert.equal(canReleaseVehicle('old-car', baseReservation, [baseReservation, otherPeriod], []), true);
  otherPeriod.start_at = '2026-12-21T08:00:00Z';
  assert.equal(canReleaseVehicle('old-car', baseReservation, [baseReservation, otherPeriod], []), false);
});

test('le flux synchronise les statuts de flotte après le changement', () => {
  const editor = source;
  assert.match(editor, /status: 'available'/);
  assert.match(editor, /status: 'reserved'/);
  assert.match(editor, /oldCanBeReleased/);
});
