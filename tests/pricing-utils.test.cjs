const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateRental } = require('../pricing-utils.js');

test('12-hour rate covers rentals up to 12 hours even without a 24-hour rate', () => {
  const quote = calculateRental(80000, null, 12);
  assert.equal(quote.requiresQuote, false);
  assert.equal(quote.rentalAmount, 80000);
  assert.equal(quote.rate24, null);
});

test('missing 24-hour rate marks 13-48 hour durations as quote-only', () => {
  for (const hours of [12.01, 24, 36, 48]) {
    const quote = calculateRental(80000, '', hours);
    assert.equal(quote.requiresQuote, true, `${hours} hours`);
    assert.equal(quote.rentalAmount, null);
  }
});

test('long rentals beyond 48 hours use the 12-hour rate times days, without a 24-hour rate', () => {
  const threeDays = calculateRental(80000, '', 72);
  assert.equal(threeDays.requiresQuote, false);
  assert.equal(threeDays.rentalAmount, 240000);
  assert.equal(calculateRental(80000, '', 120).rentalAmount, 388000);
  assert.equal(calculateRental(80000, null, 240).rentalAmount, 720000);
});

test('entered 24-hour rate is used for 24, 36 and 48 hour calculations', () => {
  assert.equal(calculateRental(80000, 140000, 24).rentalAmount, 140000);
  assert.equal(calculateRental(80000, 140000, 36).rentalAmount, 220000);
  assert.equal(calculateRental(80000, 140000, 48).rentalAmount, 280000);
});

test('long rentals beyond 48 hours use the 12-hour rate times days and duration discounts', () => {
  assert.equal(calculateRental(80000, 140000, 72).rentalAmount, 240000);
  assert.equal(calculateRental(80000, 140000, 120).rentalAmount, 388000);
});

test('invalid duration and missing 12-hour rate fail closed to a quote', () => {
  assert.equal(calculateRental(0, 150000, 24).requiresQuote, true);
  assert.equal(calculateRental(80000, 150000, 0).requiresQuote, true);
});
