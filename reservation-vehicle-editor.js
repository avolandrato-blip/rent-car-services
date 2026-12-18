(() => {
  const db = window.rentCarSupabase;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const money = value => `${Math.round(Number(value || 0)).toLocaleString('fr-FR')} Ar`;
  const vehicleLabel = vehicle => vehicle?.name || [vehicle?.make, vehicle?.model].filter(Boolean).join(' ') || 'Voiture sans nom';

  function localDateTimeValue(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function estimateForVehicle(reservation, vehicle) {
    const start = new Date(reservation.start_at);
    const end = new Date(reservation.end_at);
    const hours = (end - start) / 3600000;
    if (!Number.isFinite(hours) || hours <= 0) return null;
    const days = Math.max(1, Number(reservation.days) || Math.ceil(hours / 24));
    const rate12 = Number(vehicle.price_12h || vehicle.price_per_day || 0);
    const rate24 = Number(vehicle.price_24h || 0);
    const band = reservation.distance_band || '0_30';
    let rental = 0;
    if (band === '0_30') {
      if (hours <= 12) rental = rate12;
      else if (hours <= 24) rental = rate24 || rate12 * 2;
      else if (hours <= 36) rental = (rate24 || rate12 * 2) + rate12;
      else if (hours <= 48) rental = (rate24 || rate12 * 2) * 2;
      else {
        rental = rate12 * days;
        rental = Math.round(rental * (days >= 10 ? 0.9 : days >= 5 ? 0.97 : 1));
      }
    } else {
      const key = band === '30_100' ? 'price_30_100_per_day' : band === '100_200' ? 'price_100_200_per_day' : 'price_over_200_per_day';
      rental = Number(vehicle[key] || 0) * days;
    }
    if (!rental && Number(reservation.total_amount || 0)) return null;
    const delivery = Number(reservation.delivery_fee || 0);
    const recovery = Number(reservation.recovery_fee || 0);
    const extraDriver = reservation.extra_driver_requested === true;
    const driverRate = vehicle.driver_mode === 'with_driver' ? Number(vehicle.extra_driver_fee || 0) : Number(vehicle.driver_fee || 30000);
    const chauffeur = extraDriver ? driverRate * days : 0;
    const total = Math.max(0, rental + delivery + recovery + chauffeur - Number(reservation.promo_discount || 0));
    return { total, days, rate12, rate24, chauffeur, rental };
  }

  function overlapsReservation(vehicleId, reservation, allReservations, maintenance) {
    const overlaps = row => row.vehicle_id === vehicleId && new Date(row.start_at) < new Date(reservation.end_at) && new Date(row.end_at) > new Date(reservation.start_at);
    return (allReservations || []).some(row => row.id !== reservation.id && ['pre_reserved', 'reserved', 'completed'].includes(row.status) && overlaps(row))
      || (maintenance || []).some(row => overlaps(row));
  }

  function canReleaseVehicle(vehicleId, reservation, allReservations, maintenance) {
    return !overlapsReservation(vehicleId, reservation, (allReservations || []).filter(row => row.id !== reservation.id), maintenance);
  }

  window.RentCarVehiclePricing = { estimateForVehicle, overlapsReservation, canReleaseVehicle };

  function availableVehicles(reservation) {
    const rows = typeof vehicles !== 'undefined' ? vehicles : [];
    const allReservations = typeof window.reservations !== 'undefined' ? window.reservations : (typeof reservations !== 'undefined' ? reservations : []);
    const maintenance = typeof maintenances !== 'undefined' ? maintenances : [];
    return rows.filter(vehicle => {
      if (vehicle.id === reservation.vehicle_id || ['inactive', 'maintenance', 'contract_ended', 'sold'].includes(vehicle.status)) return vehicle.id === reservation.vehicle_id;
      return !overlapsReservation(vehicle.id, reservation, allReservations, maintenance);
    }).sort((a, b) => vehicleLabel(a).localeCompare(vehicleLabel(b), 'fr'));
  }

  function ensureStyles() {
    if (document.getElementById('reservation-vehicle-editor-styles')) return;
    const style = document.createElement('style');
    style.id = 'reservation-vehicle-editor-styles';
    style.textContent = '#reservation-vehicle-editor-backdrop .admin-modal{width:min(680px,100%)}#reservation-vehicle-editor-backdrop .vehicle-summary{padding:12px;border-radius:10px;background:#f4f8fb;margin:12px 0;line-height:1.55}#reservation-vehicle-editor-backdrop .vehicle-help{font-size:12px;color:#66788a;margin-top:5px}#reservation-vehicle-editor-backdrop .modal-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}';
    document.head.appendChild(style);
  }

  window.openReservationVehicleEditor = function (id) {
    const reservation = (typeof reservations !== 'undefined' ? reservations : []).find(row => row.id === id);
    if (!reservation) return alert('Réservation introuvable. Actualisez le tableau.');
    if (!['pre_reserved', 'reserved', 'completed'].includes(reservation.status)) return alert('Cette réservation ne peut pas changer de véhicule dans son état actuel.');
    const options = availableVehicles(reservation);
    if (!options.length) return alert('Aucun véhicule disponible sur cette période.');
    ensureStyles();
    document.getElementById('reservation-vehicle-editor-backdrop')?.remove();
    const paid = Math.max(Number(reservation.deposit_amount || 0), typeof paidFor === 'function' ? paidFor(reservation) : 0);
    const current = (typeof vehicles !== 'undefined' ? vehicles : []).find(vehicle => vehicle.id === reservation.vehicle_id) || {};
    document.body.insertAdjacentHTML('beforeend', `<div id="reservation-vehicle-editor-backdrop" class="admin-modal-backdrop"><div class="admin-modal" role="dialog" aria-modal="true" aria-labelledby="reservation-vehicle-editor-title"><h2 id="reservation-vehicle-editor-title">Remplacer la voiture en cas de panne</h2><p class="muted"><strong>${esc(reservation.reference || 'Réservation')}</strong> — ${esc(reservation.customer_name || 'Client')}</p><div class="vehicle-summary">Véhicule actuel : <strong>${esc(vehicleLabel(current))}</strong><br>Acompte et paiements conservés : <strong>${money(paid)}</strong><br><span id="reservation-vehicle-price-summary">Sélectionnez une nouvelle voiture pour voir le nouveau total.</span></div><form id="reservation-vehicle-editor-form"><div class="field"><label for="reservation-vehicle-select">Nouvelle voiture</label><select id="reservation-vehicle-select">${options.map(vehicle => `<option value="${esc(vehicle.id)}">${esc(vehicleLabel(vehicle))} — ${esc(vehicle.registration_number || 'Plaque non renseignée')}</option>`).join('')}</select></div><p class="vehicle-help">Le total, le tarif journalier et les éventuels frais chauffeur sont recalculés selon la nouvelle voiture. L’acompte déjà payé ne sera pas modifié.</p><p id="reservation-vehicle-editor-status" class="notice" role="status" aria-live="polite" hidden></p><div class="modal-actions"><button type="button" class="btn outline" id="reservation-vehicle-editor-cancel">Annuler</button><button type="submit" class="btn primary" id="reservation-vehicle-editor-save">Enregistrer le remplacement</button></div></form></div></div>`);
    const modal = document.getElementById('reservation-vehicle-editor-backdrop');
    const select = document.getElementById('reservation-vehicle-select');
    const summary = document.getElementById('reservation-vehicle-price-summary');
    const status = document.getElementById('reservation-vehicle-editor-status');
    const save = document.getElementById('reservation-vehicle-editor-save');
    const refreshEstimate = () => {
      const vehicle = options.find(item => item.id === select.value);
      const estimate = vehicle && estimateForVehicle(reservation, vehicle);
      if (!estimate) { summary.textContent = 'Tarif indisponible pour cette période : cette voiture doit être chiffrée manuellement.'; return; }
      summary.textContent = `Nouveau total estimé : ${money(estimate.total)} · ${estimate.days} jour(s) · acompte conservé : ${money(paid)}.`;
      save.disabled = estimate.total < paid;
      if (estimate.total < paid) { status.hidden = false; status.textContent = `Le nouveau total (${money(estimate.total)}) est inférieur à l’acompte déjà payé (${money(paid)}). Choisissez une autre voiture.`; }
      else if (status.textContent.startsWith('Le nouveau total')) status.hidden = true;
    };
    select.addEventListener('change', refreshEstimate);
    document.getElementById('reservation-vehicle-editor-cancel').onclick = () => modal.remove();
    modal.addEventListener('click', event => { if (event.target === modal) modal.remove(); });
    refreshEstimate();
    document.getElementById('reservation-vehicle-editor-form').onsubmit = async event => {
      event.preventDefault();
      const vehicle = options.find(item => item.id === select.value);
      const estimate = vehicle && estimateForVehicle(reservation, vehicle);
      if (!vehicle || !estimate) { status.hidden = false; status.textContent = 'Le tarif de cette voiture ne peut pas être calculé automatiquement.'; return; }
      if (estimate.total < paid) { status.hidden = false; status.textContent = `Le nouveau total doit rester supérieur ou égal à l’acompte déjà payé (${money(paid)}).`; return; }
      save.disabled = true; status.hidden = false; status.textContent = 'Remplacement et recalcul financier en cours…';
      const payload = { vehicle_id: vehicle.id, daily_rate: estimate.rate12, rate_12h: estimate.rate12, rate_24h: estimate.rate24 || null, chauffeur_fee: estimate.chauffeur, total_amount: estimate.total, deposit_amount: Number(reservation.deposit_amount || 0), payment_status: paid <= 0 ? 'pending' : (paid >= estimate.total ? 'paid' : 'partial'), extra_fees: Number(reservation.delivery_fee || 0) + Number(reservation.recovery_fee || 0) + estimate.chauffeur, updated_at: new Date().toISOString() };
      const result = await db.from('reservations').update(payload).eq('id', reservation.id).select('id,vehicle_id,total_amount,deposit_amount').maybeSingle();
      if (result.error || !result.data) { status.textContent = `Remplacement impossible : ${result.error?.message || 'aucune réservation mise à jour'}`; save.disabled = false; return; }
      const allReservations = typeof window.reservations !== 'undefined' ? window.reservations : [];
      const allMaintenance = typeof window.maintenances !== 'undefined' ? window.maintenances : [];
      const oldCanBeReleased = canReleaseVehicle(reservation.vehicle_id, reservation, allReservations, allMaintenance);
      const oldStatusUpdate = oldCanBeReleased
        ? db.from('vehicles').update({ status: 'available' }).eq('id', reservation.vehicle_id).eq('status', 'reserved')
        : Promise.resolve({ error: null });
      const newStatusUpdate = db.from('vehicles').update({ status: 'reserved' }).eq('id', vehicle.id).eq('status', 'available');
      const [oldStatusResult, newStatusResult] = await Promise.all([oldStatusUpdate, newStatusUpdate]);
      if (oldStatusResult.error || newStatusResult.error) console.warn('Réservation remplacée, mais les statuts de flotte n’ont pas tous été synchronisés.', oldStatusResult.error || newStatusResult.error);
      status.textContent = `Voiture remplacée par ${vehicleLabel(vehicle)}. Acompte conservé à ${money(paid)}.`;
      try { await window.refreshAll?.(); } catch (error) { console.error('Reservation vehicle changed but refresh failed:', error); }
      window.setTimeout(() => modal.remove(), 500);
    };
  };
})();
