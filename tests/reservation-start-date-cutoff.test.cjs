const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261219103000_public_booking_start_date_cutoff.sql'), 'utf8');

test('the main public start date and every additional period use the January 15, 2027 minimum', () => {
  assert.match(html, /id="booking-start-date" type="date" min="2027-01-15" required/);
  assert.match(html, /réservations en ligne sont acceptées pour une date de départ à partir du 15 janvier 2027/i);
  assert.match(script, /data-period-start-date type="date" min="\$\{PUBLIC_BOOKING_START_MIN_DATE\}" required/);
  assert.match(script, /const PUBLIC_BOOKING_START_MIN_DATE = '2027-01-15'/);
});

test('the quote and final submission reject every early start date, including extra periods', () => {
  assert.match(script, /function findBookingStartBeforeMinimum\(segments\)[\s\S]*?period\.start\.slice\(0, 10\) < PUBLIC_BOOKING_START_MIN_DATE/);
  assert.match(script, /function updateBookingQuote\(\)[\s\S]*?findBookingStartBeforeMinimum\(aggregate\.segments\)[\s\S]*?Date de départ trop tôt/);
  assert.match(script, /async function submitReservation\(event\)[\s\S]*?findBookingStartBeforeMinimum\(aggregate\.segments\)[\s\S]*?Corrigez toutes les périodes concernées/);
});

test('Supabase enforces the cutoff for anonymous inserts in Madagascar time only', () => {
  assert.match(migration, /IF auth\.role\(\) = 'anon'/);
  assert.match(migration, /NEW\.start_at AT TIME ZONE 'Indian\/Antananarivo'/);
  assert.match(migration, /< DATE '2027-01-15'/);
  assert.match(migration, /BEFORE INSERT ON public\.reservations/);
  assert.match(migration, /EXECUTE FUNCTION public\.enforce_public_booking_start_date_cutoff\(\)/);
});
