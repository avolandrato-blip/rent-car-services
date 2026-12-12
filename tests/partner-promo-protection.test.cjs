const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261212130000_partner_per_booking_fee.sql'), 'utf8');
const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');

test('la RPC serveur sépare le tarif partenaire de base de la majoration journalière', () => {
  assert.match(migration, /IF v_compensation_mode = 'per_booking' THEN v_daily_surcharge := 30000/);
  assert.match(migration, /v_surcharge_total := v_daily_surcharge \* v_days/);
  assert.match(migration, /v_base_total := v_rental \+ v_delivery \+ v_recovery \+ v_chauffeur \+ v_surcharge_total/);
  assert.match(migration, /v_promo_basis := CASE WHEN v_daily_surcharge > 0 THEN v_rental ELSE v_base_total END/);
  assert.match(migration, /least\(v_promo_basis, greatest\(0, v_discount\)\)/);
  assert.match(migration, /v_total := greatest\(0, v_base_total - v_discount\)/);
});

test('la vue publique fournit une majoration journalière uniquement au mode per_booking', () => {
  assert.match(migration, /CASE WHEN ap\.partner_compensation_mode = 'per_booking' THEN 30000::numeric ELSE 0::numeric END AS partner_daily_surcharge/);
  assert.match(migration, /LEFT JOIN public\.account_profiles ap[\s\S]*ap\.user_id = v\.owner_user_id AND ap\.role = 'partner'/);
  assert.equal((script.match(/uid,partner_daily_surcharge/g) || []).length, 2, 'la flotte et le formulaire récupèrent le même indicateur');
});

test('le devis partenaire n’ajoute pas de seconde marge forfaitaire au total', () => {
  assert.match(migration, /v_rental\+v_delivery\+v_recovery\+v_chauffeur;/);
  assert.doesNotMatch(migration, /v_partner_booking_fee|partnerFee|forfait unique/);
  assert.match(migration, /greatest\(0,v_rate12-v_daily_surcharge\)\*2\+v_daily_surcharge/);
  assert.match(migration, /CASE WHEN v_rate24 IS NULL THEN 0 ELSE v_rate24 \+ v_daily_surcharge END/);
});
