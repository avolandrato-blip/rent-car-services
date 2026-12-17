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

test('les paiements et soldes sont rattachés à la date de fin du contrat', () => {
  const payment = {
    id: 'auto-payment', reservation_id: 'r1', amount: 50000,
    method: 'non précisé', paid_at: '2026-12-10T12:00:00+03:00',
    note: 'Clôture financière automatique — paiement reçu à l’échéance'
  };
  const cashStart = source.indexOf('function makeCashEvents(paymentMap)');
  const cashEnd = source.indexOf('\n  function dateRange', cashStart);
  const cashContext = {
    state: { payments: [payment], reservations: [{ id: 'r1', vehicle_id: 'v1', start_at: '2026-12-03T08:00:00Z', end_at: '2026-12-10T12:00:00+03:00' }] },
    amount: value => Number(value || 0),
    isClosurePayment: row => String(row.note || '').startsWith('Clôture financière automatique')
  };
  vm.runInNewContext(`${source.slice(cashStart, cashEnd)}; globalThis.makeCashEvents = makeCashEvents;`, cashContext);
  const events = cashContext.makeCashEvents(new Map([['r1', [payment]]]));
  assert.equal(events.length, 1);
  assert.equal(events[0].amount, 50000);
  assert.equal(events[0].kind, 'Encaissement à l’échéance');
  assert.equal(events[0].detail, 'non précisé');
  assert.equal(events[0].at, '2026-12-10T12:00:00+03:00');
});


test('la période personnalisée inclut ses deux bornes et la date de fin pilote la plage', () => {
  const helperStart = source.indexOf('  function readFilters()');
  const helperEnd = source.indexOf('  function render()', helperStart);
  const elements = {
    'period-kind': { value: 'range' }, 'period-start': { value: '2026-12-01' },
    'period-end': { value: '2026-12-03' }
  };
  const context = {
    $: id => elements[id], today: () => '2026-12-17',
    localDate: value => String(value).slice(0, 10),
    prettyDate: value => value
  };
  vm.runInNewContext(`${source.slice(helperStart, helperEnd)}; globalThis.helpers = { readFilters, matchesPeriod, dateRange };`, context);
  const { readFilters, matchesPeriod, dateRange } = context.helpers;
  const period = readFilters();
  assert.deepEqual(JSON.parse(JSON.stringify(dateRange(period))), ['2026-12-01', '2026-12-03']);
  assert.equal(matchesPeriod('2026-12-01T00:00:00', period), true);
  assert.equal(matchesPeriod('2026-12-03T23:59:59', period), true);
  assert.equal(matchesPeriod('2026-11-30T23:59:59', period), false);
  assert.equal(matchesPeriod('2026-12-04T00:00:00', period), false);
});

test('le bilan date les contrats à leur fin et la base régularise le solde à cette même échéance', () => {
  assert.match(source, /periodBookings = bookings\.filter\(row => matchesPeriod\(row\.end_at \|\| row\.start_at, period\)\)/);
  assert.match(source, /ensure\(reservation\.end_at \|\| reservation\.start_at, reservation\.vehicle_id\)/);
  const closureSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261217071300_record_overdue_balances_as_received.sql'), 'utf8');
  assert.match(closureSql, /r\.end_at < now\(\)/);
  assert.match(closureSql, /v_balance := greatest\(0, coalesce\(v_row\.total_amount, 0\) - coalesce\(v_paid, 0\)\)/);
  assert.match(closureSql, /v_row\.end_at\s*\n\s*\)/);
  const scheduleSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261217065700_schedule_overdue_reservation_closure.sql'), 'utf8');
  assert.match(scheduleSql, /rentcar-close-overdue-reservations-daily/);
  assert.match(scheduleSql, /'5 21 \* \* \*'/);
});

test('les exports Excel et PDF ne contiennent que durée, facturé et encaissé comme mesures', () => {
  const excel = source.slice(source.indexOf('async function exportExcel()'), source.indexOf('function drawPdfHeader'));
  const pdf = source.slice(source.indexOf('async function exportPdf()'), source.indexOf("$('login-form')"));
  assert.match(excel, /Durée \(jours\)/);
  assert.match(excel, /Facturé \(Ar\)/);
  assert.match(excel, /Encaissé \(Ar\)/);
  assert.doesNotMatch(excel, /Solde propriétaires|Versements propriétaire|Part propriétaire|ownerBalances|payoutRows/);
  assert.match(pdf, /Durée \(jours\)/);
  assert.match(pdf, /Facturé/);
  assert.match(pdf, /Encaissé/);
  assert.doesNotMatch(pdf, /Part propriétaire|Versements propriétaire|ownerBalances|payoutRows/);
});

test('les exports et leurs fichiers sont intitulés « Rapport de location »', () => {
  assert.match(source, /rapport-de-location-/);
  assert.match(source, /RENT CAR SERVICE — RAPPORT DE LOCATION/);
  assert.match(source, /Rapport de location ·/);
  assert.doesNotMatch(source, /rapport-financier|RAPPORT FINANCIER|Rapport financier/);
});

test('les paiements et acomptes historiques des réservations annulées sont exclus de la caisse', () => {
  const payment = { id: 'p-cancelled', reservation_id: 'r-cancelled', amount: 90000, paid_at: '2026-12-10T12:00:00Z' };
  const activePayment = { id: 'p-active', reservation_id: 'r-active', amount: 40000, paid_at: '2026-12-10T12:00:00Z' };
  const state = { payments: [payment, activePayment], reservations: [
    { id: 'r-cancelled', vehicle_id: 'v1', status: 'cancelled', deposit_amount: 100000, start_at: '2026-12-02T12:00:00Z', end_at: '2026-12-03T12:00:00Z' },
    { id: 'r-active', vehicle_id: 'v2', status: 'reserved', deposit_amount: 50000, created_at: '2026-12-01T12:00:00Z', start_at: '2026-12-20T12:00:00Z', end_at: '2026-12-21T12:00:00Z' }
  ] };
  const cashStart = source.indexOf('function makeCashEvents(paymentMap)');
  const cashEnd = source.indexOf('  function dateRange', cashStart);
  const context = { state, amount: value => Number(value || 0), isClosurePayment: () => false };
  vm.runInNewContext(`${source.slice(cashStart, cashEnd)}; globalThis.makeCashEvents = makeCashEvents;`, context);
  const events = context.makeCashEvents(new Map([['r-cancelled', [payment]], ['r-active', [activePayment]]]));
  assert.equal(events.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(events.map(event => event.amount).sort((a, b) => a - b))), [10000, 40000]);
  assert.ok(events.every(event => event.reservation_id !== 'r-cancelled'));
  assert.ok(events.every(event => event.at === '2026-12-21T12:00:00Z'));
});
