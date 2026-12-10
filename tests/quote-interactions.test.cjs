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

test('les boutons généraux ouvrent le modal et le formulaire recueille destination, coordonnées et périodes', () => {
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

test('le client peut ajouter plusieurs voitures et périodes avec un calcul de total par ligne et global', () => {
  const script = read('quote-interactions.js');
  assert.doesNotMatch(script, /MAX_QUOTE_ITEMS/);
  assert.match(script, /public-quote-add-item/);
  assert.match(script, /itemsContainer\.querySelectorAll\('\.public-quote-item'\)/);
  assert.match(script, /line\.amount === null \? 'prix à confirmer'/);
  assert.match(script, /Total : \$\{totalDays\} jour\(s\)-véhicule/);
  assert.match(script, /items: quote\.lines\.map\(line => \(\{ vehicle_id: line\.vehicle\.id/);
});

test('les demandes multi-lignes sont recalculées côté serveur et conservées dans le PDF sécurisé', () => {
  const migration = read('20261210_quote_multiple_items.sql');
  const admin = read('admin-proforma.js');
  const view = read('quote-view.js');
  assert.match(migration, /ADD COLUMN IF NOT EXISTS items jsonb/);
  assert.match(migration, /jsonb_array_elements\(items_input\)/);
  assert.doesNotMatch(migration, /jsonb_array_length\(items_input\)\s*>\s*\d+/);
  assert.match(migration, /line_total := CASE WHEN rate_value IS NULL THEN NULL ELSE rate_value \* line_days END/);
  assert.match(migration, /'items', coalesce\(q\.items, '\[\]'::jsonb\)/);
  assert.match(admin, /total_amount,items,status/);
  assert.match(admin, /items\.map\(\(line, index\)/);
  assert.match(view, /function quoteItems\(\)/);
  assert.match(view, /Total ligne/);
  assert.match(view, /pdf\.save\(file\)/);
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
  assert.match(modal, /La liste des véhicules ne peut pas être chargée/);
  assert.match(page, /window\.publicCars = publicCars/);
  assert.match(modal, /vehicle\.status === 'available'/);
});

test('le clic précoce charge la flotte puis calcule le prix d’une voiture et période', async () => {
  let modalHtml = '';
  const rows = [];
  const styles = new Map();
  const elements = new Map();
  const simpleElement = () => {
    const element = {
      value: '', hidden: false, disabled: false, children: [], listeners: {},
      addEventListener(type, callback) { (this.listeners[type] ||= []).push(callback); },
      fire(type) { (this.listeners[type] || []).forEach(callback => callback({ target: this })); },
      focus() {}, remove() {}, appendChild(child) { this.children.push(child); }
    };
    Object.defineProperty(element, 'textContent', {
      get() { return this._textContent || ''; },
      set(value) { this._textContent = value; this.children = []; }
    });
    return element;
  };
  const makeControl = value => {
    const listeners = {};
    return {
      value,
      textContent: '',
      disabled: false,
      addEventListener(type, callback) { (listeners[type] ||= []).push(callback); },
      fire(type) { (listeners[type] || []).forEach(callback => callback({ target: this })); },
      focus() {}
    };
  };
  const container = {
    appendChild(row) { rows.push(row); },
    querySelectorAll(selector) { return selector === '.public-quote-item' ? rows : []; }
  };
  const document = {
    head: { appendChild(style) { styles.set(style.id, style); } },
    body: { insertAdjacentHTML(_position, html) { modalHtml = html; } },
    createElement(tag) {
      if (tag === 'style') return { id: '', textContent: '' };
      if (tag === 'strong') return simpleElement();
      const controls = {
        '.public-quote-item-vehicle': makeControl(''),
        '.public-quote-item-start-date': makeControl(''),
        '.public-quote-item-start-time': makeControl('07:00'),
        '.public-quote-item-end-date': makeControl(''),
        '.public-quote-item-end-time': makeControl('18:00'),
        '.public-quote-item-total': simpleElement(),
        '.public-quote-item-remove': makeControl('')
      };
      const row = {
        className: '',
        innerHTML: '',
        querySelector(selector) { return controls[selector] || null; },
        querySelectorAll(selector) { return selector === 'input,select' ? Object.values(controls).slice(0, 5) : []; },
        remove() { const index = rows.indexOf(this); if (index >= 0) rows.splice(index, 1); }
      };
      rows.created = row;
      return row;
    },
    getElementById(id) {
      if (styles.has(id)) return styles.get(id);
      if (!modalHtml) return null;
      if (id === 'public-quote-items') return container;
      if (!elements.has(id)) elements.set(id, simpleElement());
      const element = elements.get(id);
      if (id === 'public-quote-zone' && !element.value) element.value = 'city';
      return element;
    },
    addEventListener() {}
  };
  const requested = { table: null, filter: null };
  const vehicle = { id: 'vehicle-1', name: 'CAPTIVA', uid: 4, status: 'available', price_per_day: 10000 };
  const query = {
    select() { return this; },
    eq(column, value) { requested.filter = [column, value]; return this; },
    order() { return this; },
    limit() { return Promise.resolve({ data: [vehicle], error: null }); }
  };
  const window = { bookingFleets: [], rentCarSupabase: { from(table) { requested.table = table; return query; } } };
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
  assert.match(modalHtml, /public-quote-items/);
  assert.match(rows.created.innerHTML, /CAPTIVA/);
  assert.deepEqual(alerts, []);

  const row = rows[0];
  row.querySelector('.public-quote-item-vehicle').value = 'vehicle-1';
  row.querySelector('.public-quote-item-start-date').value = '2027-01-01';
  row.querySelector('.public-quote-item-end-date').value = '2027-01-03';
  row.querySelector('.public-quote-item-end-time').value = '07:00';
  row.querySelector('.public-quote-item-end-date').fire('input');
  assert.match(row.querySelector('.public-quote-item-total').textContent, /2 jour\(s\)/);
  assert.match(elements.get('public-quote-total').textContent, /2 jour\(s\)-véhicule/);
  assert.match(elements.get('public-quote-total').children[0].textContent, /20.*000 Ar/);

  elements.get('public-quote-add-item').fire('click');
  assert.equal(rows.length, 2);
  const secondRow = rows[1];
  secondRow.querySelector('.public-quote-item-vehicle').value = 'vehicle-1';
  secondRow.querySelector('.public-quote-item-start-date').value = '2027-01-05';
  secondRow.querySelector('.public-quote-item-end-date').value = '2027-01-06';
  secondRow.querySelector('.public-quote-item-end-time').value = '07:00';
  secondRow.querySelector('.public-quote-item-end-date').fire('input');
  assert.match(secondRow.querySelector('.public-quote-item-total').textContent, /10.*000 Ar/);
  assert.match(elements.get('public-quote-total').textContent, /3 jour\(s\)-véhicule/);
  assert.match(elements.get('public-quote-total').children[0].textContent, /30.*000 Ar/);

  row.querySelector('.public-quote-item-remove').fire('click');
  assert.equal(rows.length, 1);
  assert.match(elements.get('public-quote-total').textContent, /1 jour\(s\)-véhicule/);
  assert.match(elements.get('public-quote-total').children[0].textContent, /10.*000 Ar/);

  const zone = elements.get('public-quote-zone');
  zone.value = 'under_150';
  zone.fire('change');
  assert.match(secondRow.querySelector('.public-quote-item-total').textContent, /tarif sur devis/);
  assert.match(elements.get('public-quote-total').textContent, /prix final reste à confirmer/);
});
