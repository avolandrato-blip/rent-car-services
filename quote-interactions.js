(() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const zoneLabel = zone => zone === 'under_150' ? 'Province jusqu’à 150 km de Tana' : zone === 'over_150' ? 'Province au-delà de 150 km de Tana' : 'Tana et environs';

  let quoteVehicleLoadPromise = null;
  let quoteVehiclesFallback = [];

  function vehicles() {
    const groups = [window.bookingFleets, window.publicCars].find(candidate => Array.isArray(candidate) && candidate.length) || [];
    const all = [];
    for (const item of groups) {
      const candidates = Array.isArray(item?.units) ? item.units : [item?.vehicle || item];
      for (const vehicle of candidates) {
        if (vehicle?.id && (!vehicle.status || vehicle.status === 'available') && !all.some(existing => existing.id === vehicle.id)) all.push(vehicle);
      }
    }
    for (const vehicle of quoteVehiclesFallback) {
      if (vehicle?.id && (!vehicle.status || vehicle.status === 'available') && !all.some(existing => existing.id === vehicle.id)) all.push(vehicle);
    }
    return all;
  }

  async function loadVehicles() {
    const current = vehicles();
    if (current.length) return current;
    if (!window.rentCarSupabase) throw new Error('Supabase indisponible');
    if (!quoteVehicleLoadPromise) {
      quoteVehicleLoadPromise = window.rentCarSupabase
        .from('public_fleet_vehicles')
        .select('id,uid,name,make,model,price_per_day,price_12h,price_24h,province_under_150_mode,province_under_150_price,province_over_150_mode,province_over_150_price,status')
        .eq('status', 'available')
        .order('name')
        .limit(1000)
        .then(({ data, error }) => {
          if (error) throw error;
          quoteVehiclesFallback = (data || []).filter(vehicle => vehicle?.id);
        })
        .finally(() => { quoteVehicleLoadPromise = null; });
    }
    await quoteVehicleLoadPromise;
    return vehicles();
  }

  function findVehicle(id) {
    return vehicles().find(vehicle => vehicle.id === id) || null;
  }

  function vehicleLabel(vehicle) {
    return vehicle.name || vehicle.nom || [vehicle.make, vehicle.model].filter(Boolean).join(' ') || `Véhicule ${vehicle.uid || ''}`;
  }

  function rateFor(vehicle, zone) {
    if (!vehicle) return null;
    if (zone === 'city') return Number(vehicle.price_per_day || vehicle.price_12h || vehicle.price_24h || 0) || null;
    const mode = vehicle[`province_${zone}_mode`] || 'quote';
    return mode === 'price' && Number(vehicle[`province_${zone}_price`] || 0) > 0 ? Number(vehicle[`province_${zone}_price`]) : null;
  }

  function addStyles() {
    if (document.getElementById('public-quote-modal-styles')) return;
    const style = document.createElement('style');
    style.id = 'public-quote-modal-styles';
    style.textContent = `
      .public-quote-backdrop{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:16px;background:rgba(8,24,39,.76);overflow-y:auto}
      .public-quote-modal{width:min(700px,100%);max-height:92vh;overflow-y:auto;background:#fff;color:#0b1f33;border:1px solid #d9e2ea;border-radius:18px;padding:24px;box-shadow:0 24px 80px rgba(0,0,0,.28);font-family:Arial,sans-serif}
      .public-quote-modal h2{font-size:24px;margin:0 40px 14px 0;color:#0b1f33}
      .public-quote-modal p{line-height:1.5}.public-quote-modal .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
      .public-quote-modal .field{min-width:0}.public-quote-modal .field.full{grid-column:1/-1}
      .public-quote-modal .field label{display:block;font-size:13px;font-weight:700;margin-bottom:5px;color:#536779}
      .public-quote-modal input,.public-quote-modal select{width:100%;min-height:42px;padding:9px 10px;border:1px solid #cdd8e2;border-radius:9px;background:#fff;color:#0b1f33;font:inherit}
      .public-quote-modal .modal-actions{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;margin-top:16px}
      .public-quote-modal .public-quote-status{padding:10px 12px;border-radius:9px;background:#eef5fa;color:#0d5c8f}
      .public-quote-modal .public-quote-status.error{background:#fff1f0;color:#b42318}
      .public-quote-modal .public-quote-close{float:right;border:0;background:#eef3f7;border-radius:50%;width:36px;height:36px;font-size:20px;cursor:pointer;color:#0b1f33}
      @media(max-width:560px){.public-quote-modal{padding:18px}.public-quote-modal .form-grid{grid-template-columns:1fr}.public-quote-modal .field.full{grid-column:auto}}
    `;
    document.head.appendChild(style);
  }

  async function openQuoteRequest(preselectedId = '') {
    let allVehicles;
    try {
      allVehicles = await loadVehicles();
    } catch (error) {
      console.error('Quote vehicle list failed to load:', error);
      alert('La liste des véhicules ne peut pas être chargée pour le moment. Réessayez ou contactez-nous par WhatsApp.');
      return;
    }
    const selected = preselectedId ? allVehicles.find(vehicle => vehicle.id === preselectedId) || null : null;
    if (preselectedId && !selected) {
      alert('Impossible de retrouver ce véhicule. Actualisez la page puis réessayez.');
      return;
    }
    if (!allVehicles.length) {
      alert('Aucun véhicule n’est actuellement disponible pour une demande de devis. Réessayez plus tard ou contactez-nous par WhatsApp.');
      return;
    }

    addStyles();
    document.getElementById('public-quote-modal')?.remove();
    const options = allVehicles.map(vehicle => `<option value="${esc(vehicle.id)}" ${vehicle.id === selected?.id ? 'selected' : ''}>${esc(vehicleLabel(vehicle))}${vehicle.uid ? ` — UID-${esc(String(vehicle.uid).padStart(6, '0'))}` : ''}</option>`).join('');
    document.body.insertAdjacentHTML('beforeend', `<div id="public-quote-modal" class="public-quote-backdrop"><section class="public-quote-modal" role="dialog" aria-modal="true" aria-labelledby="public-quote-title"><button type="button" class="public-quote-close" id="public-quote-close-x" aria-label="Fermer">×</button><h2 id="public-quote-title">Demander un devis</h2><p>Indiquez le véhicule, votre destination et la période souhaitée. Rent Car Service vous transmettra le lien PDF par WhatsApp après traitement.</p><form id="public-quote-form"><div class="form-grid"><div class="field full"><label for="public-quote-vehicle">Véhicule *</label><select id="public-quote-vehicle" required><option value="">Choisir un véhicule…</option>${options}</select></div><div class="field full"><label for="public-quote-destination">Destination *</label><input id="public-quote-destination" maxlength="250" required placeholder="Ville, région ou itinéraire"></div><div class="field"><label for="public-quote-zone">Zone de tarification *</label><select id="public-quote-zone"><option value="city">Tana et environs</option><option value="under_150">Province jusqu’à 150 km de Tana</option><option value="over_150">Province au-delà de 150 km de Tana</option></select></div><div class="field"><label for="public-quote-start-date">Date de départ *</label><input id="public-quote-start-date" type="date" required></div><div class="field"><label for="public-quote-start-time">Heure de départ *</label><input id="public-quote-start-time" type="time" value="07:00" required></div><div class="field"><label for="public-quote-end-date">Date de retour *</label><input id="public-quote-end-date" type="date" required></div><div class="field"><label for="public-quote-end-time">Heure de retour *</label><input id="public-quote-end-time" type="time" value="18:00" required></div><div class="field"><label for="public-quote-name">Nom et prénom *</label><input id="public-quote-name" maxlength="120" required autocomplete="name"></div><div class="field"><label for="public-quote-whatsapp">Téléphone / WhatsApp *</label><input id="public-quote-whatsapp" type="tel" maxlength="32" required placeholder="034 91 207 26" autocomplete="tel"></div></div><p id="public-quote-total" class="public-quote-status" role="status" aria-live="polite">Sélectionnez un véhicule et renseignez la période.</p><p id="public-quote-result" class="public-quote-status error" role="status" aria-live="polite" hidden></p><div class="modal-actions"><button type="button" class="btn btn-outline" id="public-quote-cancel">Annuler</button><button type="submit" class="btn btn-primary" id="public-quote-submit">Envoyer ma demande</button></div></form></section></div>`);

    const modal = document.getElementById('public-quote-modal');
    const form = document.getElementById('public-quote-form');
    const vehicleSelect = document.getElementById('public-quote-vehicle');
    const zoneSelect = document.getElementById('public-quote-zone');
    const startDate = document.getElementById('public-quote-start-date');
    const startTime = document.getElementById('public-quote-start-time');
    const endDate = document.getElementById('public-quote-end-date');
    const endTime = document.getElementById('public-quote-end-time');
    const resultBox = document.getElementById('public-quote-result');
    const submitButton = document.getElementById('public-quote-submit');
    const close = () => modal.remove();

    const refresh = () => {
      const vehicle = findVehicle(vehicleSelect.value);
      const zone = zoneSelect.value;
      const rate = rateFor(vehicle, zone);
      const start = startDate.value && startTime.value ? new Date(`${startDate.value}T${startTime.value}`) : null;
      const end = endDate.value && endTime.value ? new Date(`${endDate.value}T${endTime.value}`) : null;
      const validPeriod = Boolean(start && end && Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) && end > start);
      const days = validPeriod ? Math.max(1, Math.ceil((end - start) / 86400000)) : 0;
      const unavailable = Boolean(vehicle && zone !== 'city' && vehicle[`province_${zone}_mode`] === 'unavailable');
      const total = document.getElementById('public-quote-total');
      total.textContent = unavailable
        ? 'Cette zone n’est pas disponible pour ce véhicule.'
        : days ? (rate ? `Total indicatif : ${(rate * days).toLocaleString('fr-FR')} Ar (${days} jour(s))` : `Durée estimée : ${days} jour(s) — tarif sur devis`)
          : 'Renseignez des dates et heures valides pour calculer la durée.';
      return { vehicle, zone, rate, days, unavailable, validPeriod, start, end };
    };

    [vehicleSelect, zoneSelect, startDate, startTime, endDate, endTime].forEach(input => input.addEventListener('input', refresh));
    document.getElementById('public-quote-cancel').addEventListener('click', close);
    document.getElementById('public-quote-close-x').addEventListener('click', close);
    modal.addEventListener('click', event => { if (event.target === modal) close(); });
    modal.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
    vehicleSelect.focus();
    refresh();

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const quote = refresh();
      if (quote.unavailable || !quote.vehicle || !quote.validPeriod || !quote.days) {
        resultBox.hidden = false;
        resultBox.textContent = quote.unavailable ? 'Cette zone n’est pas disponible pour ce véhicule.' : 'Vérifiez le véhicule, la destination et les dates.';
        return;
      }
      if (!window.rentCarSupabase) {
        resultBox.hidden = false;
        resultBox.textContent = 'Le service de devis est momentanément indisponible. Réessayez ou contactez-nous par WhatsApp.';
        return;
      }
      submitButton.disabled = true;
      submitButton.textContent = 'Envoi en cours…';
      resultBox.hidden = true;
      const payload = {
        vehicle_id: quote.vehicle.id,
        destination: document.getElementById('public-quote-destination').value.trim(),
        start_at: quote.start.toISOString(),
        end_at: quote.end.toISOString(),
        customer_name: document.getElementById('public-quote-name').value.trim(),
        whatsapp_phone: document.getElementById('public-quote-whatsapp').value.trim(),
        zone: quote.zone
      };
      try {
        const response = await window.rentCarSupabase.rpc('create_public_quote', { p_payload: payload });
        if (response.error) throw new Error(response.error.message || 'Erreur lors de la création du devis.');
        const row = Array.isArray(response.data) ? response.data[0] : response.data;
        if (!row?.reference) throw new Error('La demande n’a pas pu être enregistrée.');
        form.innerHTML = `<div class="public-quote-status" role="status"><strong>Demande envoyée.</strong><br>Votre référence : ${esc(row.reference)}.<br>L’équipe Rent Car Service vous transmettra le lien de téléchargement PDF par WhatsApp après traitement.</div><div class="modal-actions"><button type="button" class="btn btn-primary" id="public-quote-done">Fermer</button></div>`;
        document.getElementById('public-quote-done').addEventListener('click', close);
      } catch (error) {
        resultBox.hidden = false;
        resultBox.textContent = `La demande n’a pas pu être enregistrée : ${error.message || 'erreur inconnue'}. Vous pouvez réessayer ou nous contacter par WhatsApp.`;
        submitButton.disabled = false;
        submitButton.textContent = 'Réessayer';
        console.error('Quote request failed:', error);
      }
    });
  }

  window.openQuoteForVehicle = id => openQuoteRequest(id);
  window.openQuoteRequest = () => openQuoteRequest();
  document.addEventListener('DOMContentLoaded', () => {
    ['hero-whatsapp', 'footer-whatsapp'].forEach(id => {
      const link = document.getElementById(id);
      if (!link) return;
      link.addEventListener('click', event => {
        event.preventDefault();
        openQuoteRequest();
      });
      link.setAttribute('href', '#quote-request');
      link.removeAttribute('target');
    });
  });
})();
