(() => {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const modal = $('partner-modal');
  const form = $('partner-request-form');
  const vehiclesHost = $('partner-vehicles-list');
  const addVehicleButton = $('partner-add-vehicle');
  if (!modal || !form) return;

  const rateFields = [
    ['partner_price_12h', 'Tarif partenaire 12 h (Ar)', true],
    ['partner_price_24h', 'Tarif partenaire 24 h (Ar)', true],
    ['partner_price_per_day', 'Tarif partenaire par jour (Ar)', true],
    ['partner_price_30_100_per_day', 'Tarif partenaire 30–100 km / jour (Ar)', true],
    ['partner_price_100_200_per_day', 'Tarif partenaire 100–200 km / jour (Ar)', true],
    ['partner_price_over_200_per_day', 'Tarif partenaire >200 km / jour (Ar)', true],
    ['partner_price_driver_per_day', 'Supplément chauffeur / jour (Ar)', true],
    ['partner_price_delivery', 'Livraison (Ar)', true],
    ['partner_price_recovery', 'Récupération (Ar)', true],
  ];
  let vehicleSequence = 0;

  function vehicleMarkup(index) {
    const rateMarkup = rateFields.map(([key, label, required]) => `
      <div class="field"><label for="p2p-${index}-${key}">${label} *
        <input id="p2p-${index}-${key}" data-rate="${key}" type="number" min="0" step="1000" inputmode="numeric" placeholder="Montant en Ar" ${required ? 'required' : ''}>
      </label></div>`).join('');
    return `<article class="partner-vehicle-entry" data-vehicle-index="${index}">
      <div class="partner-vehicle-entry-head"><h3>Véhicule ${index + 1}</h3>
        <button type="button" class="btn btn-outline partner-remove-vehicle" aria-label="Retirer le véhicule ${index + 1}" hidden>Retirer</button></div>
      <div class="partner-vehicle-grid">
        <div class="partner-step-heading partner-vehicle-step"><span>CARACTÉRISTIQUES</span><h4>Décrivez le véhicule</h4><p>Les champs marqués d’un astérisque sont nécessaires.</p></div>
        <div class="field"><label for="p2p-${index}-make">Marque *<input id="p2p-${index}-make" data-field="make" maxlength="80" required></label></div>
        <div class="field"><label for="p2p-${index}-model">Modèle *<input id="p2p-${index}-model" data-field="model" maxlength="100" required></label></div>
        <div class="field"><label for="p2p-${index}-year">Année (facultatif)<input id="p2p-${index}-year" data-field="year" type="number" min="1900" max="${new Date().getFullYear() + 1}" step="1"></label></div>
        <div class="field"><label for="p2p-${index}-seats">Nombre de places *<input id="p2p-${index}-seats" data-field="seats" type="number" min="1" max="30" step="1" required></label></div>
        <div class="field"><label for="p2p-${index}-transmission">Transmission *<input id="p2p-${index}-transmission" data-field="transmission" maxlength="60" required></label></div>
        <div class="field"><label for="p2p-${index}-fuel">Carburant *<input id="p2p-${index}-fuel" data-field="fuel" maxlength="60" required></label></div>
        <div class="field"><label for="p2p-${index}-distance">Distance maximale autorisée *
          <select id="p2p-${index}-distance" data-field="max_distance_km" required><option value="">Choisir…</option><option value="30">30 km</option><option value="100">100 km</option><option value="200">200 km</option><option value="over_200">Plus de 200 km</option></select>
        </label></div>
        <div class="field"><label for="p2p-${index}-gps">GPS installé *
          <select id="p2p-${index}-gps" data-field="gps_installed" required><option value="">Choisir…</option><option value="true">Oui</option><option value="false">Non</option></select>
        </label></div>
        <div class="partner-rate-fields"><span class="partner-section-kicker">TARIFS ET DISPONIBILITÉ</span><h4>Quelles formules souhaitez-vous proposer ?</h4><p>Cochez chaque mode de location accepté. Une option non cochée ne sera pas proposée aux clients. Les tarifs ci-dessous sont ceux du véhicule sans chauffeur; pour l’option avec chauffeur, le supplément chauffeur s’ajoute au tarif de location.</p><div class="partner-driver-options" role="group" aria-label="Modes de location proposés"><label class="partner-driver-option"><input type="checkbox" data-driver-option="without_driver"> <span><strong>Prix sans chauffeur</strong><small>Accepter les demandes de location sans chauffeur.</small></span></label><label class="partner-driver-option"><input type="checkbox" data-driver-option="with_driver"> <span><strong>Prix avec chauffeur</strong><small>Accepter les demandes avec chauffeur, au tarif du véhicule plus le supplément chauffeur.</small></span></label></div><div class="partner-rate-grid">${rateMarkup}</div></div>
      </div>
    </article>`;
  }

  function refreshVehicleControls() {
    const entries = [...(vehiclesHost?.querySelectorAll('.partner-vehicle-entry') || [])];
    entries.forEach((entry, index) => {
      const heading = entry.querySelector('h3');
      if (heading) heading.textContent = `Véhicule ${index + 1}`;
      const remove = entry.querySelector('.partner-remove-vehicle');
      if (remove) {
        remove.hidden = entries.length <= 1;
        remove.setAttribute('aria-label', `Retirer le véhicule ${index + 1}`);
      }
    });
    if (addVehicleButton) addVehicleButton.disabled = entries.length >= 5;
  }

  function addVehicle() {
    if (!vehiclesHost || vehiclesHost.querySelectorAll('.partner-vehicle-entry').length >= 5) return;
    const index = vehicleSequence++;
    vehiclesHost.insertAdjacentHTML('beforeend', vehicleMarkup(index));
    refreshVehicleControls();
  }

  function resetVehicles() {
    if (!vehiclesHost) return;
    vehiclesHost.replaceChildren();
    vehicleSequence = 0;
    addVehicle();
  }

  const setMode = type => {
    const owner = type === 'vehicle-owner' || type === 'vehicle_owner';
    modal.dataset.mode = owner ? 'owner' : 'business';
    $('partner-request-type').value = owner ? 'vehicle_owner' : 'business_quote';
    $('partner-modal-title').textContent = owner ? 'Faisons connaître votre véhicule' : 'Construisons votre offre entreprise';
    $('partner-modal-subtitle').textContent = owner
      ? 'Présentez vos véhicules et vos tarifs proposés : nous étudions votre demande avant validation.'
      : 'Décrivez votre projet de mobilité : nous revenons vers vous avec une solution adaptée à votre volume et votre trajet.';
    $('partner-modal-eyebrow').textContent = owner ? 'PARTENARIAT · VOTRE VÉHICULE' : 'B2B · SOLUTION SUR MESURE';
    $('partner-side-icon').className = owner ? 'fas fa-handshake' : 'fas fa-building';
    $('partner-side-title').innerHTML = owner ? 'Ensemble,<br><strong>allons plus loin</strong>' : 'Votre mobilité,<br><strong>notre priorité</strong>';
    $('partner-side-point-1').textContent = owner ? 'Accompagnement sur mesure' : 'Flotte adaptée à votre activité';
    $('partner-side-point-2').textContent = owner ? 'Réponse rapide' : 'Tarifs avantageux';
    $('partner-side-point-3').textContent = owner ? 'Solution adaptée à vos besoins' : 'Service professionnel';
    $('vehicle-owner-fields').classList.toggle('hidden', !owner);
    $('business-quote-fields').classList.toggle('hidden', owner);
    $('business-company-wrap').classList.toggle('hidden', owner);
    $('business-company').required = !owner;
    [...$('vehicle-owner-fields').querySelectorAll('input,select,textarea,button')].forEach(control => control.disabled = !owner);
    [...$('business-quote-fields').querySelectorAll('input,select,textarea,button')].forEach(control => control.disabled = owner);
  };
  const close = () => { modal.classList.add('hidden'); document.body.style.overflow = ''; };

  document.querySelectorAll('[data-partner-open]').forEach(button => button.addEventListener('click', () => {
    form.reset();
    resetVehicles();
    const result = $('partner-request-result');
    result.textContent = '';
    result.className = 'booking-result';
    setMode(button.dataset.partnerOpen);
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }));
  addVehicleButton?.addEventListener('click', addVehicle);
  vehiclesHost?.addEventListener('click', event => {
    const remove = event.target.closest('.partner-remove-vehicle');
    if (!remove) return;
    remove.closest('.partner-vehicle-entry')?.remove();
    refreshVehicleControls();
  });
  document.querySelectorAll('[data-partner-close]').forEach(button => button.addEventListener('click', close));
  modal.addEventListener('click', event => { if (event.target === modal) close(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !modal.classList.contains('hidden')) close(); });

  function readVehicles() {
    return [...vehiclesHost.querySelectorAll('.partner-vehicle-entry')].map(entry => {
      const value = key => entry.querySelector(`[data-field="${key}"]`)?.value.trim() || '';
      const rates = Object.fromEntries(rateFields.map(([key]) => [key, Number(entry.querySelector(`[data-rate="${key}"]`).value)]));
      const yearValue = value('year');
      return {
        make: value('make'), model: value('model'), year: yearValue ? Number(yearValue) : null,
        seats: Number(value('seats')), transmission: value('transmission'), fuel: value('fuel'),
        max_distance_km: value('max_distance_km'), gps_installed: value('gps_installed') === 'true',
        available_without_driver: entry.querySelector('[data-driver-option="without_driver"]').checked,
        available_with_driver: entry.querySelector('[data-driver-option="with_driver"]').checked,
        ...rates,
      };
    });
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const result = $('partner-request-result');
    const type = $('partner-request-type').value;
    const payload = {
      contact_name: $('partner-name').value.trim(),
      phone: $('partner-phone').value.trim(),
      email: $('partner-email').value.trim() || null,
      message: $('partner-message').value.trim() || null,
    };
    if (type === 'vehicle_owner') {
      const vehicles = readVehicles();
      const unavailable = vehicles.findIndex(vehicle => !vehicle.available_without_driver && !vehicle.available_with_driver);
      if (unavailable !== -1) {
        result.className = 'booking-result booking-error';
        result.textContent = `Véhicule ${unavailable + 1} : cochez au moins une formule de location (avec ou sans chauffeur).`;
        vehiclesHost.querySelectorAll('.partner-vehicle-entry')[unavailable]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (vehicles.length < 1 || vehicles.length > 5) {
        result.className = 'booking-result booking-error';
        result.textContent = 'Ajoutez entre 1 et 5 véhicules.';
        return;
      }
      Object.assign(payload, { duration_months: Number($('partner-duration').value), vehicles });
    } else {
      Object.assign(payload, {
        company_name: $('business-company').value.trim(),
        car_type: $('business-car-type').value.trim(),
        seats: Number($('business-seats').value),
        vehicle_count: Number($('business-count').value),
        duration_days: Number($('business-days').value),
        route: $('business-route').value.trim(),
      });
    }
    const db = window.rentCarSupabase;
    if (!db) { result.textContent = 'Le service est temporairement indisponible. Contactez-nous par WhatsApp.'; return; }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    result.className = 'booking-result';
    result.textContent = 'Envoi en cours…';
    try {
      const saved = await db.rpc('submit_partner_request', {
        p_request: { request_type: type, payload },
      });
      if (saved.error) throw saved.error;
      const requestId = typeof saved.data === 'string' ? saved.data : saved.data?.id;
      if (!requestId) throw new Error('Le serveur n’a pas retourné la référence de la demande.');
      result.className = 'booking-result booking-success';
      result.innerHTML = `Merci. Votre demande a été enregistrée sous la référence <strong>${esc(String(requestId).slice(0, 8).toUpperCase())}</strong>. Nous vous recontacterons rapidement.`;
      form.reset();
      resetVehicles();
      setMode(type);
    } catch (error) {
      result.className = 'booking-result booking-error';
      result.textContent = `Impossible d’enregistrer la demande : ${error.message || 'réessayez plus tard.'}`;
    } finally {
      button.disabled = false;
    }
  });

  resetVehicles();
  setMode('vehicle-owner');
})();
