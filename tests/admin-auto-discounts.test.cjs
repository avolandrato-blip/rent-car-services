const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function officePricing() {
  const context = {
    window: {},
    document: { getElementById: () => null, addEventListener: () => {} },
    console,
    Date,
    Math,
    Number,
    String,
    Object,
    Array,
    Set
  };
  vm.runInNewContext(read('admin-enhancements.js'), context);
  return context.window.RentCarOfficePricing;
}

function publicQuoteFunction() {
  const source = read('script.js');
  const start = source.indexOf('const distanceBandConfig =');
  const end = source.indexOf('function updateBookingQuote()', start);
  assert.ok(start >= 0 && end > start, 'calculateur public identifié');
  const controls = {
    'booking-distance-band': { value: '0_30' },
    'booking-delivery': { checked: false },
    'booking-recovery': { checked: false },
    'booking-driver': { checked: false }
  };
  const context = {
    document: { getElementById: id => controls[id] || null },
    window: {}
  };
  vm.runInNewContext(`${source.slice(start, end)}; globalThis.calculate = calculateBookingQuote;`, context);
  return context.calculate;
}

function publicPromoFunctions() {
  const source = read('script.js');
  const start = source.indexOf('function promoEligibility(');
  const end = source.indexOf('function setClientTheme', start);
  assert.ok(start >= 0 && end > start, 'éligibilité promo publique identifiée');
  const context = {};
  vm.runInNewContext(`let activePromo = null; ${source.slice(start, end)}; globalThis.checkPromo = promoEligibility; globalThis.setPromo = value => { activePromo = value; };`, context);
  return { checkPromo: context.checkPromo, setPromo: context.setPromo };
}

test('le calcul admin reprend le calcul client et les seuils des remises de durée', () => {
  const office = officePricing();
  const publicQuote = publicQuoteFunction();
  const vehicle = { price_12h: 100000, price_24h: 150000, price_per_day: 100000, driver_mode: 'without_driver', driver_fee: 30000 };
  const start = new Date('2026-11-01T07:00:00');

  for (const [days, expectedDiscount] of [[1, 0], [2, 0], [4, 0], [5, 15000], [9, 27000], [10, 100000]]) {
    const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
    const admin = office.quote(vehicle, start, end, {});
    const client = publicQuote(vehicle, start.toISOString(), end.toISOString(), 'day');
    assert.equal(admin.days, days);
    assert.equal(admin.durationDiscount, expectedDiscount, `${days} jours`);
    assert.equal(admin.rental, client.rentalAmount, `parité du tarif client à ${days} jours`);
    assert.equal(admin.total, client.total, `parité du total client à ${days} jours`);
  }
});

test('la remise automatique ne s’applique pas avant les seuils et conserve les suppléments', () => {
  const office = officePricing();
  const vehicle = { price_12h: 100000, price_24h: 150000, price_per_day: 100000, driver_mode: 'without_driver', driver_fee: 30000 };
  const start = new Date('2026-11-01T07:00:00');
  const end = new Date(start.getTime() + 5 * 24 * 60 * 60 * 1000);
  const quote = office.quote(vehicle, start, end, { delivery: true, recovery: true, driver: true });
  assert.equal(quote.durationDiscount, 15000);
  assert.equal(quote.deliveryFee, 20000);
  assert.equal(quote.recoveryFee, 20000);
  assert.equal(quote.chauffeurFee, 150000);
  assert.equal(quote.total, quote.rental + quote.deliveryFee + quote.recoveryFee + quote.chauffeurFee);
});

test('un code manuel se calcule sur la base avant remise automatique et reste plafonné', () => {
  const office = officePricing();
  const quote = { days: 5, total: 485000, totalBeforeDiscount: 500000, durationDiscount: 15000 };
  const validPromo = office.promoEligibility(quote, { code: '5JOUR', minimum_days: 5, discount_type: 'percent', discount_value: 10 });
  assert.equal(validPromo.valid, true);
  assert.equal(validPromo.discount, 35000, 'le code remplace la remise automatique de 15 000 Ar');
  assert.equal(validPromo.appliedPromoDiscount, 50000);
  const ineligiblePromo = office.promoEligibility(quote, { code: '10JOUR', minimum_days: 10, discount_type: 'amount', discount_value: 100000 });
  assert.equal(ineligiblePromo.valid, false);
  assert.equal(ineligiblePromo.discount, 0);
  assert.equal(ineligiblePromo.message, 'Le code 10JOUR nécessite au moins 10 jours.');
  assert.equal(office.promoEligibility(quote, { code: 'FIXE', discount_type: 'amount', discount_value: 600000 }).discount, 485000);
  assert.equal(office.promoEligibility(quote, null).discount, 0);
});

test('une période de 13 à 48 h sans tarif 24 h doit être chiffrée plutôt que sous-tarifée', () => {
  const quote = officePricing().quote(
    { price_12h: 100000, price_24h: null },
    new Date('2026-11-01T07:00:00'),
    new Date('2026-11-01T20:00:00'),
    {}
  );
  assert.equal(quote.requiresQuote, true);
  assert.equal(quote.quoteReason, 'Tarif 24 heures non renseigné');
});

test('une longue durée bureau (>48 h) se calcule avec le tarif 12 h × jours, sans tarif 24 h', () => {
  const pricing = officePricing();
  const vehicle = { price_12h: 100000, price_24h: null, price_per_day: 100000, driver_mode: 'with_driver', extra_driver_fee: 30000 };
  const start = new Date('2026-11-01T07:00:00');
  const quote = pricing.quote(vehicle, start, new Date(start.getTime() + 4 * 86400000), { driver: true });
  assert.equal(quote.requiresQuote, false);
  assert.equal(quote.rental, 400000);
  assert.equal(quote.distanceBand, '0_30');
});

test('le choix de distance bureau applique le tarif journalier du palier choisi', () => {
  const pricing = officePricing();
  const vehicle = { price_12h: 100000, price_24h: null, price_per_day: 100000, price_30_100_per_day: 200000, price_over_200_per_day: 300000, driver_mode: 'without_driver', driver_fee: 30000 };
  const start = new Date('2026-11-01T07:00:00');
  const end = new Date(start.getTime() + 2 * 86400000);
  const quote30 = pricing.quote(vehicle, start, end, { distanceBand: '30_100' });
  assert.equal(quote30.requiresQuote, false);
  assert.equal(quote30.distanceBand, '30_100');
  assert.equal(quote30.bandRate, 200000);
  assert.equal(quote30.rental, 400000);
  assert.equal(quote30.distanceLabel, 'Tana -> 100 km');
  const quote200 = pricing.quote(vehicle, start, end, { distanceBand: 'over_200' });
  assert.equal(quote200.rental, 600000);
  const missing = pricing.quote({ price_12h: 100000, driver_mode: 'without_driver' }, start, end, { distanceBand: '100_200' });
  assert.equal(missing.requiresQuote, true);
  assert.equal(missing.quoteReason, 'Tarif de ce palier non renseigné');
});

test('la réservation bureau persiste le palier choisi et le tarif nécessaires au détail de remise de facture', () => {
  const source = read('admin-enhancements.js');
  assert.match(source, /id="office-distance-band"/);
  assert.match(source, /daily_rate:\s*quote\.rate12[\s\S]*rate_12h:\s*quote\.rate12[\s\S]*distance_band:\s*quote\.distanceBand/);
  assert.match(source, /promo_discount:\s*promoState\.appliedPromoDiscount/);
  assert.match(source, /− remise automatique de durée/);
});

test('la majoration partenaire reste entière après les remises automatiques et les promos percent ou forfait', () => {
  const quotePublic = publicQuoteFunction();
  const promo = publicPromoFunctions();
  const start = new Date('2026-11-01T07:00:00');
  const end = new Date(start.getTime() + 5 * 24 * 60 * 60 * 1000);
  const quote = quotePublic({
    price_12h: 130000,
    price_24h: 180000,
    price_per_day: 130000,
    driver_mode: 'without_driver',
    driver_fee: 30000,
    partner_daily_surcharge: 30000
  }, start.toISOString(), end.toISOString(), 'day');

  assert.equal(quote.rentalBaseAmount, 485000, 'la remise automatique s’applique au tarif de base');
  assert.equal(quote.partnerSurcharge, 150000);
  assert.equal(quote.rentalAmount, 635000);
  promo.setPromo({ code: 'POURCENT', discount_type: 'percent', discount_value: 10 });
  assert.equal(promo.checkPromo(quote).appliedPromoDiscount, 50000);
  assert.equal(promo.checkPromo(quote).discount, 35000, 'la promo remplace l’automatique déjà intégré au devis');
  promo.setPromo({ code: 'FIXE', discount_type: 'amount', discount_value: 600000 });
  assert.equal(promo.checkPromo(quote).appliedPromoDiscount, 500000, 'la remise fixe est plafonnée au tarif de base');
  assert.equal(quote.rentalAmount - promo.checkPromo(quote).discount, 150000, 'la majoration quotidienne subsiste et la remise auto est remplacée');
});

test('le mode mensuel conserve le tarif publié sans majoration journalière distincte', () => {
  const quotePublic = publicQuoteFunction();
  const promo = publicPromoFunctions();
  const start = new Date('2026-11-01T07:00:00');
  const end = new Date(start.getTime() + 5 * 24 * 60 * 60 * 1000);
  const quote = quotePublic({ price_12h: 100000, price_24h: 150000, price_per_day: 100000, partner_daily_surcharge: 0 }, start.toISOString(), end.toISOString(), 'day');
  promo.setPromo({ code: 'MENSUEL', discount_type: 'percent', discount_value: 10 });
  assert.equal(quote.rentalAmount, 485000);
  assert.equal(quote.partnerSurcharge, 0);
  assert.equal(promo.checkPromo(quote).discount, 35000, 'le code de 10 % remplace la remise automatique de 3 %');
});

test('à 5 jours le code de 5 % remplace la remise auto de 3 %, à 10 jours l’auto de 10 % reste seule', () => {
  const publicQuote = publicQuoteFunction();
  const promo = publicPromoFunctions();
  const start = new Date('2026-11-01T07:00:00');
  const vehicle = { price_12h: 100000, price_24h: 150000, price_per_day: 100000, driver_mode: 'without_driver' };

  const fiveDays = publicQuote(vehicle, start.toISOString(), new Date(start.getTime() + 5 * 86400000).toISOString(), 'day');
  promo.setPromo({ code: 'FACTURE-5', discount_type: 'percent', discount_value: 5 });
  const fiveDayPromo = promo.checkPromo(fiveDays);
  assert.equal(fiveDays.automaticDiscount, 15000);
  assert.equal(fiveDayPromo.appliedPromoDiscount, 25000);
  assert.equal(fiveDayPromo.discount, 10000);
  assert.equal(fiveDays.total - fiveDayPromo.discount, 475000, 'le tarif final correspond à une seule remise de 5 %');

  const tenDays = publicQuote(vehicle, start.toISOString(), new Date(start.getTime() + 10 * 86400000).toISOString(), 'day');
  const tenDayPromo = promo.checkPromo(tenDays);
  assert.equal(tenDays.automaticDiscount, 100000);
  assert.equal(tenDayPromo.appliedPromoDiscount, 0);
  assert.equal(tenDayPromo.discount, 0);
  assert.equal(tenDays.total - tenDayPromo.discount, 900000, 'la remise automatique de 10 % l’emporte sans consommation du coupon');
});

test('la migration garde les références privées et émet un coupon unique de 5 % après validation d’acompte', () => {
  const sql = read('supabase/migrations/20261222183049_invoice_reference_promos.sql');
  assert.doesNotMatch(sql, /reserved_by_reservation_id IS DISTINCT FROM v_promo\.reserved_by_reservation_id/);
  assert.match(sql, /source_reservation_id uuid REFERENCES public\.reservations\(id\) ON DELETE CASCADE/);
  assert.match(sql, /active = true AND source_reservation_id IS NULL/);
  assert.match(sql, /'Ce code a déjà été utilisé\.'/);
  assert.match(sql, /'Code inexistant ou incorrect/);
  assert.match(sql, /SET active = false, used_at = now\(\), used_by_reservation_id = NEW\.id/);
  assert.match(sql, /VALUES\s*\(NEW\.reference, 'percent', 5, true, 0, NEW\.id, now\(\) \+ interval '3 months'\)/);
  assert.match(sql, /OLD\.invoice_released IS TRUE OR NEW\.invoice_released IS NOT TRUE OR coalesce\(NEW\.deposit_amount, 0\) <= 0/);
  assert.match(sql, /NEW\.booking_group_reference IS DISTINCT FROM NEW\.reference/);
  assert.doesNotMatch(sql, /UPDATE public\.reservations SET status = 'cancelled' WHERE id = v_promo\.reserved_by_reservation_id/);
  assert.match(sql, /IF FOUND AND v_previous_status IS DISTINCT FROM 'cancelled'::public\.reservation_status THEN\s+RAISE EXCEPTION 'Ce code est déjà associé à une réservation en cours/);
  assert.match(sql, /'promo_code', r\.promo_code,[\s\S]*'promo_discount', r\.promo_discount/);
  assert.match(read('script.js'), /catch \(exception\)[\s\S]*La vérification du code est indisponible/);
  assert.match(read('admin-enhancements.js'), /catch \(error\)[\s\S]*La vérification du code est indisponible/);
});
