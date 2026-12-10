(() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const money = value => `${Math.round(Number(value) || 0).toLocaleString('fr-FR')} Ar`;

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

  function vehicleLabel(vehicle) {
    return vehicle.name || vehicle.nom || [vehicle.make, vehicle.model].filter(Boolean).join(' ') || `Véhicule ${vehicle.uid || ''}`;
  }

  function rateFor(vehicle, zone) {
    if (!vehicle) return null;
    if (zone === 'city') return Number(vehicle.price_per_day || vehicle.price_12h || vehicle.price_24h || 0) || null;
    const mode = zone === 'under_150' ? vehicle.province_under_150_mode : vehicle.province_over_150_mode;
    const price = zone === 'under_150' ? vehicle.province_under_150_price : vehicle.province_over_150_price;
    return mode === 'price' && Number(price || 0) > 0 ? Number(price) : null;
  }

  function addStyles() {
    if (document.getElementById('public-quote-modal-styles')) return;
    const style = document.createElement('style');
    style.id = 'public-quote-modal-styles';
    style.textContent = `
      .public-quote-backdrop{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:16px;background:rgba(8,24,39,.76);overflow-y:auto}
      .public-quote-modal{width:min(760px,100%);max-height:92vh;overflow-y:auto;background:#fff;color:#0b1f33;border:1px solid #d9e2ea;border-radius:18px;padding:24px;box-shadow:0 24px 80px rgba(0,0,0,.28);font-family:Arial,sans-serif}
      .public-quote-modal h2{font-size:24px;margin:0 40px 14px 0;color:#0b1f33}.public-quote-modal h3{font-size:17px;margin:0}
      .public-quote-modal p{line-height:1.5}.public-quote-modal .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
      .public-quote-modal .field{min-width:0}.public-quote-modal .field.full{grid-column:1/-1}
      .public-quote-modal .field label{display:block;font-size:13px;font-weight:700;margin-bottom:5px;color:#536779}
      .public-quote-modal input,.public-quote-modal select{width:100%;min-height:42px;padding:9px 10px;border:1px solid #cdd8e2;border-radius:9px;background:#fff;color:#0b1f33;font:inherit}
      .public-quote-modal .modal-actions{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;margin-top:16px}
      .public-quote-modal .public-quote-status{padding:10px 12px;border-radius:9px;background:#eef5fa;color:#0d5c8f}
      .public-quote-modal .public-quote-status.error{background:#fff1f0;color:#b42318}
      .public-quote-modal .public-quote-close{float:right;border:0;background:#eef3f7;border-radius:50%;width:36px;height:36px;font-size:20px;cursor:pointer;color:#0b1f33}
      .public-quote-modal .quote-lines-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:18px 0 10px;flex-wrap:wrap}
      .public-quote-modal .quote-items{display:grid;gap:12px}.public-quote-modal .quote-item{padding:14px;border:1px solid #d9e2ea;border-radius:12px;background:#f7f9fb}
      .public-quote-modal .quote-item-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;color:#163d5c;font-weight:700}
      .public-quote-modal .quote-item-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      .public-quote-modal .quote-item-total{margin:10px 0 0;padding:9px 11px;border-radius:8px;background:#eef5fa;color:#163d5c;font-weight:700}
      .public-quote-modal .quote-grand-total{margin-top:14px;padding:14px;border:1px solid #e3cb85;border-radius:10px;background:#fff8e5;color:#163d5c;font-weight:700}
      .public-quote-modal .quote-grand-total strong{display:block;margin-top:4px;font-size:20px}
      @media(max-width:560px){.public-quote-modal{padding:18px}.public-quote-modal .form-grid,.public-quote-modal .quote-item-grid{grid-template-columns:1fr}.public-quote-modal .field.full{grid-column:auto}.public-quote-modal .quote-lines-heading .btn{width:100%}}
    `;
    document.head.appendChild(style);
  }

  function openQuoteRequest(preselectedId = '') {
    return loadVehicles().then(allVehicles => {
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
      document.body.insertAdjacentHTML('beforeend', `<div id="public-quote-modal" class="public-quote-backdrop"><section class="public-quote-modal" role="dialog" aria-modal="true" aria-labelledby="public-quote-title"><button type="button" class="public-quote-close" id="public-quote-close-x" aria-label="Fermer">×</button><h2 id="public-quote-title">Demander un devis</h2><p>Ajoutez une ligne par voiture et période. Le prix et la durée sont calculés automatiquement pour chaque ligne, puis additionnés.</p><form id="public-quote-form"><div class="form-grid"><div class="field full"><label for="public-quote-destination">Destination *</label><input id="public-quote-destination" maxlength="250" required placeholder="Ville, région ou itinéraire"></div><div class="field"><label for="public-quote-zone">Zone de tarification *</label><select id="public-quote-zone"><option value="city">Tana et environs</option><option value="under_150">Province jusqu’à 150 km de Tana</option><option value="over_150">Province au-delà de 150 km de Tana</option></select></div><div class="field"><label for="public-quote-name">Nom et prénom *</label><input id="public-quote-name" maxlength="120" required autocomplete="name"></div><div class="field"><label for="public-quote-whatsapp">Téléphone / WhatsApp *</label><input id="public-quote-whatsapp" type="tel" maxlength="32" required placeholder="034 91 207 26" autocomplete="tel"></div></div><div class="quote-lines-heading"><h3>Voitures et périodes</h3><button type="button" class="btn btn-outline" id="public-quote-add-item">+ Ajouter une voiture / période</button></div><div id="public-quote-items" class="quote-items"></div><div id="public-quote-total" class="quote-grand-total" role="status" aria-live="polite">Renseignez une voiture et ses dates pour calculer le total.</div><p id="public-quote-result" class="public-quote-status error" role="status" aria-live="polite" hidden></p><div class="modal-actions"><button type="button" class="btn btn-outline" id="public-quote-cancel">Annuler</button><button type="submit" class="btn btn-primary" id="public-quote-submit">Envoyer ma demande</button></div></form></section></div>`);

      const modal = document.getElementById('public-quote-modal');
      const form = document.getElementById('public-quote-form');
      const zoneSelect = document.getElementById('public-quote-zone');
      const itemsContainer = document.getElementById('public-quote-items');
      const totalBox = document.getElementById('public-quote-total');
      const resultBox = document.getElementById('public-quote-result');
      const submitButton = document.getElementById('public-quote-submit');
      const close = () => modal.remove();
      let nextItemId = 0;

      function getLine(row) {
        const vehicleId = row.querySelector('.public-quote-item-vehicle').value;
        const vehicle = allVehicles.find(item => item.id === vehicleId) || null;
        const startDateValue = row.querySelector('.public-quote-item-start-date').value;
        const startTimeValue = row.querySelector('.public-quote-item-start-time').value;
        const endDateValue = row.querySelector('.public-quote-item-end-date').value;
        const endTimeValue = row.querySelector('.public-quote-item-end-time').value;
        const start = startDateValue && startTimeValue ? new Date(`${startDateValue}T${startTimeValue}`) : null;
        const end = endDateValue && endTimeValue ? new Date(`${endDateValue}T${endTimeValue}`) : null;
        const validPeriod = Boolean(start && end && Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) && end > start);
        const days = validPeriod ? Math.max(1, Math.ceil((end - start) / 86400000)) : 0;
        const zone = zoneSelect.value;
        const rate = rateFor(vehicle, zone);
        const unavailable = Boolean(vehicle && zone !== 'city' && vehicle[`province_${zone}_mode`] === 'unavailable');
        const amount = validPeriod && !unavailable && rate !== null ? rate * days : null;
        return { vehicle, start, end, validPeriod, days, zone, rate, amount, unavailable };
      }

      function refresh() {
        const rows = [...itemsContainer.querySelectorAll('.public-quote-item')];
        const lines = rows.map(row => getLine(row));
        const totalDays = lines.reduce((sum, line) => sum + line.days, 0);
        const knownAmount = lines.reduce((sum, line) => sum + (line.amount ?? 0), 0);
        const hasUnknownRate = lines.some(line => line.days > 0 && line.amount === null);
        const allValid = lines.length > 0 && lines.every(line => line.vehicle && line.validPeriod && !line.unavailable);

        rows.forEach((row, index) => {
          const line = lines[index];
          const title = row.querySelector('.public-quote-item-title');
          if (title) title.textContent = `Voiture / période ${index + 1}`;
          const output = row.querySelector('.public-quote-item-total');
          output.textContent = line.unavailable
            ? 'Cette zone n’est pas disponible pour ce véhicule.'
            : line.days ? `${line.days} jour(s) × ${line.rate ? money(line.rate) : 'tarif sur devis'} / jour = ${line.amount === null ? 'prix à confirmer' : money(line.amount)}`
              : 'Sélectionnez le véhicule et renseignez une période valide.';
          const removeButton = row.querySelector('.public-quote-item-remove');
          if (removeButton) removeButton.disabled = rows.length <= 1;
        });

        if (!allValid) {
          totalBox.textContent = totalDays
            ? `Durée calculée : ${totalDays} jour(s)-véhicule · sous-total chiffré : ${money(knownAmount)}${hasUnknownRate ? ' · un ou plusieurs tarifs restent à confirmer' : ''}. Complétez toutes les lignes.`
            : 'Renseignez une voiture et ses dates pour calculer le total.';
        } else if (hasUnknownRate) {
          totalBox.textContent = `Total : ${totalDays} jour(s)-véhicule · sous-total chiffré : ${money(knownAmount)} · le prix final reste à confirmer pour une ou plusieurs lignes.`;
        } else {
          totalBox.textContent = `Total : ${totalDays} jour(s)-véhicule`;
          const strong = document.createElement('strong');
          strong.textContent = money(knownAmount);
          totalBox.appendChild(strong);
        }
        return { lines, totalDays, totalAmount: hasUnknownRate ? null : knownAmount, hasUnknownRate, allValid };
      }

      function addItem(selectedVehicleId = '') {
        const row = document.createElement('article');
        row.className = 'quote-item public-quote-item';
        const index = itemsContainer.querySelectorAll('.public-quote-item').length + 1;
        const itemId = ++nextItemId;
        const options = allVehicles.map(vehicle => `<option value="${esc(vehicle.id)}" ${vehicle.id === selectedVehicleId ? 'selected' : ''}>${esc(vehicleLabel(vehicle))}${vehicle.uid ? ` — UID-${esc(String(vehicle.uid).padStart(6, '0'))}` : ''}</option>`).join('');
        row.innerHTML = `<div class="quote-item-head"><span class="public-quote-item-title">Voiture / période ${index}</span><button type="button" class="btn btn-outline public-quote-item-remove" aria-label="Retirer cette voiture et période">Retirer</button></div><div class="quote-item-grid"><div class="field"><label for="public-quote-item-vehicle-${itemId}">Véhicule *</label><select id="public-quote-item-vehicle-${itemId}" class="public-quote-item-vehicle" required><option value="">Choisir un véhicule…</option>${options}</select></div><div class="field"><label for="public-quote-start-date-${itemId}">Date de départ *</label><input id="public-quote-start-date-${itemId}" class="public-quote-item-start-date" type="date" required></div><div class="field"><label for="public-quote-item-start-time-${itemId}">Heure de départ *</label><input id="public-quote-item-start-time-${itemId}" class="public-quote-item-start-time" type="time" value="07:00" required></div><div class="field"><label for="public-quote-end-date-${itemId}">Date de retour *</label><input id="public-quote-end-date-${itemId}" class="public-quote-item-end-date" type="date" required></div><div class="field"><label for="public-quote-item-end-time-${itemId}">Heure de retour *</label><input id="public-quote-item-end-time-${itemId}" class="public-quote-item-end-time" type="time" value="18:00" required></div></div><div class="quote-item-total public-quote-item-total" role="status" aria-live="polite">Sélectionnez le véhicule et renseignez une période.</div>`;
        itemsContainer.appendChild(row);
        row.querySelectorAll('input,select').forEach(input => {
          input.addEventListener('input', refresh);
          input.addEventListener('change', refresh);
        });
        row.querySelector('.public-quote-item-remove').addEventListener('click', () => { row.remove(); refresh(); });
        refresh();
        return row;
      }

      document.getElementById('public-quote-add-item').addEventListener('click', () => addItem());
      document.getElementById('public-quote-cancel').addEventListener('click', close);
      document.getElementById('public-quote-close-x').addEventListener('click', close);
      modal.addEventListener('click', event => { if (event.target === modal) close(); });
      modal.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
      zoneSelect.addEventListener('input', refresh);
      zoneSelect.addEventListener('change', refresh);
      const firstRow = addItem(selected?.id || '');
      firstRow.querySelector('.public-quote-item-vehicle').focus();

      form.addEventListener('submit', async event => {
        event.preventDefault();
        const quote = refresh();
        if (!quote.allValid || quote.lines.some(line => !line.vehicle || !line.validPeriod || line.unavailable)) {
          resultBox.hidden = false;
          resultBox.textContent = 'Vérifiez le véhicule et les dates de chaque ligne.';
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
          items: quote.lines.map(line => ({ vehicle_id: line.vehicle.id, start_at: line.start.toISOString(), end_at: line.end.toISOString() })),
          destination: document.getElementById('public-quote-destination').value.trim(),
          zone: zoneSelect.value,
          customer_name: document.getElementById('public-quote-name').value.trim(),
          whatsapp_phone: document.getElementById('public-quote-whatsapp').value.trim()
        };
        try {
          const response = await window.rentCarSupabase.rpc('create_public_quote', { p_payload: payload });
          if (response.error) throw new Error(response.error.message || 'Erreur lors de la création du devis.');
          const row = Array.isArray(response.data) ? response.data[0] : response.data;
          if (!row?.reference) throw new Error('La demande n’a pas pu être enregistrée.');
          const priceLabel = quote.totalAmount === null ? 'Prix final : sur devis pour une ou plusieurs lignes.' : `Total estimatif : ${money(quote.totalAmount)}.`;
          form.innerHTML = `<div class="public-quote-status" role="status"><strong>Demande envoyée.</strong><br>Votre référence : ${esc(row.reference)}.<br>Total : ${quote.totalDays} jour(s)-véhicule · ${esc(priceLabel)}<br>L’équipe Rent Car Service vous transmettra le lien de téléchargement PDF par WhatsApp après traitement.</div><div class="modal-actions"><button type="button" class="btn btn-primary" id="public-quote-done">Fermer</button></div>`;
          document.getElementById('public-quote-done').addEventListener('click', close);
        } catch (error) {
          resultBox.hidden = false;
          resultBox.textContent = `La demande n’a pas pu être enregistrée : ${error.message || 'erreur inconnue'}. Vous pouvez réessayer ou nous contacter par WhatsApp.`;
          submitButton.disabled = false;
          submitButton.textContent = 'Réessayer';
          console.error('Quote request failed:', error);
        }
      });
    }).catch(error => {
      console.error('Quote vehicle list failed to load:', error);
      alert('La liste des véhicules ne peut pas être chargée pour le moment. Réessayez ou contactez-nous par WhatsApp.');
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
