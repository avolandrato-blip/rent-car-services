const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
const helperStart = script.indexOf('function formatWhatsAppBookingDate(');
const helperEnd = script.indexOf('function renderPublicCars()', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'les fonctions WhatsApp sont présentes avant le rendu des véhicules');

function loadWhatsAppHelpers(fields, siteConfig) {
  const context = {
    siteConfig,
    document: { getElementById: id => fields[id] || null }
  };
  vm.createContext(context);
  vm.runInContext(`${script.slice(helperStart, helperEnd)}; globalThis.buildWhatsAppReservationUrl = buildWhatsAppReservationUrl;`, context);
  return context.buildWhatsAppReservationUrl;
}

test('le lien WhatsApp utilise le numéro international configuré et préremplit la demande de réservation', () => {
  const fields = {
    'booking-start-date': { value: '2027-02-03' },
    'booking-start-time': { value: '07:00' },
    'booking-end-date': { value: '2027-02-05' },
    'booking-end-time': { value: '18:00' },
    'booking-distance-band': { selectedOptions: [{ textContent: 'Tana -> 100 km' }] },
    'booking-trip-to': { value: 'Antsirabe' }
  };
  const buildUrl = loadWhatsAppHelpers(fields, { footer: { whatsapp: '261 34 91 207 26', telephone: '034 91 207 26' } });
  const url = new URL(buildUrl({ driver_mode: 'with_driver', pricing: { half_day: '100 000 Ar', full_day: '180 000 Ar' } }, 'Toyota Hiace', 'UID-123', { label: 'Disponible' }));
  const message = url.searchParams.get('text');

  assert.equal(url.hostname, 'wa.me');
  assert.equal(url.pathname, '/261349120726');
  assert.match(message, /Véhicule : Toyota Hiace/);
  assert.match(message, /Départ : 03\/02\/2027 à 07:00/);
  assert.match(message, /Retour : 05\/02\/2027 à 18:00/);
  assert.match(message, /destination : Antsirabe/);
  assert.match(message, /Chauffeur : Avec chauffeur/);
  assert.match(message, /Cette demande WhatsApp ne bloque pas le véhicule/);
});

test('le lien WhatsApp demande les dates manquantes et utilise le téléphone comme solution de repli', () => {
  const fields = {
    'booking-start-date': { value: '' },
    'booking-end-date': { value: '' },
    'booking-distance-band': { selectedOptions: [] }
  };
  const buildUrl = loadWhatsAppHelpers(fields, { footer: { telephone: '+261 34 91 207 26' } });
  const url = new URL(buildUrl({}, 'Daewoo Matiz', 'UID-456', { label: 'Choisissez vos dates' }));
  const message = url.searchParams.get('text');

  assert.equal(url.pathname, '/261349120726');
  assert.match(message, /Départ : À préciser/);
  assert.match(message, /Retour : À préciser/);
  assert.match(message, /Autres périodes éventuelles : à préciser/);
});
