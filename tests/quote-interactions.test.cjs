const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('le bouton Devis d’une carte de véhicule ouvre le modal avec ce véhicule présélectionné', () => {
  const script = read('quote-interactions.js');
  const page = read('script.js');
  assert.match(page, /onclick="openQuoteForVehicle\('\$\{fleetId\}'\)"/);
  assert.match(script, /window\.openQuoteForVehicle = id => openQuoteRequest\(id\)/);
  assert.match(script, /selected\?\.id/);
});

test('les boutons généraux du site ouvrent le modal et le formulaire recueille destination et période', () => {
  const script = read('quote-interactions.js');
  const page = read('index.html');
  assert.match(page, /id="hero-whatsapp"/);
  assert.match(page, /id="footer-whatsapp"/);
  assert.match(script, /window\.openQuoteRequest = \(\) => openQuoteRequest\(\)/);
  assert.match(script, /public-quote-destination/);
  assert.match(script, /public-quote-start-date/);
  assert.match(script, /public-quote-end-date/);
  assert.match(script, /create_public_quote/);
});

test('le client reçoit une référence et la promesse d’un lien PDF WhatsApp après traitement', () => {
  const script = read('quote-interactions.js');
  assert.match(script, /L’équipe Rent Car Service vous transmettra le lien de téléchargement PDF par WhatsApp après traitement/);
  assert.match(script, /Envoyer ma demande/);
});

test('les demandes de devis et la création des liens restent réservées au super-administrateur', () => {
  const migration = read('20261210_quote_requests_superadmin_rls.sql');
  assert.match(migration, /USING \(public\.is_super_admin\(\)\)/);
  assert.match(migration, /IF NOT public\.is_super_admin\(\) THEN/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.create_quote_access_link\(uuid\) TO authenticated/);
});

test('le lien public requiert un jeton long et le PDF est téléchargé côté client', () => {
  const page = read('quote.html');
  const script = read('quote-view.js');
  assert.match(page, /noindex,nofollow/);
  assert.match(script, /\^\[a-f0-9\]\{64\}\$/i);
  assert.match(script, /get_public_quote_by_token/);
  assert.match(script, /pdf\.save\(file\)/);
});

test('la migration réserve la création de liens au super-administrateur et protège les jetons par hash', () => {
  const sql = read('20261210_quote_request_links.sql');
  assert.match(sql, /extensions\.gen_random_bytes\(32\)/);
  assert.match(sql, /extensions\.digest\(raw_token, 'sha256'\)/);
  assert.match(sql, /profile\.role = 'super_admin'/);
  assert.match(sql, /access_token_expires_at > now\(\)/);
});

test('le modal récupère les véhicules si bookingFleets est encore vide au clic', () => {
  const modal = read('quote-interactions.js');
  const page = read('script.js');
  assert.match(modal, /\[window\.bookingFleets, window\.publicCars\]\.find\(candidate => Array\.isArray\(candidate\) && candidate\.length\)/);
  assert.match(modal, /async function loadVehicles\(\)/);
  assert.match(modal, /from\('public_fleet_vehicles'\)[\s\S]*?eq\('status', 'available'\)/);
  assert.match(modal, /Impossible d’être chargée|ne peut pas être chargée/);
  assert.match(page, /window\.publicCars = publicCars/);
  assert.match(modal, /vehicle\.status === 'available'/);
});

test('le clic au démarrage charge la vue publique quand les deux catalogues client sont vides', async () => {
  let modalHtml = '';
  const elements = new Map();
  const styles = new Map();
  const element = () => ({ value: '', textContent: '', hidden: false, addEventListener() {}, focus() {}, remove() {} });
  const document = {
    head: { appendChild(style) { styles.set(style.id, style); } },
    body: { insertAdjacentHTML(_position, html) { modalHtml = html; } },
    createElement() { return { id: '', textContent: '' }; },
    getElementById(id) {
      if (styles.has(id)) return styles.get(id);
      if (!modalHtml) return null;
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    addEventListener() {}
  };
  const requested = { table: null, filter: null };
  const vehicle = { id: 'vehicle-1', name: 'CAPTIVA', uid: 4, status: 'available' };
  const query = {
    select() { return this; },
    eq(column, value) { requested.filter = [column, value]; return this; },
    order() { return this; },
    limit() { return Promise.resolve({ data: [vehicle], error: null }); }
  };
  const window = {
    bookingFleets: [],
    rentCarSupabase: { from(table) { requested.table = table; return query; } }
  };
  const alerts = [];
  vm.runInNewContext(read('quote-interactions.js'), {
    window,
    document,
    alert: message => alerts.push(message),
    console: { error() {} }
  });

  await window.openQuoteRequest();

  assert.equal(requested.table, 'public_fleet_vehicles');
  assert.deepEqual(requested.filter, ['status', 'available']);
  assert.match(modalHtml, /CAPTIVA/);
  assert.deepEqual(alerts, []);
});
