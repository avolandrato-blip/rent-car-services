(() => {
  'use strict';
  const db = window.rentCarSupabase;
  const $ = id => document.getElementById(id);
  const CLOSURE_NOTE = 'Clôture financière automatique';
  const state = { user: null, vehicles: [], rates: [], reservations: [], payments: [], payouts: [], settings: {}, logoUrl: 'images/logo.png', logoDataUrl: null };
  let currentReport = null;
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const amount = value => Number(value || 0);
  const money = value => `${Math.round(Number(value || 0)).toLocaleString('fr-FR')} Ar`;
  const localDate = value => {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const prettyDate = value => value ? new Date(value).toLocaleDateString('fr-FR') : '—';
  const vehicleLabel = vehicle => vehicle?.name || [vehicle?.make, vehicle?.model].filter(Boolean).join(' ') || 'Voiture sans nom';
  const today = () => localDate(new Date());
  const byReservation = () => {
    const map = new Map();
    state.payments.forEach(payment => {
      if (!map.has(payment.reservation_id)) map.set(payment.reservation_id, []);
      map.get(payment.reservation_id).push(payment);
    });
    return map;
  };
  const paymentsByReservation = byReservation;
  const paidFor = (reservation, paymentMap = paymentsByReservation()) => Math.max(
    amount(reservation.deposit_amount),
    (paymentMap.get(reservation.id) || []).reduce((sum, payment) => sum + amount(payment.amount), 0)
  );
  const isClosurePayment = payment => String(payment.note || '').startsWith(CLOSURE_NOTE);

  async function fetchAll(table, columns, orderColumn) {
    const results = [];
    const pageSize = 1000;
    for (let offset = 0; offset < 10000; offset += pageSize) {
      let query = db.from(table).select(columns);
      if (orderColumn) query = query.order(orderColumn, { ascending: true, nullsFirst: false });
      const { data, error } = await query.range(offset, offset + pageSize - 1);
      if (error) throw error;
      results.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    return results;
  }

  function showStatus(message, kind = '') {
    const node = $('page-status');
    node.textContent = message;
    node.className = `notice ${kind}`.trim();
  }

  function fillVehicleSelects() {
    const sorted = state.vehicles.slice().sort((a, b) => vehicleLabel(a).localeCompare(vehicleLabel(b), 'fr'));
    $('vehicle-filter').innerHTML = '<option value="all">Toutes les voitures</option>' + sorted.map(vehicle => `<option value="${escapeHtml(vehicle.id)}">${escapeHtml(vehicleLabel(vehicle))}${vehicle.registration_number ? ` · ${escapeHtml(vehicle.registration_number)}` : ''}</option>`).join('');
    $('payout-vehicle').innerHTML = sorted.map(vehicle => `<option value="${escapeHtml(vehicle.id)}">${escapeHtml(vehicleLabel(vehicle))}${vehicle.registration_number ? ` · ${escapeHtml(vehicle.registration_number)}` : ''}</option>`).join('') || '<option value="">Aucune voiture enregistrée</option>';
  }

  function readFilters() {
    const kind = $('period-kind').value;
    if (kind === 'month') return { kind, value: $('period-month').value || today().slice(0, 7) };
    if (kind === 'year') return { kind, value: String($('period-year').value || today().slice(0, 4)) };
    return { kind: 'day', value: $('period-date').value || today() };
  }

  function matchesPeriod(value, period) {
    const key = localDate(value);
    if (!key) return false;
    return period.kind === 'year' ? key.startsWith(`${period.value}-`) : period.kind === 'month' ? key.startsWith(`${period.value}-`) : key === period.value;
  }

  function bucketFor(value, period) {
    const key = localDate(value);
    if (!key) return 'Date non renseignée';
    if (period.kind === 'year') return key.slice(0, 7);
    return key;
  }

  function bucketLabel(key, period) {
    if (key === 'Date non renseignée') return key;
    if (period.kind === 'year' && /^\d{4}-\d{2}$/.test(key)) {
      const [year, month] = key.split('-').map(Number);
      return new Date(year, month - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    }
    return prettyDate(`${key}T12:00:00`);
  }

  function ownerRatesFor(reservation, rateMap, vehicleMap) {
    const vehicleRates = rateMap.get(reservation.vehicle_id) || {};
    const mode = reservation.with_driver ? 'with_driver' : 'without_driver';
    const term12 = mode === 'with_driver' ? vehicleRates.owner_rate_12h_with_driver : vehicleRates.owner_rate_12h_without_driver;
    const term24 = mode === 'with_driver' ? vehicleRates.owner_rate_24h_with_driver : vehicleRates.owner_rate_24h_without_driver;
    const snapshot12 = reservation.owner_rate_12h;
    const snapshot24 = reservation.owner_rate_24h;
    return {
      rate12: amount(snapshot12) > 0 ? amount(snapshot12) : amount(term12),
      rate24: amount(snapshot24) > 0 ? amount(snapshot24) : amount(term24),
      vehicle: vehicleMap.get(reservation.vehicle_id)
    };
  }

  function reservationDays(reservation) {
    const savedDays = Number(reservation.days);
    if (Number.isFinite(savedDays) && savedDays > 0) return Math.ceil(savedDays);
    const start = new Date(reservation.start_at).getTime();
    const end = new Date(reservation.end_at).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
    return Math.max(1, Math.ceil((end - start) / 86400000));
  }

  function ownerCost(reservation, rates) {
    const rate12 = amount(rates.rate12), rate24 = amount(rates.rate24);
    const start = new Date(reservation.start_at).getTime();
    const end = new Date(reservation.end_at).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    const days = reservationDays(reservation);
    if (!days) return null;
    if (rate24 > 0) return rate24 * days;
    const hours = Math.ceil((end - start) / 3600000);
    return days === 1 && hours <= 12 && rate12 > 0 ? rate12 : null;
  }

  function reservationDiscount(reservation) {
    return Math.max(0, amount(reservation.promo_discount) + amount(reservation.manual_discount_amount));
  }

  function ownerShareAfterDiscount(reservation, rates) {
    const shareBeforeDiscount = ownerCost(reservation, rates);
    return shareBeforeDiscount === null ? null : shareBeforeDiscount - reservationDiscount(reservation);
  }

  function makeCashEvents(paymentMap) {
    const events = [];
    for (const payment of state.payments) {
      const paymentAtExpiry = isClosurePayment(payment);
      events.push({
        id: payment.id,
        reservation_id: payment.reservation_id,
        vehicle_id: state.reservations.find(row => row.id === payment.reservation_id)?.vehicle_id,
        at: payment.paid_at || payment.created_at,
        amount: amount(payment.amount),
        kind: paymentAtExpiry ? 'Encaissement à l’échéance' : 'Encaissement',
        detail: payment.method || 'Mode non précisé'
      });
    }
    // Anciennes réservations peuvent avoir un acompte dans deposit_amount sans ligne payments.
    // La différence est conservée avec la date de création comme date estimée, sans double comptage.
    for (const reservation of state.reservations) {
      const rows = paymentMap.get(reservation.id) || [];
      const sumRows = rows.reduce((sum, payment) => sum + amount(payment.amount), 0);
      const historicUnitemized = Math.max(0, amount(reservation.deposit_amount) - sumRows);
      if (historicUnitemized > 0) events.push({
        id: `legacy-${reservation.id}`,
        reservation_id: reservation.id,
        vehicle_id: reservation.vehicle_id,
        at: reservation.created_at,
        amount: historicUnitemized,
        kind: 'Acompte historisé',
        detail: 'Date estimée à la création de la réservation'
      });
    }
    return events;
  }

  function dateRange(period) {
    if (period.kind === 'day') return [period.value, period.value];
    if (period.kind === 'month') {
      const [year, month] = period.value.split('-').map(Number);
      const last = new Date(year, month, 0).getDate();
      return [`${period.value}-01`, `${period.value}-${String(last).padStart(2, '0')}`];
    }
    return [`${period.value}-01-01`, `${period.value}-12-31`];
  }

  function render() {
    const period = readFilters();
    const selectedVehicle = $('vehicle-filter').value || 'all';
    const vehicleMap = new Map(state.vehicles.map(vehicle => [vehicle.id, vehicle]));
    const rateMap = new Map(state.rates.map(rate => [rate.vehicle_id, rate]));
    const paymentMap = paymentsByReservation();
    const cashEvents = makeCashEvents(paymentMap).filter(event => matchesPeriod(event.at, period) && (selectedVehicle === 'all' || event.vehicle_id === selectedVehicle));
    const bookings = state.reservations.filter(row => ['reserved', 'completed'].includes(row.status) && (selectedVehicle === 'all' || row.vehicle_id === selectedVehicle));
    const periodBookings = bookings.filter(row => matchesPeriod(row.start_at, period));
    const payoutRows = state.payouts.filter(row => matchesPeriod(row.paid_at, period) && (selectedVehicle === 'all' || row.vehicle_id === selectedVehicle));
    const rows = new Map();
    const keyFor = (date, vehicleId) => `${bucketFor(date, period)}\u0000${vehicleId || 'unknown'}`;
    const ensure = (date, vehicleId) => {
      const key = keyFor(date, vehicleId);
      if (!rows.has(key)) rows.set(key, { bucket: bucketFor(date, period), vehicleId, cash: 0, billed: 0, ownerCost: 0, margin: 0, payout: 0, bookings: 0, days: 0, missingCost: 0 });
      return rows.get(key);
    };

    cashEvents.forEach(event => { ensure(event.at, event.vehicle_id).cash += event.amount; });
    let billed = 0, ownerPeriod = 0, margin = 0, missingPeriodCosts = 0;
    for (const reservation of periodBookings) {
      const row = ensure(reservation.start_at, reservation.vehicle_id);
      const invoice = amount(reservation.total_amount);
      const days = reservationDays(reservation);
      const cost = ownerShareAfterDiscount(reservation, ownerRatesFor(reservation, rateMap, vehicleMap));
      row.billed += invoice;
      row.bookings += 1;
      row.days += days;
      billed += invoice;
      if (cost === null) { row.missingCost += 1; missingPeriodCosts += 1; }
      else { row.ownerCost += cost; row.margin += invoice - cost; ownerPeriod += cost; margin += invoice - cost; }
    }
    payoutRows.forEach(payout => { ensure(payout.paid_at, payout.vehicle_id).payout += amount(payout.amount); });
    $('metric-cash').textContent = money(cashEvents.reduce((sum, event) => sum + event.amount, 0));
    $('metric-billed').textContent = money(billed);
    $('metric-owner-period').textContent = money(ownerPeriod);
    $('metric-margin').textContent = missingPeriodCosts ? `${money(margin)}*` : money(margin);

    const ownerReport = renderOwnerBalances(bookings, rateMap, vehicleMap, selectedVehicle, paymentMap);
    renderLedgerRows(rows, period, vehicleMap);
    renderPayoutHistory(vehicleMap);
    renderOverdue(bookings, paymentMap);

    const [from, to] = dateRange(period);
    const periodDescription = period.kind === 'day' ? prettyDate(`${period.value}T12:00:00`) : period.kind === 'month' ? new Date(`${period.value}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : period.value;
    currentReport = { period, periodDescription, selectedVehicle, cashEvents, bookings: periodBookings, payoutRows, rows: [...rows.values()], ownerBalances: ownerReport.balances, ownerPayable: ownerReport.payable, missingPastCost: ownerReport.missingPastCost, totals: { cash: cashEvents.reduce((sum, event) => sum + event.amount, 0), billed, ownerCost: ownerPeriod, margin, missingPeriodCosts } };
    ['export-excel', 'export-pdf'].forEach(id => { $(id).disabled = false; });
    showStatus(`Livre à jour · ${periodDescription} · ${cashEvents.length} mouvement(s) d’encaissement · ${periodBookings.length} réservation(s) dans la période${missingPeriodCosts ? ` · ${missingPeriodCosts} coût(s) propriétaire à compléter` : ''}.`, missingPeriodCosts ? 'warn' : '');
    $('page-status').dataset.from = from;
    $('page-status').dataset.to = to;
  }

  function renderOwnerBalances(bookings, rateMap, vehicleMap, selectedVehicle, paymentMap) {
    const earned = new Map();
    let missingPastCost = 0;
    const now = Date.now();
    for (const reservation of bookings) {
      if (!reservation.end_at || new Date(reservation.end_at).getTime() > now) continue;
      const cost = ownerShareAfterDiscount(reservation, ownerRatesFor(reservation, rateMap, vehicleMap));
      if (cost === null) { missingPastCost += 1; continue; }
      earned.set(reservation.vehicle_id, (earned.get(reservation.vehicle_id) || 0) + cost);
    }
    const paidOut = new Map();
    for (const payout of state.payouts) paidOut.set(payout.vehicle_id, (paidOut.get(payout.vehicle_id) || 0) + amount(payout.amount));
    const balances = state.vehicles.filter(vehicle => selectedVehicle === 'all' || vehicle.id === selectedVehicle).map(vehicle => {
      const due = (earned.get(vehicle.id) || 0) - (paidOut.get(vehicle.id) || 0);
      return { vehicle, earned: earned.get(vehicle.id) || 0, payout: paidOut.get(vehicle.id) || 0, due };
    }).filter(row => row.earned || row.payout || row.due).sort((a, b) => b.due - a.due);
    const payable = balances.reduce((sum, row) => sum + Math.max(0, row.due), 0);
    $('metric-owner-total').textContent = money(payable);
    $('metric-owner-total').className = payable > 0 ? 'metric-value amber' : 'metric-value green';
    const host = $('owner-balances');
    if (!balances.length) host.innerHTML = '<div class="empty">Aucun solde propriétaire calculable pour les locations échues.</div>';
    else host.innerHTML = `<table class="table"><thead><tr><th>Voiture / propriétaire</th><th class="num">Part propriétaire nette (après remises)</th><th class="num">Versements enregistrés</th><th class="num">Solde net</th></tr></thead><tbody>${balances.map(row => `<tr><td><span class="row-title">${escapeHtml(vehicleLabel(row.vehicle))}</span><br><span class="small">${escapeHtml(row.vehicle.owner_name || 'Propriétaire non renseigné')}</span></td><td class="num">${money(row.earned)}</td><td class="num">${money(row.payout)}</td><td class="num"><strong class="${row.due > 0 ? 'metric-value amber' : 'metric-value green'}" style="font-size:14px">${money(row.due)}</strong></td></tr>`).join('')}</tbody></table>`;
    if (missingPastCost) host.insertAdjacentHTML('beforeend', `<p class="notice warn">${missingPastCost} réservation(s) échue(s) n’ont pas de tarif propriétaire journalier complet ; elles ne sont pas incluses dans ce solde. Complétez les tarifs propriétaire de chaque voiture et actualisez.</p>`);
    return { balances, payable, missingPastCost };
  }

  function renderLedgerRows(rows, period, vehicleMap) {
    const host = $('ledger-table');
    const values = [...rows.values()].sort((a, b) => a.bucket.localeCompare(b.bucket) || vehicleLabel(vehicleMap.get(a.vehicleId)).localeCompare(vehicleLabel(vehicleMap.get(b.vehicleId)), 'fr'));
    if (!values.length) { host.innerHTML = '<div class="empty">Aucun mouvement ou réservation pour cette période.</div>'; return; }
    host.innerHTML = `<table class="table"><thead><tr><th>Période</th><th>Voiture</th><th class="num">Jours facturés</th><th class="num">Encaissements</th><th class="num">Facturé</th><th class="num">Part propriétaire nette (après remises)</th><th class="num">Versements propriétaire</th><th class="num">Votre part contractuelle estimée</th></tr></thead><tbody>${values.map(row => `<tr><td>${escapeHtml(bucketLabel(row.bucket, period))}${row.bookings ? `<br><span class="small">${row.bookings} réservation(s)</span>` : ''}</td><td>${escapeHtml(vehicleLabel(vehicleMap.get(row.vehicleId)))}</td><td class="num">${row.days}</td><td class="num">${money(row.cash)}</td><td class="num">${money(row.billed)}</td><td class="num">${row.missingCost ? `${money(row.ownerCost)}*` : money(row.ownerCost)}</td><td class="num">${money(row.payout)}</td><td class="num"><strong>${row.missingCost ? `${money(row.margin)}*` : money(row.margin)}</strong></td></tr>`).join('')}</tbody></table>${values.some(row => row.missingCost) ? '<p class="small">* Part estimée partiellement : renseignez le tarif propriétaire journalier manquant pour obtenir un calcul complet.</p>' : ''}`;
  }

  function renderPayoutHistory(vehicleMap) {
    const rows = state.payouts.slice().sort((a, b) => new Date(b.paid_at) - new Date(a.paid_at)).slice(0, 40);
    $('payout-history').innerHTML = rows.length ? `<table class="table"><thead><tr><th>Date</th><th>Voiture</th><th>Mode</th><th>Note / référence</th><th class="num">Montant</th></tr></thead><tbody>${rows.map(row => `<tr><td>${prettyDate(row.paid_at)}</td><td>${escapeHtml(vehicleLabel(vehicleMap.get(row.vehicle_id) || { name: row.vehicle_name }))}</td><td>${escapeHtml(row.method || '—')}</td><td>${escapeHtml(row.note || '—')}</td><td class="num">${money(row.amount)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aucun versement propriétaire enregistré.</div>';
  }

  function renderOverdue(bookings, paymentMap) {
    const now = Date.now();
    const eligible = bookings.filter(row => row.end_at && new Date(row.end_at).getTime() < now && amount(row.total_amount) > paidFor(row, paymentMap));
    const outstanding = eligible.reduce((sum, row) => sum + Math.max(0, amount(row.total_amount) - paidFor(row, paymentMap)), 0);
    $('overdue-summary').textContent = eligible.length
      ? `${eligible.length} réservation(s) échue(s) ont un solde restant à enregistrer comme encaissé, pour ${money(outstanding)}.`
      : 'Aucune réservation échue avec un solde restant à enregistrer.';
    $('close-overdue').disabled = eligible.length === 0;
    $('close-overdue').dataset.count = String(eligible.length);
    $('close-overdue').dataset.amount = String(outstanding);
  }

  async function loadSiteBranding() {
    const { data, error } = await db.from('site_settings').select('settings').eq('id', true).maybeSingle();
    state.settings = !error && data?.settings ? data.settings : {};
    state.logoUrl = state.settings.header?.logo_url || 'images/logo.png';
    const logo = $('site-logo');
    if (logo) { logo.src = new URL(state.logoUrl, location.href).href; logo.onerror = () => { logo.onerror = null; logo.src = new URL('images/logo.png', location.href).href; }; }
    state.logoDataUrl = null;
  }

  async function loadData() {
    showStatus('Chargement des données financières…');
    $('export-excel').disabled = true; $('export-pdf').disabled = true;
    try {
      const [vehicles, rates, reservations, payments, payouts] = await Promise.all([
        fetchAll('vehicles', 'id,name,make,model,registration_number,owner_name', 'name'),
        fetchAll('vehicle_financial_terms', 'vehicle_id,owner_rate_12h_without_driver,owner_rate_24h_without_driver,owner_rate_12h_with_driver,owner_rate_24h_with_driver', 'vehicle_id'),
        fetchAll('reservations', 'id,reference,vehicle_id,customer_name,start_at,end_at,days,with_driver,rental_type,total_amount,deposit_amount,promo_discount,manual_discount_amount,payment_status,status,created_at,owner_rate_12h,owner_rate_24h', 'created_at'),
        fetchAll('payments', 'id,reservation_id,amount,method,note,paid_at,currency', 'paid_at'),
        fetchAll('owner_payouts', 'id,vehicle_id,amount,paid_at,method,note', 'paid_at')
      ]);
      state.vehicles = vehicles; state.rates = rates; state.reservations = reservations; state.payments = payments; state.payouts = payouts;
      await loadSiteBranding();
      fillVehicleSelects();
      render();
    } catch (error) {
      const message = String(error?.message || error || 'Erreur inconnue');
      showStatus(`Impossible de charger les données. Vérifiez que la migration supabase/migrations/20261216100000_financial_ledger.sql a été appliquée et que votre compte est super-administrateur. Détail : ${message}`, 'error');
      console.error('Chargement du livre de comptes impossible', error);
    }
  }

  async function showApp() {
    const { data: { user } = {}, error: authError } = await db.auth.getUser();
    if (authError || !user) { $('app-view').classList.add('hidden'); $('login-view').classList.remove('hidden'); return; }
    const { data: profile, error } = await db.from('account_profiles').select('role,is_active,access_ends_on').eq('user_id', user.id).maybeSingle();
    const valid = !error && profile && profile.role === 'super_admin' && profile.is_active && (!profile.access_ends_on || profile.access_ends_on >= today());
    if (!valid) {
      await db.auth.signOut();
      $('app-view').classList.add('hidden'); $('login-view').classList.remove('hidden');
      $('login-error').textContent = 'Accès réservé à un compte super-administrateur actif.';
      return;
    }
    state.user = user;
    $('login-view').classList.add('hidden'); $('app-view').classList.remove('hidden');
    $('period-date').value = today(); $('period-month').value = today().slice(0, 7); $('period-year').value = today().slice(0, 4); $('payout-date').value = today();
    await loadData();
  }

  async function savePayout(event) {
    event.preventDefault();
    const submit = $('payout-submit');
    const vehicleId = $('payout-vehicle').value;
    const amountValue = Number($('payout-amount').value);
    if (!vehicleId || !Number.isFinite(amountValue) || amountValue <= 0) { $('payout-status').textContent = 'Choisissez une voiture et un montant supérieur à zéro.'; return; }
    submit.disabled = true; $('payout-status').textContent = 'Enregistrement…';
    try {
      const payoutVehicle = state.vehicles.find(vehicle => vehicle.id === vehicleId);
      const payload = { vehicle_id: vehicleId, vehicle_name: vehicleLabel(payoutVehicle), owner_name: payoutVehicle?.owner_name || null, amount: amountValue, paid_at: `${$('payout-date').value}T12:00:00`, method: $('payout-method').value, note: $('payout-note').value.trim() || null, recorded_by: state.user.id };
      const { error } = await db.from('owner_payouts').insert(payload);
      if (error) throw error;
      $('payout-form').reset(); $('payout-date').value = today();
      $('payout-status').textContent = 'Versement propriétaire enregistré.';
      await loadData();
    } catch (error) { $('payout-status').textContent = `Versement non enregistré : ${error.message || error}`; }
    finally { submit.disabled = false; }
  }

  async function closeOverdue() {
    const count = Number($('close-overdue').dataset.count || 0);
    const total = Number($('close-overdue').dataset.amount || 0);
    if (!count) return;
    const accepted = window.confirm(`Vous allez enregistrer comme réellement encaissé à la fin de location le solde de ${count} réservation(s), pour un total de ${money(total)}. Le mode de paiement sera « non précisé ». Continuer ?`);
    if (!accepted) return;
    const button = $('close-overdue'); button.disabled = true; $('close-status').textContent = 'Régularisation en cours…';
    try {
      const { data, error } = await db.rpc('admin_close_overdue_reservations');
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      const updatedCount = Number(result?.updated_count ?? result?.updatedCount ?? 0);
      const updatedAmount = Number(result?.adjusted_amount ?? result?.adjustedAmount ?? 0);
      $('close-status').textContent = `${updatedCount} réservation(s) mise(s) à jour; paiements réels enregistrés pour ${money(updatedAmount)}.`;
      await loadData();
    } catch (error) { $('close-status').textContent = `Régularisation impossible : ${error.message || error}`; button.disabled = false; }
  }

  function changePeriodVisibility() {
    const kind = $('period-kind').value;
    $('period-date-wrap').classList.toggle('hidden', kind !== 'day');
    $('period-month-wrap').classList.toggle('hidden', kind !== 'month');
    $('period-year-wrap').classList.toggle('hidden', kind !== 'year');
    render();
  }

  function ensureLibrary(src, ready) {
    if (ready()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = [...document.scripts].find(script => script.src === src);
      const script = existing || document.createElement('script');
      if (!existing) { script.src = src; script.async = true; }
      script.onload = () => ready() ? resolve() : reject(new Error('La bibliothèque d’export est chargée mais indisponible.'));
      script.onerror = () => reject(new Error('Impossible de charger la bibliothèque d’export. Vérifiez votre connexion Internet.'));
      if (!existing) document.head.appendChild(script);
    });
  }

  async function logoAsDataUrl() {
    if (state.logoDataUrl) return state.logoDataUrl;
    const sources = [new URL(state.logoUrl || 'images/logo.png', location.href).href, new URL('images/logo.png', location.href).href];
    for (const src of [...new Set(sources)]) {
      try {
        const image = await new Promise((resolve, reject) => {
          const element = new Image();
          element.crossOrigin = 'anonymous';
          element.onload = () => resolve(element);
          element.onerror = () => reject(new Error('Logo introuvable'));
          element.src = src;
        });
        const canvas = document.createElement('canvas');
        canvas.width = 320; canvas.height = 320;
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff'; context.fillRect(0, 0, 320, 320);
        const scale = Math.min(280 / image.width, 280 / image.height);
        const width = image.width * scale, height = image.height * scale;
        context.drawImage(image, (320 - width) / 2, (320 - height) / 2, width, height);
        state.logoDataUrl = canvas.toDataURL('image/png');
        return state.logoDataUrl;
      } catch (_) { /* continue with the local site logo */ }
    }
    return null;
  }

  function reportFilename(extension, report = currentReport) {
    const vehicle = report?.selectedVehicle === 'all' ? 'toutes-voitures' : vehicleLabel(state.vehicles.find(item => item.id === report?.selectedVehicle)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const period = String(report?.period.value || today()).replace(/[^0-9-]/g, '');
    return `rapport-financier-${period}-${vehicle}.${extension}`;
  }

  function filteredLedgerRows(report = currentReport) {
    const vehicleMap = new Map(state.vehicles.map(vehicle => [vehicle.id, vehicle]));
    return (report?.rows || []).slice().sort((a, b) => a.bucket.localeCompare(b.bucket) || vehicleLabel(vehicleMap.get(a.vehicleId)).localeCompare(vehicleLabel(vehicleMap.get(b.vehicleId)), 'fr'));
  }

  function moneyCell(cell) { cell.numFmt = '#,##0 "Ar"'; }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function exportExcel() {
    if (!currentReport) return showStatus('Le rapport n’est pas encore chargé.', 'warn');
    const button = $('export-excel'); button.disabled = true;
    try {
      const src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      await ensureLibrary(src, () => Boolean(window.ExcelJS?.Workbook));
      const workbook = new window.ExcelJS.Workbook();
      workbook.creator = 'Rent Car Service'; workbook.created = new Date(); workbook.subject = 'Livre de comptes financier';
      const report = currentReport;
      const vehicleMap = new Map(state.vehicles.map(vehicle => [vehicle.id, vehicle]));
      const summary = workbook.addWorksheet('Synthèse');
      summary.columns = [{ width: 38 }, { width: 24 }, { width: 4 }, { width: 4 }, { width: 18 }];
      summary.mergeCells('A1:B1'); summary.getCell('A1').value = 'RENT CAR SERVICE — RAPPORT FINANCIER';
      summary.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FF0B1F33' } };
      summary.mergeCells('A2:B2'); summary.getCell('A2').value = `Période : ${report.periodDescription}`;
      summary.mergeCells('A3:B3'); summary.getCell('A3').value = `Voiture : ${report.selectedVehicle === 'all' ? 'Toutes les voitures' : vehicleLabel(vehicleMap.get(report.selectedVehicle))}`;
      summary.addRow([]);
      const metricStart = 5;
      summary.addRows([
        ['Indicateur', 'Montant (Ar)'],
        ['Encaissements réels — y compris paiements à l’échéance', report.totals.cash],
        ['Montant facturé', report.totals.billed],
        ['Part propriétaire nette (tarif/jour × jours − remises)', report.totals.ownerCost],
        ['Votre part contractuelle estimée', report.totals.margin],
        ['Solde propriétaire à régler — locations échues', report.ownerPayable],
        ['Réservations sans coût propriétaire complet', report.totals.missingPeriodCosts]
      ]);
      summary.getRow(metricStart).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      summary.getRow(metricStart).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D5C8F' } };
      for (let row = metricStart + 1; row <= metricStart + 5; row++) moneyCell(summary.getCell(row, 2));
      summary.mergeCells('A12:B12'); summary.getCell('A12').value = 'Les remises sont déduites de la part propriétaire; votre part contractuelle reste préservée. Votre part estimée = montant facturé − part propriétaire nette des remises, avant les autres charges. Les paiements à l’échéance sont comptés comme reçus selon la règle métier confirmée; leur mode reste non précisé.';
      summary.getCell('A12').alignment = { wrapText: true, vertical: 'top' }; summary.getRow(12).height = 36;
      const logo = await logoAsDataUrl();
      if (logo) { const imageId = workbook.addImage({ base64: logo, extension: 'png' }); summary.addImage(imageId, { tl: { col: 3.4, row: 0.2 }, ext: { width: 92, height: 92 } }); }

      const detail = workbook.addWorksheet('Détail par voiture');
      detail.columns = [{ header: 'Période', key: 'period', width: 22 }, { header: 'Voiture', key: 'vehicle', width: 30 }, { header: 'Jours facturés', key: 'days', width: 16 }, { header: 'Encaissements réels (Ar)', key: 'cash', width: 23 }, { header: 'Facturé (Ar)', key: 'billed', width: 18 }, { header: 'Part propriétaire nette après remises (Ar)', key: 'cost', width: 37 }, { header: 'Versements propriétaire (Ar)', key: 'payout', width: 25 }, { header: 'Votre part contractuelle estimée (Ar)', key: 'margin', width: 32 }, { header: 'Coûts incomplets', key: 'missing', width: 18 }];
      detail.addRows(filteredLedgerRows(report).map(row => ({ period: bucketLabel(row.bucket, report.period), vehicle: vehicleLabel(vehicleMap.get(row.vehicleId)), days: row.days, cash: row.cash, billed: row.billed, cost: row.ownerCost, payout: row.payout, margin: row.margin, missing: row.missingCost ? 'Oui' : 'Non' })));
      detail.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }; detail.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D5C8F' } }; detail.views = [{ state: 'frozen', ySplit: 1 }];
      for (let row = 2; row <= detail.rowCount; row++) for (let col = 4; col <= 8; col++) moneyCell(detail.getCell(row, col));
      if (detail.rowCount > 1) detail.autoFilter = { from: 'A1', to: `I${detail.rowCount}` };

      const cash = workbook.addWorksheet('Encaissements');
      cash.columns = [{ header: 'Date', key: 'date', width: 18 }, { header: 'Voiture', key: 'vehicle', width: 30 }, { header: 'Type', key: 'kind', width: 22 }, { header: 'Mode / détail', key: 'detail', width: 40 }, { header: 'Montant (Ar)', key: 'amount', width: 20 }];
      cash.addRows(report.cashEvents.map(row => ({ date: row.at ? new Date(row.at).toLocaleString('fr-FR') : '—', vehicle: vehicleLabel(vehicleMap.get(row.vehicle_id)), kind: row.kind, detail: row.detail, amount: row.amount })));
      cash.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }; cash.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D5C8F' } }; cash.views = [{ state: 'frozen', ySplit: 1 }];
      for (let row = 2; row <= cash.rowCount; row++) moneyCell(cash.getCell(row, 5));
      if (cash.rowCount > 1) cash.autoFilter = { from: 'A1', to: `E${cash.rowCount}` };

      const owners = workbook.addWorksheet('Solde propriétaires');
      owners.columns = [{ header: 'Voiture', key: 'vehicle', width: 30 }, { header: 'Propriétaire', key: 'owner', width: 28 }, { header: 'Part échue nette après remises (Ar)', key: 'earned', width: 36 }, { header: 'Versements (Ar)', key: 'paid', width: 20 }, { header: 'Solde net (Ar)', key: 'due', width: 20 }];
      owners.addRows(report.ownerBalances.map(row => ({ vehicle: vehicleLabel(row.vehicle), owner: row.vehicle.owner_name || 'Non renseigné', earned: row.earned, paid: row.payout, due: row.due })));
      owners.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }; owners.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D5C8F' } };
      for (let row = 2; row <= owners.rowCount; row++) for (let col = 3; col <= 5; col++) moneyCell(owners.getCell(row, col));

      const payouts = workbook.addWorksheet('Versements propriétaire');
      payouts.columns = [{ header: 'Date', key: 'date', width: 18 }, { header: 'Voiture', key: 'vehicle', width: 30 }, { header: 'Propriétaire', key: 'owner', width: 28 }, { header: 'Mode', key: 'method', width: 20 }, { header: 'Note / référence', key: 'note', width: 38 }, { header: 'Montant (Ar)', key: 'amount', width: 20 }];
      payouts.addRows(report.payoutRows.map(row => ({ date: row.paid_at ? new Date(row.paid_at).toLocaleString('fr-FR') : '—', vehicle: vehicleLabel(vehicleMap.get(row.vehicle_id) || { name: row.vehicle_name }), owner: row.owner_name || vehicleMap.get(row.vehicle_id)?.owner_name || 'Non renseigné', method: row.method || '—', note: row.note || '—', amount: amount(row.amount) })));
      payouts.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }; payouts.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D5C8F' } }; payouts.views = [{ state: 'frozen', ySplit: 1 }];
      for (let row = 2; row <= payouts.rowCount; row++) moneyCell(payouts.getCell(row, 6));
      if (payouts.rowCount > 1) payouts.autoFilter = { from: 'A1', to: `F${payouts.rowCount}` };

      const buffer = await workbook.xlsx.writeBuffer();
      downloadBlob(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), reportFilename('xlsx', report));
      showStatus('Rapport Excel exporté avec le logo du site et les filtres sélectionnés.', 'success');
    } catch (error) { showStatus(`Export Excel impossible : ${error.message || error}`, 'error'); }
    finally { button.disabled = false; }
  }

  function drawPdfHeader(doc, logo, report = currentReport) {
    if (logo) doc.addImage(logo, 'PNG', 14, 9, 18, 18);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(11, 31, 51); doc.text('RENT CAR SERVICE', logo ? 37 : 14, 16);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(85, 105, 124);
    const vehicle = report.selectedVehicle === 'all' ? 'Toutes les voitures' : vehicleLabel(state.vehicles.find(item => item.id === report.selectedVehicle));
    doc.text(`Rapport financier · ${report.periodDescription} · ${vehicle}`, logo ? 37 : 14, 22);
    doc.setDrawColor(217, 164, 65); doc.setLineWidth(0.6); doc.line(14, 31, doc.internal.pageSize.getWidth() - 14, 31);
  }

  async function exportPdf() {
    if (!currentReport) return showStatus('Le rapport n’est pas encore chargé.', 'warn');
    const button = $('export-pdf'); button.disabled = true;
    try {
      const pdfSrc = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
      const tableSrc = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.4/jspdf.plugin.autotable.min.js';
      await ensureLibrary(pdfSrc, () => Boolean(window.jspdf?.jsPDF));
      await ensureLibrary(tableSrc, () => Boolean(window.jspdf?.jsPDF?.API?.autoTable));
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
      const report = currentReport;
      const logo = await logoAsDataUrl();
      const vehicleMap = new Map(state.vehicles.map(vehicle => [vehicle.id, vehicle]));
      const tableOptions = { theme: 'grid', margin: { top: 37, left: 14, right: 14, bottom: 16 }, styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' }, headStyles: { fillColor: [13, 92, 143], textColor: 255 }, alternateRowStyles: { fillColor: [244, 247, 250] }, didDrawPage: () => drawPdfHeader(doc, logo, report) };
      doc.autoTable({ ...tableOptions, startY: 37, head: [['Indicateur', 'Montant']], body: [
        ['Encaissements réels (y compris paiements à l’échéance)', money(report.totals.cash)],
        ['Montant facturé', money(report.totals.billed)],
        ['Part propriétaire nette (tarif/jour × jours − remises)', money(report.totals.ownerCost)],
        ['Votre part contractuelle estimée', money(report.totals.margin)],
        ['Solde propriétaire à régler — locations échues', money(report.ownerPayable)],
        ['Réservations sans coût propriétaire complet', String(report.totals.missingPeriodCosts)]
      ], tableWidth: 125 });
      let y = (doc.lastAutoTable?.finalY || 75) + 8;
      doc.autoTable({ ...tableOptions, startY: y, head: [['Période', 'Voiture', 'Jours', 'Encaissements', 'Facturé', 'Part propriétaire nette après remises', 'Versements propriétaire', 'Votre part contractuelle estimée']], body: filteredLedgerRows(report).map(row => [bucketLabel(row.bucket, report.period), vehicleLabel(vehicleMap.get(row.vehicleId)), String(row.days), money(row.cash), money(row.billed), row.missingCost ? `${money(row.ownerCost)}*` : money(row.ownerCost), money(row.payout), row.missingCost ? `${money(row.margin)}*` : money(row.margin)]) });
      y = (doc.lastAutoTable?.finalY || y) + 8;
      doc.autoTable({ ...tableOptions, startY: y, head: [['Voiture', 'Propriétaire', 'Part échue (tarif/jour × jours)', 'Versements', 'Solde net']], body: report.ownerBalances.map(row => [vehicleLabel(row.vehicle), row.vehicle.owner_name || 'Non renseigné', money(row.earned), money(row.payout), money(row.due)]) });
      const payoutEntries = report.payoutRows.map(row => [row.paid_at ? new Date(row.paid_at).toLocaleString('fr-FR') : '—', vehicleLabel(vehicleMap.get(row.vehicle_id) || { name: row.vehicle_name }), row.owner_name || vehicleMap.get(row.vehicle_id)?.owner_name || 'Non renseigné', row.method || '—', row.note || '—', money(row.amount)]);
      doc.autoTable({ ...tableOptions, startY: (doc.lastAutoTable?.finalY || 35) + 8, head: [['Date', 'Voiture', 'Propriétaire', 'Mode', 'Note / référence', 'Montant']], body: payoutEntries.length ? payoutEntries : [['—', '—', '—', '—', 'Aucun versement sur cette période', money(0)]] });
      const cashEntries = report.cashEvents.map(row => [row.at ? new Date(row.at).toLocaleString('fr-FR') : '—', vehicleLabel(vehicleMap.get(row.vehicle_id)), row.kind, row.detail, money(row.amount)]);
      doc.autoTable({ ...tableOptions, startY: (doc.lastAutoTable?.finalY || 35) + 8, head: [['Date', 'Voiture', 'Type', 'Détail / mode', 'Montant']], body: cashEntries.length ? cashEntries : [['—', '—', 'Aucun encaissement', '—', money(0)]] });
      if (report.missingPeriodCosts || report.missingPastCost) {
        const noteY = (doc.lastAutoTable?.finalY || 35) + 6;
        if (noteY < 195) { doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(120, 82, 0); doc.text('* Certains tarifs propriétaire journaliers sont incomplets; la commission affichée est partielle.', 14, noteY); }
      }
      doc.save(reportFilename('pdf', report));
      showStatus('Rapport PDF exporté avec le logo du site et les filtres sélectionnés.', 'success');
    } catch (error) { showStatus(`Export PDF impossible : ${error.message || error}`, 'error'); }
    finally { button.disabled = false; }
  }

  $('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    $('login-error').textContent = '';
    const { error } = await db.auth.signInWithPassword({ email: $('login-email').value.trim(), password: $('login-password').value });
    if (error) { $('login-error').textContent = error.message; return; }
    await showApp();
  });
  $('logout').addEventListener('click', async () => { await db.auth.signOut(); location.reload(); });
  $('refresh').addEventListener('click', loadData);
  $('export-excel').addEventListener('click', exportExcel);
  $('export-pdf').addEventListener('click', exportPdf);
  $('period-kind').addEventListener('change', changePeriodVisibility);
  ['period-date', 'period-month', 'period-year', 'vehicle-filter'].forEach(id => $(id).addEventListener('change', render));
  $('payout-form').addEventListener('submit', savePayout);
  $('close-overdue').addEventListener('click', closeOverdue);
  db.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || !session) { $('app-view').classList.add('hidden'); $('login-view').classList.remove('hidden'); }
  });
  db.auth.getSession().then(({ data }) => { if (data?.session) showApp(); });
})();
