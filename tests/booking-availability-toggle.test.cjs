const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const admin = fs.readFileSync(path.join(root, 'admin-enhancements.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261219120000_online_booking_switch.sql'), 'utf8');

test('admin exposes and persists an online booking open/closed setting without losing other settings', () => {
  assert.match(admin, /settings-booking-open/);
  assert.match(admin, /online_open:\$\('settings-booking-open'\)\.value==='true'/);
  assert.match(admin, /\.\.\.existing,\s*header:/);
  assert.match(admin, /settings\.booking\?\.online_open === false \? 'false' : 'true'/);
});

test('the client hides the form when closed and refuses a direct form submission', () => {
  assert.match(client, /setClientBookingAvailability\(siteConfig\.booking\?\.online_open !== false\)/);
  assert.match(client, /form\.classList\.toggle\('hidden', !bookingOnlineOpen\)/);
  assert.match(client, /if \(!bookingOnlineOpen\).*temporarily|if \(!bookingOnlineOpen\).*temporairement/);
  assert.match(client, /booking-closed-notice/);
});

test('Supabase blocks anonymous reservation inserts when the persisted setting is false', () => {
  assert.match(migration, /IF auth\.role\(\) = 'anon' THEN/);
  assert.match(migration, /\{booking,online_open\}/);
  assert.match(migration, /BEFORE INSERT ON public\.reservations/);
  assert.match(migration, /Les réservations en ligne sont temporairement fermées/);
});
