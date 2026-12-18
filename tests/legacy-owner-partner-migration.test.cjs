const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('le formulaire Flotte ne propose plus les coordonnées propriétaires historiques', () => {
  const html = read('admin.html');
  for (const id of ['v-owner-name', 'v-owner-first-name', 'v-owner-phone', 'v-owner-address', 'v-owner-nif', 'v-owner-stat']) {
    assert.doesNotMatch(html, new RegExp(`id=["']${id}["']`));
  }
});

test('modifier un véhicule ne réécrit pas ni ne supprime ses données propriétaires historiques', () => {
  const admin = read('morning-changes.js');
  for (const field of ['owner_name:', 'owner_first_name:', 'owner_phone:', 'owner_address:', 'owner_nif:', 'owner_stat:', 'owner_whatsapp_enabled:']) {
    assert.doesNotMatch(admin, new RegExp(field.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')));
  }
  assert.match(admin, /owner_rate/);
});

test('création de partenaires legacy réservée au super-admin et conserve les données historiques', () => {
  const fn = read('supabase/functions/manage-partner-account/index.ts');
  assert.match(fn, /body\.action === "create_legacy_owner_accounts"/);
  assert.match(fn, /caller\.rpc\("is_super_admin"\)/);
  assert.match(fn, /owner_user_id: userId/);
  assert.match(fn, /owner_name/);
  assert.match(fn, /owner_first_name/);
  assert.match(fn, /partner_initial_credentials/);
  assert.match(fn, /initial_password: initialPassword/);
});
