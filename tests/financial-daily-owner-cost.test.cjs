const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'financial.js'), 'utf8');
const start = source.indexOf('const amount =');
const end = source.indexOf('function makeCashEvents', start);
assert.ok(start >= 0 && end > start, 'les fonctions de calcul financier sont présentes');
const context = { window: {}, document: { getElementById: () => null } };
vm.runInNewContext(`${source.slice(start, end)}; globalThis.finance = { reservationDays, ownerCost, reservationDiscount, ownerShareAfterDiscount };`, context);
const { reservationDays, ownerCost, reservationDiscount, ownerShareAfterDiscount } = context.finance;

const reservation = (days, hours) => ({
  days,
  start_at: '2026-12-01T08:00:00Z',
  end_at: new Date(Date.parse('2026-12-01T08:00:00Z') + hours * 3600000).toISOString()
});

test('une réservation de deux jours utilise exactement deux tarifs propriétaire journaliers', () => {
  const booking = reservation(2, 51);
  assert.equal(reservationDays(booking), 2);
  assert.equal(ownerCost(booking, { rate12: 70000, rate24: 120000 }), 240000);
});

test('le tarif journalier prévaut sur le tarif 12 h pour une réservation d’un jour', () => {
  assert.equal(ownerCost(reservation(1, 8), { rate12: 70000, rate24: 120000 }), 120000);
});

test('le tarif 12 h reste un repli uniquement pour une réservation courte sans tarif journalier', () => {
  assert.equal(ownerCost(reservation(1, 12), { rate12: 70000, rate24: 0 }), 70000);
  assert.equal(ownerCost(reservation(1, 13), { rate12: 70000, rate24: 0 }), null);
});

test('les anciennes réservations sans champ jours retombent sur la durée arrondie au jour', () => {
  const booking = reservation(undefined, 26);
  assert.equal(reservationDays(booking), 2);
  assert.equal(ownerCost(booking, { rate12: 70000, rate24: 120000 }), 240000);
});

test('deux périodes séparées d’une journée chacune calculent deux parts journalières', () => {
  const rates = { rate12: 70000, rate24: 120000 };
  const first = ownerCost(reservation(1, 8), rates);
  const second = ownerCost(reservation(1, 8), rates);
  assert.equal(first + second, 240000);
});

test('les remises promo et manuelles sont imputées à la part propriétaire, la part contractuelle reste constante', () => {
  const booking = { ...reservation(1, 8), total_amount: 470000, promo_discount: 20000, manual_discount_amount: 10000 };
  const grossTotal = booking.total_amount + reservationDiscount(booking);
  const grossOwnerShare = ownerCost(booking, { rate12: 0, rate24: 300000 });
  const netOwnerShare = ownerShareAfterDiscount(booking, { rate12: 0, rate24: 300000 });
  assert.equal(reservationDiscount(booking), 30000);
  assert.equal(netOwnerShare, 270000);
  assert.equal(grossTotal - grossOwnerShare, 200000);
  assert.equal(booking.total_amount - netOwnerShare, 200000);
});

test('le rapport charge les jours des réservations et annonce la formule propriétaire journalière', () => {
  assert.match(source, /start_at,end_at,days,with_driver/);
  assert.match(source, /promo_discount,manual_discount_amount/);
  assert.match(source, /Part propriétaire nette \(après remises\)/);
  assert.match(source, /Votre part contractuelle estimée/);
});

test('les paiements automatiques à l’échéance sont inclus comme encaissements réels', () => {
  const payment = {
    id: 'auto-payment', reservation_id: 'r1', amount: 50000,
    method: 'non précisé', paid_at: '2026-12-10T12:00:00+03:00',
    note: 'Clôture financière automatique — paiement reçu à l’échéance'
  };
  const cashStart = source.indexOf('function makeCashEvents(paymentMap)');
  const cashEnd = source.indexOf('\n  function dateRange', cashStart);
  const cashContext = {
    state: { payments: [payment], reservations: [{ id: 'r1', vehicle_id: 'v1' }] },
    amount: value => Number(value || 0),
    isClosurePayment: row => String(row.note || '').startsWith('Clôture financière automatique')
  };
  vm.runInNewContext(`${source.slice(cashStart, cashEnd)}; globalThis.makeCashEvents = makeCashEvents;`, cashContext);
  const events = cashContext.makeCashEvents(new Map([['r1', [payment]]]));
  assert.equal(events.length, 1);
  assert.equal(events[0].amount, 50000);
  assert.equal(events[0].kind, 'Encaissement à l’échéance');
  assert.equal(events[0].detail, 'non précisé');
});
