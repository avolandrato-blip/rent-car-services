const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'admin-enhancements.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261227000000_configurable_booking_departure_dates.sql'), 'utf8');

test('the admin persists an editable inclusive departure-date range with a backwards-compatible minimum', () => {
  assert.match(admin, /settings-booking-departure-min/);
  assert.match(admin, /settings-booking-departure-max/);
  assert.match(admin, /departure_start_min:departureMin/);
  assert.match(admin, /departure_start_max:departureMax\|\|null/);
  assert.match(admin, /settings\.booking\?\.departure_start_min \\|\| '2027-01-15'/);
  assert.match(admin, /departureMax < departureMin/);
});

test('the client applies configured min and max to the first date and every extra period', () => {
  assert.match(html, /id="booking-start-date" type="date" required/);
  assert.match(script, /function applyBookingDepartureDateLimits\(root = document\)/);
  assert.match(script, /input\.min = PUBLIC_BOOKING_START_MIN_DATE/);
  assert.match(script, /input\.max = PUBLIC_BOOKING_START_MAX_DATE/);
  assert.match(script, /function findBookingStartOutsideDateWindow\(segments\)/);
  assert.match(script, /startDate > PUBLIC_BOOKING_START_MAX_DATE/);
  assert.match(script, /applyBookingDepartureDateLimits\(row\)/);
  assert.match(script, /function updateBookingQuote\(\)[\s\S]*?findBookingStartOutsideDateWindow/);
  assert.match(script, /async function submitReservation\(event\)[\s\S]*?findBookingStartOutsideDateWindow/);
});

test('Supabase enforces the configured inclusive departure bounds on anonymous inserts in Madagascar time', () => {
  assert.match(migration, /IF auth\.role\(\) = 'anon'/);
  assert.match(migration, /\{booking,departure_start_min\}/);
  assert.match(migration, /\{booking,departure_start_max\}/);
  assert.match(migration, /NEW\.start_at AT TIME ZONE 'Indian\/Antananarivo'/);
  assert.match(migration, /v_start_date < v_min_date/);
  assert.match(migration, /v_start_date > v_max_date/);
  assert.match(migration, /BEFORE INSERT ON public\.reservations/);
  assert.match(migration, /EXECUTE FUNCTION public\.enforce_public_booking_start_date_cutoff\(\)/);
});
