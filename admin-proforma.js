(() => {
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const money = value => `${Math.round(Number(value) || 0).toLocaleString('fr-FR')} Ar`;
  const dateLabel = value => value ? new Date(`${value}T12:00:00`).toLocaleDateString('fr-FR') : '—';
  const dateTimeLabel = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  };
  const state = { vehicles: [], signature: '', loading: false, loaded: false, quotesLoading: false, quoteClickBound: false };

  function addRow() {
    const list = $('proforma-lines');
    if (!list) return;
    const row = document.createElement('div');
    row.className = 'proforma-line';
    row.innerHTML = `
      <label class="proforma-vehicle">Véhicule
        <select class="proforma-line-vehicle" required><option value="">Choisir un véhicule…</option>${state.vehicles.map(vehicle => `<option value="${escapeHtml(vehicle.id)}" data-rate="${Number(vehicle.price_per_day || 0)}">${escapeHtml(vehicle.name || [vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Véhicule')} — ${escapeHtml(vehicle.transmission || '—')}</option>`).join('')}</select>
      </label>
      <label>Départ (date et heure)<input class="proforma-line-start" type="datetime-local" required></label>
      <label>Retour (date et heure)<input class="proforma-line-end" type="datetime-local" required></label>
      <label>Prix convenu / jour (Ar)<input class="proforma-line-rate" type="number" min="0" step="1000" value="0" required></label>
      <div class="proforma-line-total" aria-live="polite">Montant : —</div>
      <button type="button" class="btn outline proforma-remove" aria-label="Retirer cette ligne">Retirer</button>`;
    list.append(row);
    row.querySelector('.proforma-line-vehicle').addEventListener('change', event => {
      const rate = Number(event.target.selectedOptions[0]?.dataset.rate || 0);
      row.querySelector('.proforma-line-rate').value = rate;
      updateRow(row);
    });
    row.querySelectorAll('input').forEach(input => input.addEventListener('input', () => updateRow(row)));
    row.querySelector('.proforma-remove').addEventListener('click', () => { row.remove(); updateTotals(); });
    updateRow(row);
  }

  function getLine(row) {
    const select = row.querySelector('.proforma-line-vehicle');
    const vehicle = state.vehicles.find(item => item.id === select.value);
    const start = row.querySelector('.proforma-line-start').value;
    const end = row.querySelector('.proforma-line-end').value;
    const rate = Number(row.querySelector('.proforma-line-rate').value);
    const startDate = new Date(start);
    const endDate = new Date(end);
    const hours = (endDate.getTime() - startDate.getTime()) / 3600000;
    const days = Number.isFinite(hours) && hours > 0 ? Math.max(1, Math.ceil(hours / 24)) : 0;
    return { vehicle, start, end, days, rate, amount: days > 0 && rate >= 0 ? days * rate : 0 };
  }

  function updateRow(row) {
    const line = getLine(row);
    const output = row.querySelector('.proforma-line-total');
    output.textContent = line.days > 0 ? `${line.days} jour(s) · ${money(line.amount)}` : 'Choisissez des dates valides';
    updateTotals();
  }

  function updateTotals() {
    const lines = [...document.querySelectorAll('.proforma-line')].map(getLine);
    const total = lines.reduce((sum, item) => sum + item.amount, 0);
    const target = $('proforma-grand-total');
    if (target) target.textContent = money(total);
  }

  async function loadData() {
    if (state.loading) return;
    state.loading = true;
    const db = window.rentCarSupabase;
    try {
      if (!db) throw new Error('Connexion à la base de données indisponible.');
      const [vehiclesResponse, signatureResponse] = await Promise.all([
        db.from('vehicles').select('id,name,make,model,transmission,price_per_day,status').eq('status', 'available').order('name').limit(500),
        db.from('admin_signature_settings').select('signature_data').eq('id', 'lessor').maybeSingle()
      ]);
      if (vehiclesResponse.error) throw vehiclesResponse.error;
      if (signatureResponse.error) console.warn('Signature du loueur non chargée:', signatureResponse.error.message);
      state.vehicles = vehiclesResponse.data || [];
      state.signature = signatureResponse.data?.signature_data || '';
      state.loaded = true;
      const note = $('proforma-signature-note');
      if (note) note.textContent = state.signature ? 'Votre signature enregistrée sera ajoutée par défaut au document.' : 'Aucune signature enregistrée : ajoutez-la dans « Ma signature » pour l’inclure automatiquement.';
      $('proforma-lines').replaceChildren();
      addRow();
      $('proforma-status').textContent = state.vehicles.length ? '' : 'Aucun véhicule sélectionnable pour le moment.';
    } catch (error) {
      $('proforma-status').textContent = `Chargement des véhicules impossible : ${error.message || error}`;
    } finally {
      state.loading = false;
    }
  }

  function createProforma() {
    const form = $('proforma-form');
    if (!form.reportValidity()) return;
    const lines = [...document.querySelectorAll('.proforma-line')].map(getLine);
    if (!lines.length || lines.some(line => !line.vehicle || !line.start || !line.end || line.days <= 0 || !Number.isFinite(line.rate) || line.rate < 0)) {
      alert('Chaque ligne doit contenir un véhicule, une période valide et un prix positif ou nul.');
      return;
    }
    const clientName = $('proforma-client-name').value.trim();
    const clientPhone = $('proforma-client-phone').value.trim();
    const clientAddress = $('proforma-client-address').value.trim();
    const issueDate = $('proforma-issue-date').value;
    const reference = $('proforma-reference').value.trim() || `PF-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const subtotal = lines.reduce((sum, line) => sum + line.amount, 0);
    const logo = new URL('images/logo.png', location.href).href;
    const stamp = new URL('images/owner-stamp.png', location.href).href;
    const signature = $('proforma-include-signature').checked && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(state.signature)
      ? state.signature
      : '';
    const rows = lines.map((line, index) => `<tr><td>${index + 1}. ${escapeHtml(line.vehicle.name || line.vehicle.model || line.vehicle.make)}<small>${escapeHtml(line.vehicle.transmission || '')}</small></td><td>${dateTimeLabel(line.start)} → ${dateTimeLabel(line.end)}</td><td>${line.days}</td><td>${money(line.rate)}</td><td class="number">${money(line.amount)}</td></tr>`).join('');
    const signatureBlock = signature ? `<div class="signature"><b>Pour Rent Car Service</b><img src="${signature}" alt="Signature du loueur"><span>Le loueur</span></div>` : '<div class="signature signature-empty"><b>Pour Rent Car Service</b><span>Signature du loueur</span></div>';
    const printWindow = window.open('', '_blank');
    if (!printWindow) { alert('Autorisez les fenêtres pop-up pour imprimer la facture proforma.'); return; }
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Facture proforma ${escapeHtml(reference)}</title><style>
      *{box-sizing:border-box}body{margin:0;padding:30px;color:#152b3e;font:14px/1.5 Arial,sans-serif}.sheet{max-width:900px;margin:auto}.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #d9a441;padding-bottom:15px}.brand{display:flex;align-items:center;gap:14px}.brand img{width:96px;height:76px;object-fit:contain}.brand h1{margin:0;color:#163d5c;font-size:23px}.brand p{margin:4px 0}.doc-title{text-align:right}.doc-title h2{margin:0;color:#163d5c;font-size:23px}.doc-title p{margin:5px 0}.customer{margin:22px 0;padding:14px 16px;background:#f2f6f9;border-radius:8px}.customer strong{display:inline-block;min-width:78px}table{width:100%;border-collapse:collapse;margin:20px 0}th{background:#163d5c;color:white;text-align:left}th,td{padding:10px 9px;border:1px solid #d5dfe7;vertical-align:top}td small{display:block;color:#5b6d7d}.number{text-align:right;white-space:nowrap}.grand{margin-left:auto;width:min(340px,100%);padding:14px;background:#fff8e7;border:1px solid #e6cf91;border-radius:8px;text-align:right;font-size:20px;font-weight:bold;color:#163d5c}.foot{margin-top:28px;color:#485c6d}.signatures{display:flex;justify-content:space-between;gap:40px;margin-top:50px;min-height:130px}.signature{position:relative;width:45%;min-height:110px}.signature img{display:block;max-width:180px;max-height:75px;object-fit:contain;object-position:left center}.signature span{display:block;border-top:1px solid #7c8b97;margin-top:8px;padding-top:5px}.stamp{position:absolute;right:0;bottom:2px;width:105px;height:105px;object-fit:contain}.signature-empty{padding-top:52px}.screen-only{display:block;margin:24px auto;padding:10px 18px;border:0;border-radius:8px;background:#163d5c;color:white;font-size:15px}@media print{body{padding:0}.sheet{max-width:none}.screen-only{display:none}}@media(max-width:600px){body{padding:12px}.top{gap:8px}.brand img{width:65px;height:58px}.brand h1{font-size:16px}.doc-title h2{font-size:17px}th,td{padding:6px 4px;font-size:11px}.signatures{gap:16px}.stamp{width:75px;height:75px}}
      </style></head><body><main class="sheet"><header class="top"><div class="brand"><img src="${logo}" alt="Logo Rent Car Service"><div><h1>Rent Car Service</h1><p>67 Ha Nord Ouest, Parking FJKM SALEMA<br>034 91 207 26</p></div></div><div class="doc-title"><h2>FACTURE PROFORMA</h2><p><b>Référence :</b> ${escapeHtml(reference)}<br><b>Date :</b> ${dateLabel(issueDate)}</p></div></header><section class="customer"><b>Facturer à</b><br><strong>Client :</strong> ${escapeHtml(clientName)}<br><strong>Téléphone :</strong> ${escapeHtml(clientPhone || '—')}<br><strong>Adresse :</strong> ${escapeHtml(clientAddress || '—')}</section><table><thead><tr><th>Véhicule</th><th>Période de location</th><th>Jours</th><th>Prix / jour</th><th>Total ligne</th></tr></thead><tbody>${rows}</tbody></table><div class="grand">TOTAL : ${money(subtotal)}</div><p class="foot">Cette facture proforma présente une estimation commerciale et ne constitue pas une facture acquittée. La réservation reste soumise à confirmation de disponibilité et aux conditions de location.</p><div class="signatures"><div class="signature"><b>Pour le client</b><span>Nom et signature</span></div>${signatureBlock}<img class="stamp" src="${stamp}" alt="Tampon Rent Car Service"></div><button class="screen-only" onclick="window.print()">Imprimer / enregistrer en PDF</button></main><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),400));<\/script></body></html>`;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  }

  function normalizeWhatsAppNumber(value) {
    const digits = String(value || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.startsWith('0') ? `261${digits.slice(1)}` : digits;
  }

  async function prepareQuoteMessage(id, button) {
    const db = window.rentCarSupabase;
    const popup = window.open('about:blank', '_blank');
    if (!popup) {
      alert('Autorisez les fenêtres pop-up pour ouvrir WhatsApp.');
      return;
    }
    button.disabled = true;
    try {
      const result = await db.rpc('create_quote_access_link', { p_quote_id: id });
      if (result.error) throw result.error;
      const link = Array.isArray(result.data) ? result.data[0] : result.data;
      if (!link?.access_token) throw new Error('Le lien sécurisé n’a pas été créé.');
      const { data: request, error: requestError } = await db.from('quote_requests')
        .select('reference,customer_name,whatsapp_phone')
        .eq('id', id)
        .single();
      if (requestError) throw requestError;
      const recipient = normalizeWhatsAppNumber(request.whatsapp_phone);
      if (!recipient) throw new Error('Le numéro WhatsApp du client est invalide.');
      const quoteUrl = new URL('quote.html', window.location.href);
      quoteUrl.searchParams.set('token', link.access_token);
      const message = `Bonjour ${request.customer_name}, voici votre devis ${request.reference} et le lien sécurisé de téléchargement PDF : ${quoteUrl.href} (valide 14 jours).`;
      const update = await db.from('quote_requests').update({ whatsapp_status: 'prepared' }).eq('id', id);
      if (update.error) console.warn('Statut WhatsApp non actualisé:', update.error.message);
      popup.location.href = `https://wa.me/${recipient}?text=${encodeURIComponent(message)}`;
      await loadQuotes();
    } catch (error) {
      popup.close();
      alert(`Préparation du message impossible : ${error.message || error}`);
      button.disabled = false;
    }
  }

  async function loadQuotes() {
    const target = $('quotes-table');
    const db = window.rentCarSupabase;
    if (!target || !db || state.quotesLoading) return;
    state.quotesLoading = true;
      target.innerHTML = '<p class="muted">Chargement des demandes…</p>';
      try {
        const { data, error } = await db.from('quote_requests')
        .select('id,reference,customer_name,whatsapp_phone,destination,zone,start_at,end_at,days,daily_rate,total_amount,items,status,whatsapp_status,access_token_expires_at,created_at,vehicles(name,make,model,uid)')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      const rows = data || [];
      if (!rows.length) {
        target.innerHTML = '<div class="empty">Aucune demande de devis pour le moment.</div>';
        return;
      }
      target.innerHTML = `<table class="table"><thead><tr><th>Demande</th><th>Véhicule / trajet</th><th>Période</th><th>Estimation</th><th>Lien WhatsApp</th></tr></thead><tbody>${rows.map(item => {
        const items = Array.isArray(item.items) && item.items.length ? item.items : [{ vehicle_name: item.vehicles?.name || [item.vehicles?.make, item.vehicles?.model].filter(Boolean).join(' ') || '—', vehicle_uid: item.vehicles?.uid, start_at: item.start_at, end_at: item.end_at, days: item.days, daily_rate: item.daily_rate, total_amount: item.total_amount }];
        const vehicleDetails = items.map((line, index) => {
          const label = line.vehicle_name || [line.vehicle_make, line.vehicle_model].filter(Boolean).join(' ') || 'Véhicule';
          const uid = line.vehicle_uid == null ? '' : ` · UID-${String(line.vehicle_uid).padStart(6, '0')}`;
          return `${index + 1}. ${escapeHtml(label + uid)}`;
        }).join('<br>');
        const periodDetails = items.map((line, index) => `${index + 1}. ${escapeHtml(dateTimeLabel(line.start_at))} → ${escapeHtml(dateTimeLabel(line.end_at))} <small>(${Number(line.days || 0)} jour(s))</small>`).join('<br>');
        const linePrices = items.map((line, index) => {
          const label = line.vehicle_name || [line.vehicle_make, line.vehicle_model].filter(Boolean).join(' ') || `Ligne ${index + 1}`;
          const rate = line.daily_rate == null ? 'Tarif à confirmer' : `${money(line.daily_rate)} / jour`;
          const amount = line.total_amount == null ? 'Sur devis' : money(line.total_amount);
          return `<small>${escapeHtml(label)} : ${escapeHtml(rate)} · ${escapeHtml(amount)}</small>`;
        }).join('<br>');
        const validUntil = item.access_token_expires_at ? new Date(item.access_token_expires_at) : null;
        const activeLink = validUntil && validUntil > new Date();
        const linkState = activeLink ? `Message préparé · lien valide jusqu’au ${validUntil.toLocaleDateString('fr-FR')}` : 'À préparer';
        const total = item.total_amount == null ? 'Sur devis' : money(item.total_amount);
        return `<tr><td><strong>${escapeHtml(item.reference)}</strong><br>${escapeHtml(item.customer_name || '—')}<br><small>${escapeHtml(item.whatsapp_phone || '—')}</small></td><td>${vehicleDetails}<br><small>Destination : ${escapeHtml(item.destination || '—')}</small></td><td>${periodDetails}<br><small>Total : ${Number(item.days || 0)} jour(s)-véhicule</small></td><td>${escapeHtml(total)}<br>${linePrices}</td><td><span>${escapeHtml(linkState)}</span><br><button type="button" class="btn outline" data-quote-whatsapp="${escapeHtml(item.id)}">${activeLink ? 'Renvoyer via WhatsApp' : 'Préparer le lien PDF'}</button><br><small>WhatsApp s’ouvre avec le message prérempli; confirmez l’envoi dans l’application.</small></td></tr>`;
      }).join('')}</tbody></table>`;
      if (!state.quoteClickBound) {
        target.addEventListener('click', event => {
          const button = event.target.closest('[data-quote-whatsapp]');
          if (button) prepareQuoteMessage(button.dataset.quoteWhatsapp, button);
        });
        state.quoteClickBound = true;
      }
    } catch (error) {
      target.innerHTML = `<div class="notice-error">Impossible de charger les demandes de devis : ${escapeHtml(error.message || error)}</div>`;
    } finally {
      state.quotesLoading = false;
    }
  }

  function init() {
    if (!$('proforma-lines')) return;
    $('proforma-add-line').addEventListener('click', addRow);
    $('proforma-form').addEventListener('submit', event => { event.preventDefault(); createProforma(); });
    $('proforma-issue-date').value = new Date().toISOString().slice(0, 10);
    $('proforma-reference').value = `PF-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    window.loadQuotes = loadQuotes;
    const db = window.rentCarSupabase;
    if (!db?.auth) {
      $('proforma-status').textContent = 'Connexion à la base de données indisponible.';
      return;
    }
    db.auth.getSession().then(({ data }) => {
      if (data?.session) { loadData(); loadQuotes(); }
      else $('proforma-status').textContent = 'Connectez-vous à l’administration pour créer une facture proforma.';
    });
    db.auth.onAuthStateChange((_event, session) => {
      if (session && !state.loaded) loadData();
      if (session) loadQuotes();
      if (!session) {
        state.loaded = false;
        state.signature = '';
        state.vehicles = [];
        $('proforma-status').textContent = 'Connectez-vous à l’administration pour créer une facture proforma.';
        const table = $('quotes-table');
        if (table) table.innerHTML = '<p class="muted">Connectez-vous à l’administration pour afficher les demandes.</p>';
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
