(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (value) => window.formatMGA ? window.formatMGA(value) : `${Number(value || 0).toLocaleString('fr-FR')} Ar`;
  const today = () => new Date().toLocaleDateString('fr-FR');
  const factAt = `Fait à Antananarivo, le ${today()}`;

  function addStyles() {
    if ($('admin-modal-styles')) return;
    const style = document.createElement('style'); style.id = 'admin-modal-styles';
    style.textContent = '.rm-signature-section{margin:14px 0;padding:14px;border:1px solid #dce6ed;border-radius:12px;background:#f8fbfd}.rm-signature-section h3{margin:0 0 6px;color:#123b58}.rm-signature-section p{font-size:13px}.rm-signature-canvas{display:block;width:100%;height:150px;border:1px dashed #91a4b1;border-radius:10px;background:repeating-linear-gradient(to bottom,#fff 0,#fff 46px,#e7edf1 47px,#fff 48px);touch-action:none;cursor:crosshair}.rm-photo-label{display:flex!important;align-items:center;gap:9px;color:#123b58!important;font-size:14px!important}.rm-photo-label input{width:20px;height:20px;flex:none}.admin-modal-backdrop{position:fixed;inset:0;background:#0b1f3388;z-index:5000;display:flex;align-items:center;justify-content:center;padding:20px}.admin-modal{background:#fff;color:#0b1f33;border-radius:16px;width:min(760px,100%);max-height:90vh;overflow:auto;padding:24px;box-shadow:0 20px 60px #0005}.admin-modal h2{margin-top:0}.admin-modal .modal-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}.admin-modal .field{margin-bottom:12px}.admin-modal .field label{display:block;color:#66788a;font-size:12px;font-weight:700;margin-bottom:6px}.admin-modal .field input,.admin-modal .field select,.admin-modal .field textarea{width:100%;padding:10px;border:1px solid #e4ebf1;border-radius:9px;font:inherit}.admin-modal .form-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}.admin-modal .full{grid-column:1/-1}@media(max-width:600px){.admin-modal .form-grid{grid-template-columns:1fr}.admin-modal .full{grid-column:auto}}'; document.head.appendChild(style);
  }

  let returnSignatureHasInk = false;
  let returnSignatureDrawing = false;

  function closeReturnModal() { $('return-modal-backdrop')?.remove(); returnSignatureHasInk = false; returnSignatureDrawing = false; }

  function setupReturnSignatureCanvas() {
    const canvas = $('rm-signature-canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(150 * ratio);
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.lineWidth = 2.2;
    context.lineCap = 'round';
    context.strokeStyle = '#102d46';
    returnSignatureHasInk = false;
    const point = event => { const bounds = canvas.getBoundingClientRect(); return [event.clientX - bounds.left, event.clientY - bounds.top]; };
    canvas.onpointerdown = event => { event.preventDefault(); returnSignatureDrawing = true; returnSignatureHasInk = true; canvas.setPointerCapture(event.pointerId); const [x,y] = point(event); context.beginPath(); context.moveTo(x,y); };
    canvas.onpointermove = event => { if (!returnSignatureDrawing) return; event.preventDefault(); const [x,y] = point(event); context.lineTo(x,y); context.stroke(); };
    canvas.onpointerup = () => { returnSignatureDrawing = false; };
    canvas.onpointercancel = () => { returnSignatureDrawing = false; };
  }

  function clearReturnSignature() {
    const canvas = $('rm-signature-canvas');
    if (!canvas) return;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    returnSignatureHasInk = false;
    $('rm-signature-status').textContent = 'Signature effacée. Le client peut signer à nouveau.';
  }

  function openReturnModal(id, kind) {
    const reservation = typeof reservations !== 'undefined' ? reservations.find(x => x.id === id) : null;
    if (!reservation) { alert('Réservation introuvable. Actualisez le tableau.'); return; }
    addStyles(); closeReturnModal();
    const isRest = kind === 'restitution';
    document.body.insertAdjacentHTML('beforeend', `<div id="return-modal-backdrop" class="admin-modal-backdrop"><div class="admin-modal" role="dialog" aria-modal="true" aria-labelledby="return-modal-title"><h2 id="return-modal-title">${isRest ? 'Fiche de restitution' : 'Fiche de dégradation'}</h2><p class="notice"><strong>Réservation :</strong> ${esc(reservation.reference)}<br><strong>Locataire :</strong> ${esc(reservation.customer_name)}<br><strong>Date du constat :</strong> ${today()} — ${new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}</p><form id="return-modal-form"><input id="rm-reservation-id" type="hidden" value="${esc(reservation.id)}"><input id="rm-kind" type="hidden" value="${esc(kind)}"><div class="form-grid"><div class="field"><label for="rm-km">Kilométrage retour (km)</label><input id="rm-km" type="number" min="0" required></div><div class="field"><label for="rm-keys">Nombre de clés restituées</label><input id="rm-keys" type="number" min="0" required></div><div class="field"><label for="rm-fuel">Niveau carburant retour</label><select id="rm-fuel" required><option value="">Choisir</option><option value="0">0</option><option value="1/4">¼</option><option value="1/3">⅓</option><option value="1/2">½</option><option value="3/4">¾</option><option value="1/1">¹/¹</option></select></div><div class="field"><label for="rm-fuel-status">État carburant</label><select id="rm-fuel-status" required><option value="">Choisir</option><option value="ok">OK</option><option value="nok">NOK</option></select></div><div class="field"><label for="rm-amount">Montant estimatif / dû (Ar)</label><input id="rm-amount" type="number" min="0" value="0" required></div><div class="field"><label for="rm-due-date">Date d’échéance</label><input id="rm-due-date" type="date"></div><div class="field"><label for="rm-payment-status">Statut du paiement</label><select id="rm-payment-status"><option value="unpaid">Reste à payer</option><option value="paid">Payé</option></select></div><div class="field full"><label for="rm-details">${isRest ? 'Observations de restitution' : 'Dégradation constatée / localisation'}</label><textarea id="rm-details" rows="4" placeholder="${isRest ? 'État du véhicule, réserves ou écarts.' : 'Zone touchée, description précise et réserves du client.'}"></textarea></div><div class="field full"><label class="rm-photo-label"><input id="rm-photos-whatsapp" type="checkbox"> Photos prises et envoyées au dossier par WhatsApp</label><small>Les photos sont envoyées via WhatsApp; cette fiche ne téléverse pas les images.</small></div></div><section class="rm-signature-section" aria-labelledby="rm-signature-heading"><h3 id="rm-signature-heading">Signature du client</h3><p>Demandez au client de signer dans la zone ci-dessous. La signature confirme la prise de connaissance de la fiche.</p><canvas id="rm-signature-canvas" class="rm-signature-canvas" tabindex="0" role="img" aria-label="Zone tactile pour dessiner la signature du client">Zone de signature du client</canvas><div class="modal-actions"><button type="button" class="btn outline" id="rm-signature-clear">Effacer la signature</button></div><p id="rm-signature-status" role="status" aria-live="polite"></p></section><div class="modal-actions"><button type="button" class="btn outline" id="rm-cancel">Annuler</button><button type="submit" class="btn primary" id="rm-submit">Enregistrer et générer le PDF signé</button></div></form><p id="rm-result" class="notice hidden" role="alert" aria-live="assertive"></p></div></div>`);
    $('rm-cancel').addEventListener('click', closeReturnModal);
    $('rm-signature-clear').addEventListener('click', clearReturnSignature);
    requestAnimationFrame(setupReturnSignatureCanvas);
    $('return-modal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const result = $('rm-result');
      if (!returnSignatureHasInk) { $('rm-signature-status').textContent = 'La signature du client est obligatoire pour générer cette fiche.'; $('rm-signature-canvas').focus(); return; }
      const clientSignature = $('rm-signature-canvas').toDataURL('image/png');
      if (clientSignature.length > 500000) { $('rm-signature-status').textContent = 'La signature est trop volumineuse. Effacez-la et recommencez.'; return; }
      const printWindow = window.open('', '_blank');
      if (!printWindow) { result.classList.remove('hidden'); result.textContent = 'Autorisez les fenêtres pop-up pour générer le PDF.'; return; }
      printWindow.document.write('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Préparation de la fiche</title><body>Chargement des signatures et préparation du document…</body></html>');
      const button = $('rm-submit'); button.disabled = true; result.classList.add('hidden');
      try {
        await window.loadLessorSignature?.();
        const lessorSignature = window.getLessorSignatureForPrint?.() || '';
        if (!lessorSignature) throw new Error('Signature permanente introuvable. Enregistrez-la d’abord dans l’onglet « Ma signature ».');
        const payload = {recorded_at:new Date().toISOString(),km_return:Number($('rm-km').value),keys_returned:Number($('rm-keys').value),fuel_return:$('rm-fuel').value,fuel_status:$('rm-fuel-status').value,degradation:$('rm-details').value.trim(),amount_due:Number($('rm-amount').value||0),due_date:$('rm-due-date').value||null,payment_status:$('rm-payment-status').value,photos_sent_whatsapp:$('rm-photos-whatsapp').checked,customer_name:reservation.customer_name,client_signature_data:clientSignature,lessor_signature_data:lessorSignature};
        const saved = await window.rentCarSupabase.from('return_forms').insert({reservation_id:reservation.id,kind,payload});
        if (saved.error) throw saved.error;
        openReturnPdf(reservation,payload,kind,printWindow);
        closeReturnModal();
      } catch (error) {
        printWindow.close(); result.classList.remove('hidden'); result.textContent = `Fiche non enregistrée : ${error?.message||error}`;
      } finally { button.disabled = false; }
    });
  }

  function openReturnPdf(reservation,payload,kind,win=window.open('','_blank')) {
    if (!win) { alert('Autorisez les fenêtres pop-up pour générer le PDF.'); return; }
    const isRest=kind==='restitution',prefix=isRest?'RESTIT':'DEGRAD';
    const title=isRest?'FICHE DE RESTITUTION DU VÉHICULE':'FICHE DE DÉGRADATION ET SOMMES DUES';
    const stampUrl=new URL('images/owner-stamp.png',location.href).href;
    const signature=(src,alt)=>`<img src="${esc(src)}" alt="${alt}">`;
    const html=`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${prefix}_RCS_${esc(reservation.reference)}</title><style>body{font:14px Arial;line-height:1.5;padding:30px;color:#0b1f33;max-width:820px;margin:auto}h1{color:#0d5c8f;text-align:center;font-size:22px}h2{border-bottom:1px solid #ddd;padding-bottom:8px}.box{border:1px solid #ccd5dd;border-radius:8px;padding:14px;margin:12px 0}.total{font-size:20px;font-weight:bold;color:#a7700d}.sign{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:42px;break-inside:avoid}.sign>div{min-height:175px;border-top:1px solid #777;padding-top:8px}.sign img{display:block;max-width:180px;max-height:95px;object-fit:contain;margin:10px auto}.sign .stamp{max-width:110px;max-height:100px}.legal{font-size:11px;color:#526577;border-left:3px solid #d9a441;padding:8px 12px}@media print{body{padding:0}.sign{break-inside:avoid}}@media(max-width:600px){body{padding:12px}.sign{gap:12px}}</style></head><body><h1>${title}</h1><p><strong>Référence :</strong> ${esc(reservation.reference)}<br><strong>Locataire :</strong> ${esc(reservation.customer_name)}<br><strong>Réservation :</strong> du ${new Date(reservation.start_at).toLocaleString('fr-FR')} au ${new Date(reservation.end_at).toLocaleString('fr-FR')}</p><h2>Constat enregistré</h2><div class="box"><p><strong>Date et heure :</strong> ${new Date(payload.recorded_at).toLocaleString('fr-FR')}</p><p><strong>Kilométrage retour :</strong> ${esc(payload.km_return)} km<br><strong>Clés restituées :</strong> ${esc(payload.keys_returned)}<br><strong>Carburant au retour :</strong> ${esc(payload.fuel_status==='ok'?'OK':'NOK')} · ${esc(payload.fuel_return)}</p><p><strong>${isRest?'Observations':'Dégradation constatée'} :</strong><br>${esc(payload.degradation||'Aucune')}</p><p><strong>Photos :</strong> ${payload.photos_sent_whatsapp?'prises et envoyées via WhatsApp':'non confirmées'}</p></div><p class="total">Montant ${payload.payment_status==='paid'?'payé':'estimatif / restant'} : ${money(payload.amount_due)}</p><p><strong>Date d’échéance :</strong> ${payload.due_date?new Date(`${payload.due_date}T12:00:00`).toLocaleDateString('fr-FR'):'—'}<br><strong>Statut :</strong> ${payload.payment_status==='paid'?'Payé':'Reste à payer'}</p><p>${factAt}</p><p class="legal">La signature client confirme la prise de connaissance du constat. Elle ne vaut pas à elle seule reconnaissance de responsabilité ni acceptation d’un montant contesté. Tout montant demeure à justifier.</p><div class="sign"><div><strong>CLIENT — prise de connaissance</strong><p>${esc(reservation.customer_name)}</p>${signature(payload.client_signature_data,'Signature du client')}</div><div><strong>LOUEUR — ANDRIANASOLO Volandrato</strong>${signature(payload.lessor_signature_data,'Signature permanente du loueur')}<img class="stamp" src="${stampUrl}" alt="Tampon Rent Car Service"></div></div><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),250));<\/script></body></html>`;
    win.document.open(); win.document.write(html); win.document.close();
  }

  function printDocumentEnhanced(id, kind) {
    const reservation = typeof reservations !== 'undefined' ? reservations.find(x => x.id === id) : null;
    const vehicle = reservation && typeof vehicles !== 'undefined' ? vehicles.find(x => x.id === reservation.vehicle_id) || {} : {};
    if (!reservation) return;
    const groupRows = window.RentCarBookingPeriods?.groupReservations(reservation, typeof reservations !== 'undefined' ? reservations : []) || [reservation];
    const groupTotal = groupRows.reduce((sum, row) => sum + Number(row.total_amount || 0), 0);
    const groupPaid = groupRows.reduce((sum, row) => sum + (typeof paidFor === 'function' ? paidFor(row) : Number(row.deposit_amount || 0)), 0);
    const groupPromoDiscount = groupRows.reduce((sum, row) => sum + Number(row.promo_discount || 0), 0);
    const groupPromoCode = groupRows.find(row => Number(row.promo_discount || 0) > 0)?.promo_code || '';
    const promoReceipt = kind === 'invoice' && groupPromoDiscount > 0 ? `<p><strong>Code promo utilisé :</strong> ${esc(groupPromoCode)} — réduction accordée : ${money(groupPromoDiscount)} (déjà déduite du total).</p>` : '';
    const groupPeriods = groupRows.map((row, index) => `<div>Période ${index + 1} : ${new Date(row.start_at).toLocaleString('fr-FR')} → ${new Date(row.end_at).toLocaleString('fr-FR')}</div>`).join('');
    const title = kind === 'invoice' ? 'FACTURE' : 'CONTRAT DE LOCATION';
    const paid = groupPaid;
    const html = `<html><head><title>${title} ${esc(reservation.reference)}</title><style>body{font:14px Arial;line-height:1.5;padding:35px;color:#0b1f33;max-width:820px;margin:auto}h1{color:#0d5c8f;text-align:center}h2{border-bottom:1px solid #ddd;padding-bottom:8px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 25px}.total{font-size:20px;font-weight:bold;color:#a7700d}.sign{display:flex;justify-content:space-between;margin-top:90px}</style></head><body><h1>${title}</h1><p><strong>Référence :</strong> ${esc(reservation.reference)}<br><strong>Locataire :</strong> ${esc(reservation.customer_name)}<br><strong>Téléphone :</strong> ${esc(reservation.customer_phone)}</p><h2>Véhicule et périodes</h2><div class="grid"><div>Véhicule : ${esc(vehicle.name || vehicle.model || '—')}</div><div>Immatriculation : ${esc(vehicle.registration_number || '—')}</div><div>${groupPeriods}</div><div>Total : ${money(groupTotal)}</div><div>Acompte : ${money(paid)}</div></div><p class="total">Reste à payer : ${money(Math.max(0, groupTotal - paid))}</p>${promoReceipt}${kind === 'contract' ? '<h2>Conditions</h2><p>Le locataire s’engage à respecter les conditions de location, d’utilisation, de vérification et de restitution du véhicule. Les dommages, retards, pertes, carburant, clés et frais imputables restent dus selon les justificatifs disponibles.</p>' : '<p>Cette facture présente les montants enregistrés pour le groupe de réservation.</p>'}<p>${factAt}</p><div class="sign"><span>LOCATAIRE : ${esc(reservation.customer_name)}<br><br>Signature :</span><span>LOUEUR<br><br>Signature :</span></div><script>window.print()<\/script></body></html>`;
    const win = window.open('', '_blank'); win.document.write(html); win.document.close();
  }

  function addMaintenanceFields() {
    const form = $('maintenance-form');
    if (!form || $('m-incident-kind')) return;
    $('m-type')?.closest('.field')?.insertAdjacentHTML('afterend', '<div class="field"><label>Nature</label><select id="m-incident-kind"><option value="maintenance">Maintenance</option><option value="panne">Panne</option><option value="accident">Accident</option></select></div>');
    $('m-reason')?.closest('.field')?.insertAdjacentHTML('afterend', '<div class="field"><label>Client concerné</label><input id="m-client-name" placeholder="Nom du client"></div><div class="field"><label>Commande / référence</label><input id="m-work-order" placeholder="Bon ou commande"></div><div class="field"><label>Montant payé par le client (Ar)</label><input id="m-client-paid" type="number" min="0" value="0"></div><div class="field"><label>Reste à payer (Ar)</label><input id="m-remaining-due" type="number" min="0" value="0"></div><div class="field"><label>Date d’échéance</label><input id="m-due-date" type="date"></div><div class="field full"><label>Historique panne / accident</label><textarea id="m-incident-details" rows="3" placeholder="Chronologie, diagnostic, pièces et travaux..."></textarea></div>');
    form.addEventListener('submit', async (event) => {
      event.preventDefault(); event.stopImmediatePropagation();
      const payload = { vehicle_id: $('m-vehicle').value, maintenance_type: $('m-type').value, incident_kind: $('m-incident-kind').value, component: $('m-component').value, reason: $('m-reason').value, incident_details: $('m-incident-details').value, work_order_reference: $('m-work-order').value, client_name: $('m-client-name').value, amount: Number($('m-amount').value || 0), client_paid: Number($('m-client-paid').value || 0), remaining_due: Number($('m-remaining-due').value || 0), due_date: $('m-due-date').value || null, maintenance_date: $('m-date').value, odo_km: Number($('m-odo').value || 0), start_at: new Date($('m-start').value).toISOString(), end_at: new Date($('m-end').value).toISOString() };
      const {error} = await window.rentCarSupabase.from('maintenance').insert(payload);
      if (error) { alert(`Erreur : ${error.message}`); return; }
      form.reset(); if ($('m-id')) $('m-id').value = ''; form.classList.add('hidden'); if (typeof refreshAll === 'function') await refreshAll();
    }, true);
  }

  window.editMaintenance = async function(id) {
    const item = (typeof maintenances !== 'undefined' ? maintenances : []).find(row => row.id === id);
    if (!item) return alert('Enregistrement de maintenance introuvable.');
    const set = (id, value) => { const el = $(id); if (el) el.value = value ?? ''; };
    set('m-id', item.id); set('m-vehicle', item.vehicle_id); set('m-type', item.maintenance_type || 'general'); set('m-incident-kind', item.incident_kind || 'maintenance');
    set('m-component', item.component); set('m-reason', item.reason); set('m-incident-details', item.incident_details); set('m-work-order', item.work_order_reference); set('m-client-name', item.client_name);
    set('m-amount', item.amount || 0); set('m-client-paid', item.client_paid || 0); set('m-remaining-due', item.remaining_due || 0); set('m-due-date', item.due_date); set('m-date', item.maintenance_date); set('m-odo', item.odo_km || '');
    const localInput = value => value ? new Date(value).toISOString().slice(0,16) : '';
    set('m-start', localInput(item.start_at)); set('m-end', localInput(item.end_at)); $('maintenance-form')?.classList.remove('hidden'); $('maintenance-form')?.scrollIntoView({behavior:'smooth'});
  };

  function officeBookingMarkup() {
    return `<div id="office-booking" class="card office-booking-card"><div class="section-head"><div><h2>Nouvelle réservation bureau</h2><span class="eyebrow">Même logique que la réservation client</span></div><button type="button" class="btn outline" id="office-booking-toggle">Réduire</button></div><form id="office-booking-form" class="form-grid"><div class="field"><label>Véhicule</label><select id="office-vehicle" required></select></div><div class="field"><label for="office-distance-band">Zone d’utilisation autour de Tana (distance)</label><select id="office-distance-band"><option value="0_30">Tana -> 30 km</option><option value="30_100">Tana -> 100 km</option><option value="100_200">Tana -> 200 km</option><option value="over_200">Tana -> +200 km</option></select><small class="field-note" id="office-distance-note">La limite porte sur la distance du trajet aller vers la destination ; le retour n’est pas compté une seconde fois. Au-delà de 30 km, le tarif journalier du palier s’applique.</small></div><div class="field"><label>Type de location</label><select id="office-rental-type"><option value="day">Jour — 07h00 à 18h00</option><option value="night">Nuit — 19h00 à 06h00</option><option value="24h">24 heures</option></select></div><div class="field"><label>Date de départ</label><input id="office-start-date" type="date" required></div><div class="field"><label>Heure de départ</label><input id="office-start-time" type="time" value="07:00" required></div><div class="field"><label>Date de retour</label><input id="office-end-date" type="date" required></div><div class="field"><label>Heure de retour</label><input id="office-end-time" type="time" value="18:00" required></div><div class="field full"><label>Client existant</label><select id="office-existing-customer"><option value="">Nouveau client</option></select><small class="field-note">Choisissez un client pour préremplir ses informations.</small></div><div class="field"><label>Nom et prénom</label><input id="office-name" required></div><div class="field"><label>Téléphone</label><input id="office-phone" required></div><div class="field"><label>WhatsApp</label><input id="office-whatsapp" required></div><div class="field"><label>Email</label><input id="office-email" type="email"></div><div class="field full"><label>Adresse</label><input id="office-address"></div><div class="field"><label>Permis de conduire</label><input id="office-license"></div><div class="field"><label>Numéro CIN</label><input id="office-cin"></div><div class="field"><label>Départ</label><input id="office-from" placeholder="Lieu de départ"></div><div class="field"><label>Destination</label><input id="office-to" placeholder="Destination"></div><div class="field"><label><input id="office-delivery" type="checkbox"> Livraison — 20 000 Ar</label></div><div class="field"><label><input id="office-recovery" type="checkbox"> Récupération — 20 000 Ar</label></div><div class="field"><label><input id="office-driver" type="checkbox"> Chauffeur</label></div><div class="field"><label>Code promo manuel</label><input id="office-promo" placeholder="7JOUR ou 10JOUR"></div><div class="field"><label>Acompte (Ar)</label><input id="office-deposit" type="number" min="0" value="0"></div><div class="field"><label>Mode de paiement</label><select id="office-payment"><option value="">Aucun acompte</option><option value="espece">Espèce</option><option value="mobile_money">Mobile Money</option></select></div><div class="field full"><label>Notes</label><textarea id="office-notes" rows="2"></textarea></div><div class="field full"><p id="office-quote" class="booking-result"></p><button class="btn primary" type="submit">Enregistrer la réservation bureau</button></div></form><p id="office-result" class="booking-result"></p></div>`;
  }

  function calculateOfficeBookingQuote(vehicle, start, end, options = {}) {
    if (!vehicle || !start || !end || end <= start) return null;
    const hours = (end - start) / 3600000;
    const billedHours = Math.max(1, Math.ceil(hours));
    const days = Math.max(1, Math.ceil(hours / 24));
    const rate12 = Number(vehicle.price_12h || vehicle.price_per_day || 0);
    const hasRate24 = Number(vehicle.price_24h) > 0;
    const rate24 = hasRate24 ? Number(vehicle.price_24h) : 0;
    const distanceBand = options.distanceBand || '0_30';
    const bandPriceKeys = { '30_100': 'price_30_100_per_day', '100_200': 'price_100_200_per_day', 'over_200': 'price_over_200_per_day' };
    const bandLabels = { '0_30': 'Tana -> 30 km', '30_100': 'Tana -> 100 km', '100_200': 'Tana -> 200 km', 'over_200': 'Tana -> +200 km' };
    const bandRate = bandPriceKeys[distanceBand] ? Math.max(0, Number(vehicle[bandPriceKeys[distanceBand]] || 0)) : 0;
    let rentalBeforeDiscount = 0;
    let requiresQuote = false;
    let quoteReason = '';

    if (distanceBand !== '0_30') {
      if (bandRate <= 0) { requiresQuote = true; quoteReason = 'Tarif de ce palier non renseigné'; }
      else rentalBeforeDiscount = bandRate * days;
    } else if (billedHours <= 12) rentalBeforeDiscount = rate12;
    else if (billedHours > 48) rentalBeforeDiscount = rate12 * days;
    else if (!hasRate24) { requiresQuote = true; quoteReason = 'Tarif 24 heures non renseigné'; }
    else if (billedHours <= 24) rentalBeforeDiscount = rate24;
    else if (billedHours <= 36) rentalBeforeDiscount = rate24 + rate12;
    else rentalBeforeDiscount = rate24 * 2;

    const discountRate = billedHours > 48 ? (days >= 10 ? 0.10 : days >= 5 ? 0.03 : 0) : 0;
    const rental = requiresQuote ? 0 : Math.round(rentalBeforeDiscount * (1 - discountRate));
    const durationDiscount = requiresQuote ? 0 : rentalBeforeDiscount - rental;
    const deliveryFee = options.delivery ? 20000 : 0;
    const recoveryFee = options.recovery ? 20000 : 0;
    const driverRate = Number(vehicle.driver_mode === 'with_driver' ? (vehicle.extra_driver_fee || 0) : (vehicle.driver_fee || 30000));
    const chauffeurFee = options.driver ? driverRate * days : 0;
    const extraFees = deliveryFee + recoveryFee + chauffeurFee;
    return { vehicle, start, end, hours, billedHours, days, rate12, rate24, distanceBand, distanceLabel: bandLabels[distanceBand] || bandLabels['0_30'], bandRate, rentalBeforeDiscount, durationDiscount, automaticDiscount: durationDiscount, rental, deliveryFee, recoveryFee, chauffeurFee, options: extraFees, totalBeforeDiscount: rentalBeforeDiscount + extraFees, total: rental + extraFees, requiresQuote, quoteReason };
  }

  function officePromoEligibility(quote, promo) {
    if (!promo) return { valid: true, discount: 0 };
    const minimumDays = Number(promo.minimum_days || 0);
    if (minimumDays && Number(quote?.days || 0) < minimumDays) {
      return { valid: false, discount: 0, message: `Le code ${promo.code} nécessite au moins ${minimumDays} jours.` };
    }
    const automaticDiscount = Math.max(0, Number(quote?.automaticDiscount ?? quote?.durationDiscount ?? 0));
    const base = Math.max(0, Number(quote?.totalBeforeDiscount ?? (Number(quote?.total || 0) + automaticDiscount)));
    const raw = promo.discount_type === 'percent' ? base * Number(promo.discount_value || 0) / 100 : Number(promo.discount_value || 0);
    const candidate = Math.round(Math.min(base, Math.max(0, raw)));
    const applies = candidate > automaticDiscount;
    return { valid: true, discount: applies ? candidate - automaticDiscount : 0, appliedPromoDiscount: applies ? candidate : 0, automaticDiscount };
  }

  window.RentCarOfficePricing = { quote: calculateOfficeBookingQuote, promoEligibility: officePromoEligibility };

  function setupOfficeBooking() {
    const table = $('reservations-table'); if (!table || $('office-booking')) return;
    const db = window.rentCarSupabase;
    table.insertAdjacentHTML('beforebegin', officeBookingMarkup());
    const form = $('office-booking-form');
    const ids = ['office-vehicle','office-distance-band','office-start-date','office-start-time','office-end-date','office-end-time','office-rental-type','office-deposit','office-delivery','office-recovery','office-driver','office-promo'];
    const moneyValue = value => `${Number(value || 0).toLocaleString('fr-FR')} Ar`;
    const getQuote = () => {
      const vehicle = (typeof vehicles !== 'undefined' ? vehicles : []).find(item => item.id === $('office-vehicle')?.value);
      const startValue = $('office-start-date')?.value && $('office-start-time')?.value ? new Date(`${$('office-start-date').value}T${$('office-start-time').value}`) : null;
      const endValue = $('office-end-date')?.value && $('office-end-time')?.value ? new Date(`${$('office-end-date').value}T${$('office-end-time').value}`) : null;
      if (!startValue || !endValue || endValue <= startValue) return null;
      return calculateOfficeBookingQuote(vehicle, startValue, endValue, {
        distanceBand: $('office-distance-band')?.value || '0_30',
        delivery: $('office-delivery').checked,
        recovery: $('office-recovery').checked,
        driver: $('office-driver').checked
      });
    };
    const refreshDistanceLabels = () => {
      const vehicle = (typeof vehicles !== 'undefined' ? vehicles : []).find(item => item.id === $('office-vehicle')?.value);
      const select = $('office-distance-band');
      if (!select) return;
      const perDay = value => { const amount = Number(value || 0); return amount > 0 ? `${moneyValue(amount)}/jour` : 'Sur devis'; };
      const labels = {
        '0_30': vehicle ? `Tana -> 30 km — 12 h : ${vehicle.price_12h || vehicle.price_per_day ? moneyValue(vehicle.price_12h || vehicle.price_per_day) : 'Sur devis'} · 24 h : ${Number(vehicle.price_24h) > 0 ? moneyValue(vehicle.price_24h) : 'Sur devis'}` : 'Tana -> 30 km',
        '30_100': `Tana -> 100 km — ${perDay(vehicle?.price_30_100_per_day)}`,
        '100_200': `Tana -> 200 km — ${perDay(vehicle?.price_100_200_per_day)}`,
        'over_200': `Tana -> +200 km — ${perDay(vehicle?.price_over_200_per_day)}`
      };
      Array.from(select.options || []).forEach(option => { if (labels[option.value]) option.textContent = labels[option.value]; });
    };
    const refresh = () => {
      refreshDistanceLabels();
      const quote = getQuote();
      const element = $('office-quote');
      if (!quote) { if (element) element.textContent = ''; return; }
      if (quote.requiresQuote) { element.textContent = `${quote.quoteReason}. Cette période doit être chiffrée avant l’enregistrement.`; return; }
      const autoDiscount = quote.durationDiscount ? ` − remise automatique de durée ${moneyValue(quote.durationDiscount)}` : '';
      element.textContent = `${quote.vehicle.name || [quote.vehicle.make, quote.vehicle.model].filter(Boolean).join(' ')} · ${quote.vehicle.uid != null ? `UID-${String(quote.vehicle.uid).padStart(6, '0')}` : 'UID —'} · Plaque ${quote.vehicle.registration_number || '—'} · Zone : ${quote.distanceLabel} — ${quote.days} jour(s) — Location ${moneyValue(quote.rentalBeforeDiscount)}${autoDiscount} + options ${moneyValue(quote.options)} = ${moneyValue(quote.total)}`;
    };
    ids.forEach(id => $(id)?.addEventListener('input', refresh));
    ids.forEach(id => $(id)?.addEventListener('change', refresh));
    $('office-booking-toggle')?.addEventListener('click', () => {
      form.classList.toggle('hidden');
      $('office-booking-toggle').textContent = form.classList.contains('hidden') ? 'Développer' : 'Réduire';
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const quote = getQuote();
      const result = $('office-result');
      if (!quote) return result.textContent = 'Vérifiez le véhicule et les dates.';
      if (quote.requiresQuote) return result.textContent = `${quote.quoteReason}. Saisissez d’abord un tarif validé.`;
      const conflict = (typeof reservations !== 'undefined' ? reservations : []).some(row => row.vehicle_id === quote.vehicle.id && ['reserved','pre_reserved'].includes(row.status) && new Date(row.start_at) < quote.end && new Date(row.end_at) > quote.start) || (typeof maintenances !== 'undefined' ? maintenances : []).some(row => row.vehicle_id === quote.vehicle.id && new Date(row.start_at) < quote.end && new Date(row.end_at) > quote.start);
      if (conflict) return result.textContent = 'Ce véhicule est indisponible sur cette période.';

      let promo = null;
      let discount = 0;
      const code = $('office-promo').value.trim().toUpperCase();
      if (code) {
        let lookup;
        try {
          lookup = await db.rpc('validate_public_promo_code', { p_code: code, p_days: quote.days });
        } catch (error) {
          console.error('La validation du code promo a échoué.', error);
          return result.textContent = 'La vérification du code est indisponible. Réessayez dans un instant.';
        }
        if (lookup.error) return result.textContent = 'La vérification du code est indisponible. Réessayez dans un instant.';
        if (!lookup.data?.valid || !lookup.data?.promo) return result.textContent = lookup.data?.message || 'Code inexistant ou incorrect. Vérifiez la référence de votre facture.';
        promo = lookup.data.promo;
        const promoState = officePromoEligibility(quote, promo);
        if (!promoState.valid) return result.textContent = promoState.message;
        discount = promoState.discount;
      }
      const promoState = promo ? officePromoEligibility(quote, promo) : { appliedPromoDiscount: 0 };
      const total = Math.max(0, quote.total - discount);
      const deposit = Math.max(0, Number($('office-deposit').value || 0));
      if (deposit > total) return result.textContent = 'L’acompte ne peut pas dépasser le montant total après remise.';
      const paymentMethod = $('office-payment').value || null;
      if (deposit > 0 && !paymentMethod) return result.textContent = 'Sélectionnez le mode de paiement de l’acompte.';
      const customer = {
        full_name: $('office-name').value.trim(), phone: $('office-phone').value.trim(), whatsapp_phone: $('office-whatsapp').value.trim(),
        email: $('office-email').value.trim() || null, address: $('office-address').value.trim() || null,
        driving_license: $('office-license').value.trim() || null, cin: $('office-cin').value.trim() || null
      };
      const customerResult = await db.from('customers').insert(customer).select('id').single();
      if (customerResult.error) return result.textContent = `Client non enregistré : ${customerResult.error.message}`;
      const payload = {
        vehicle_id: quote.vehicle.id, customer_id: customerResult.data.id, customer_name: customer.full_name,
        customer_phone: customer.phone, whatsapp_phone: customer.whatsapp_phone, customer_email: customer.email,
        customer_address: customer.address, customer_license: customer.driving_license, customer_cin: customer.cin,
        start_at: quote.start.toISOString(), end_at: quote.end.toISOString(), with_driver: $('office-driver').checked,
        rental_type: $('office-rental-type').value, daily_rate: quote.rate12, rate_12h: quote.rate12, rate_24h: quote.rate24,
        days: quote.days, distance_band: quote.distanceBand, distance_km: null,
        trip_from: $('office-from').value.trim() || null, trip_to: $('office-to').value.trim() || null,
        delivery_fee: quote.deliveryFee, recovery_fee: quote.recoveryFee, chauffeur_fee: quote.chauffeurFee,
        extra_fees: quote.options, total_amount: total, promo_code: promoState.appliedPromoDiscount ? promo?.code || null : null, promo_discount: promoState.appliedPromoDiscount || 0,
        deposit_amount: deposit, payment_method: paymentMethod,
        notes: $('office-notes').value.trim() || null, status: 'reserved'
      };
      const reservationResult = await db.from('reservations').insert(payload).select('reference').single();
      if (reservationResult.error) return result.textContent = `Réservation non enregistrée : ${reservationResult.error.message}`;
      result.textContent = `Réservation ${reservationResult.data.reference} enregistrée.${promoState.appliedPromoDiscount ? ` Code promo appliqué : ${moneyValue(promoState.appliedPromoDiscount)}, en remplacement de la remise automatique.` : (promo ? ' La remise automatique, plus avantageuse, est conservée et le code n’est pas consommé.' : '')}`;
      form.reset();
      refresh();
      if (typeof refreshAll === 'function') await refreshAll();
    });
    window.refreshOfficeVehicles = () => {
      if (!$('office-vehicle')) return;
      $('office-vehicle').innerHTML = (typeof vehicles !== 'undefined' ? vehicles : []).slice().sort((a, b) => Number(a.price_per_day || 0) - Number(b.price_per_day || 0)).map(vehicle => `<option value="${vehicle.id}">${esc(vehicle.name || [vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Voiture')} · ${vehicle.uid != null ? `UID-${String(vehicle.uid).padStart(6, '0')}` : 'UID —'} · Plaque ${esc(vehicle.registration_number || '—')} — ${money(vehicle.price_per_day)}</option>`).join('');
    };
    window.refreshOfficeVehicles();
    const customerSelect = $('office-existing-customer');
    const customerFields = {name:'office-name', phone:'office-phone', whatsapp_phone:'office-whatsapp', email:'office-email', address:'office-address', driving_license:'office-license', cin:'office-cin'};
    const findCustomer = id => (typeof customers !== 'undefined' ? customers : []).find(customer => customer.id === id);
    const applyCustomer = id => {
      const customer = id ? findCustomer(id) : null;
      Object.entries(customerFields).forEach(([key, fieldId]) => { const field = $(fieldId); if (field) field.value = customer?.[key] || ''; });
    };
    window.refreshOfficeCustomers = () => {
      if (!customerSelect) return;
      const current = customerSelect.value;
      const rows = typeof customers !== 'undefined' ? customers : [];
      customerSelect.innerHTML = '<option value="">Nouveau client</option>' + rows.map(customer => `<option value="${esc(customer.id)}">${esc(customer.full_name)} — ${esc(customer.phone || 'Téléphone non renseigné')}</option>`).join('');
      if (rows.some(customer => customer.id === current)) customerSelect.value = current;
    };
    customerSelect?.addEventListener('change', () => applyCustomer(customerSelect.value));
    window.refreshOfficeCustomers();
  }

  function ensureBookingSettingsControl(form) {
    if ($('settings-booking-open')) return;
    const field = document.createElement('div');
    field.className = 'field full';
    field.innerHTML = '<h3>Réservations en ligne</h3><label for="settings-booking-open">État des réservations client</label><select id="settings-booking-open"><option value="true">Ouvertes — les clients peuvent envoyer une demande</option><option value="false">Fermées — les clients voient un message WhatsApp</option></select><small class="field-note">Enregistrez les paramètres pour appliquer le changement au site client. Les réservations déjà enregistrées ne sont pas modifiées.</small>';
    const seoHeading = [...form.querySelectorAll('h3')].find(heading => heading.textContent.includes('Référencement Google'));
    if (seoHeading) seoHeading.before(field); else form.prepend(field);
  }

  window.loadSiteSettingsAdmin = async function() {
    const form = $('site-settings-form'); if (!form || !window.rentCarSupabase) return;
    ensureBookingSettingsControl(form);
    const fallback = {header:{nom:'Rent Car Service',suffixe:'',logo_url:'images/logo.png'},footer:{adresse:'67 Ha Nord Ouest, Parking FJKM SALEMA',telephone:'034 91 207 26',whatsapp:'261349120726',nif:'',stat:''},social_links:{facebook:'',tiktok:'',instagram:'',maps:''},seo:{title:'Rent Car Service | Location de voiture à Antananarivo',description:'Rent Car Service propose la location de voitures avec ou sans chauffeur à Antananarivo et dans les provinces de Madagascar.',canonical:'https://avolandrato-blip.github.io/rent-car-services/'}};
    const result = await window.rentCarSupabase.from('site_settings').select('settings').eq('id',true).maybeSingle();
    if (result.error) { const out = $('settings-result'); if (out) { out.textContent = `Erreur de chargement : ${result.error.message}`; out.classList.add('error'); } return; }
    const settings = result.data?.settings || fallback;
    const values = {'settings-name':settings.header?.nom,'settings-suffixe':settings.header?.suffixe,'settings-logo':settings.header?.logo_url,'settings-address':settings.footer?.adresse,'settings-phone':settings.footer?.telephone,'settings-whatsapp':settings.footer?.whatsapp,'settings-nif':settings.footer?.nif,'settings-stat':settings.footer?.stat,'settings-facebook':settings.social_links?.facebook,'settings-tiktok':settings.social_links?.tiktok,'settings-instagram':settings.social_links?.instagram,'settings-maps':settings.social_links?.maps,'settings-seo-title':settings.seo?.title,'settings-seo-description':settings.seo?.description,'settings-seo-canonical':settings.seo?.canonical};
    Object.entries(values).forEach(([id,value])=>{if($(id))$(id).value=value||'';});
    $('settings-booking-open').value = settings.booking?.online_open === false ? 'false' : 'true';
    if (!form.dataset.bound) {
      form.dataset.bound='1';
      form.addEventListener('submit',async event=>{
        event.preventDefault();
        const out=$('settings-result');
        const existingResult=await window.rentCarSupabase.from('site_settings').select('settings').eq('id',true).maybeSingle();
        if(existingResult.error){out.textContent=`Erreur : ${existingResult.error.message}`;out.classList.add('error');return;}
        const existing=existingResult.data?.settings||{};
        const settings={
          ...existing,
          header:{...(existing.header||{}),nom:$('settings-name').value.trim(),suffixe:$('settings-suffixe').value.trim(),logo_url:$('settings-logo').value.trim()},
          footer:{...(existing.footer||{}),adresse:$('settings-address').value.trim(),telephone:$('settings-phone').value.trim(),whatsapp:$('settings-whatsapp').value.replace(/\D/g,''),nif:$('settings-nif').value.trim(),stat:$('settings-stat').value.trim()},
          social_links:{...(existing.social_links||{}),facebook:$('settings-facebook').value.trim(),tiktok:$('settings-tiktok').value.trim(),instagram:$('settings-instagram').value.trim(),maps:$('settings-maps').value.trim()},
          seo:{...(existing.seo||{}),title:$('settings-seo-title').value.trim(),description:$('settings-seo-description').value.trim(),canonical:$('settings-seo-canonical').value.trim()},
          booking:{...(existing.booking||{}),online_open:$('settings-booking-open').value==='true'}
        };
        const saved=await window.rentCarSupabase.from('site_settings').upsert({id:true,settings,updated_at:new Date().toISOString()});
        if(saved.error){out.textContent=`Erreur : ${saved.error.message}`;out.classList.add('error');}
        else{out.textContent='Paramètres enregistrés. Le réglage des réservations est appliqué après actualisation du site client.';out.classList.remove('error');}
      });
    }
  };

  window.loadQuotes = async function() {
    const host = $('quotes-table'); if (!host || !window.rentCarSupabase) return;
    const {data, error} = await window.rentCarSupabase.from('quote_requests').select('*,vehicles(name,driver_mode)').order('created_at',{ascending:false});
    if (error) { host.innerHTML = `<div class="empty">Impossible de charger les devis : ${esc(error.message)}</div>`; return; }
    const rows = data || [];
    host.innerHTML = rows.length ? `<table class="table"><thead><tr><th>Référence</th><th>Client</th><th>Véhicule</th><th>Période / zone</th><th>Montant</th><th>Statut</th><th>Actions</th></tr></thead><tbody>${rows.map(q => `<tr><td><strong>${esc(q.reference)}</strong><br><small>${new Date(q.created_at).toLocaleString('fr-FR')}</small></td><td>${esc(q.customer_name)} ${esc(q.customer_first_name)}<br>${esc(q.whatsapp_phone)}<br>${esc(q.customer_address)}</td><td>${esc(q.vehicles?.name||'—')}</td><td>${new Date(q.start_at).toLocaleString('fr-FR')}<br>→ ${new Date(q.end_at).toLocaleString('fr-FR')}<br>${esc(q.zone==='under_150'?'Province ≤ 150 km':q.zone==='over_150'?'Province > 150 km':'Tana')}</td><td>${q.total_amount ? money(q.total_amount) : 'Sur devis'}${q.daily_rate ? `<br><small>${money(q.daily_rate)} / jour × ${q.days}</small>` : ''}</td><td><span class="pill ${esc(q.status)}">${esc(q.status)}</span></td><td><div class="actions"><button class="btn outline" onclick="printQuoteAdmin('${q.id}')">Devis</button>${q.status==='pending'?`<button class="btn primary" onclick="convertQuote('${q.id}')">Convertir en réservation</button>`:''}</div></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aucune demande de devis.</div>';
  };
  window.printQuoteAdmin = async function(id) {
    const {data:q} = await window.rentCarSupabase.from('quote_requests').select('*,vehicles(name,driver_mode)').eq('id',id).single(); if (!q) return;
    const html=`<html><head><title>${window.RentCarExportFilename('DEVIS',q.reference)}</title><style>body{font:14px Arial;line-height:1.5;padding:35px;max-width:820px;margin:auto;color:#0b1f33}h1{text-align:center;color:#0d5c8f}.total{font-size:20px;font-weight:bold;color:#a7700d}</style></head><body><h1>Rent Car Service</h1><h2>DEVIS / FACTURE PRO FORMA</h2><p><strong>Référence :</strong> ${esc(q.reference)}<br><strong>Fait à Antananarivo, le :</strong> ${new Date().toLocaleDateString('fr-FR')}</p><p><strong>Client :</strong> ${esc(q.customer_name)} ${esc(q.customer_first_name)}<br><strong>WhatsApp :</strong> ${esc(q.whatsapp_phone)}<br><strong>Adresse :</strong> ${esc(q.customer_address)}</p><p><strong>Véhicule :</strong> ${esc(q.vehicles?.name||'—')}<br><strong>Période :</strong> ${new Date(q.start_at).toLocaleString('fr-FR')} → ${new Date(q.end_at).toLocaleString('fr-FR')}<br><strong>Zone :</strong> ${esc(q.zone)}<br><strong>Durée :</strong> ${q.days} jour(s)}</p><p class="total">Total : ${q.total_amount?money(q.total_amount):'Sur devis'}</p><p>Après accord du client, cliquez sur « Convertir en réservation » pour créer la réservation et générer ensuite le contrat.</p><script>window.print()<\/script></body></html>`; const w=window.open('','_blank');w.document.write(html);w.document.close();
  };
  window.convertQuote = async function(id) {
    const {data:q,error} = await window.rentCarSupabase.from('quote_requests').select('*,vehicles(name,driver_mode)').eq('id',id).single(); if(error||!q)return alert(error?.message||'Devis introuvable.');
    if(q.status!=='pending')return alert('Ce devis n’est plus en attente.');
    const quotedTotal = Number(q.total_amount||0); const total = quotedTotal || Number(prompt('Saisissez le montant total négocié (Ar) :','')||0); if(!total||total<0)return;
    const deposit=Number(prompt('Acompte reçu (Ar) :','0')||0); if(deposit<0||deposit>total)return alert('Acompte invalide.'); const method=deposit?prompt('Mode de paiement (espece ou mobile_money) :','espece'):'espece';
    const payload={vehicle_id:q.vehicle_id,customer_name:[q.customer_name,q.customer_first_name].filter(Boolean).join(' '),customer_phone:q.whatsapp_phone,whatsapp_phone:q.whatsapp_phone,customer_address:q.customer_address,start_at:q.start_at,end_at:q.end_at,with_driver:q.vehicles?.driver_mode === 'with_driver',rental_type:'day',daily_rate:q.daily_rate||Math.round(total/Math.max(1,q.days)),rate_12h:q.daily_rate||Math.round(total/Math.max(1,q.days)),rate_24h:null,days:q.days,trip_from:q.zone==='city'?'Antananarivo':'Antananarivo',trip_to:q.zone==='city'?'Tana':q.zone==='under_150'?'Province ≤ 150 km':'Province > 150 km',total_amount:total,deposit_amount:deposit,payment_method:deposit?method:null,status:deposit?'reserved':'pre_reserved',province_zone:q.zone,notes:`Conversion du devis ${q.reference}`};
    const created=await window.rentCarSupabase.from('reservations').insert(payload).select('id,reference').single(); if(created.error)return alert(created.error.message);
    const updated=await window.rentCarSupabase.from('quote_requests').update({status:'converted',converted_reservation_id:created.data.id}).eq('id',q.id); if(updated.error)return alert(updated.error.message);
    alert(`Devis converti en réservation ${created.data.reference}. Vous pouvez maintenant générer le contrat dans Réservations.`); if(typeof refreshAll==='function')await refreshAll(); loadQuotes();
  };

  function renderFinance() {
    const grid = document.querySelector('#overview .grid');
    if (!grid || $('finance-summary')) return;
    grid.insertAdjacentHTML('afterend', '<div id="finance-summary" class="section card"><div class="section-head"><h2>Synthèse du chiffre d’affaires</h2><span class="eyebrow">Vue globale · par véhicule · maintenance</span></div><div id="finance-content"></div></div>');
    const confirmed = (typeof reservations !== 'undefined' ? reservations : []).filter(r => ['reserved','completed'].includes(r.status));
    const revenue = confirmed.reduce((sum, r) => sum + Number(r.total_amount || 0), 0);
    const maint = (typeof maintenances !== 'undefined' ? maintenances : []).reduce((sum, m) => sum + Number(m.amount || 0), 0);
    const byCar = {}; confirmed.forEach(r => { const name = r.vehicles?.name || 'Voiture'; byCar[name] = (byCar[name] || 0) + Number(r.total_amount || 0); });
    $('finance-content').innerHTML = `<p><strong>CA général confirmé :</strong> ${money(revenue)} &nbsp; <strong>Dépenses maintenance :</strong> ${money(maint)}</p><div class="table-wrap"><table class="table"><thead><tr><th>Voiture</th><th>CA généré</th></tr></thead><tbody>${Object.entries(byCar).map(([name, total]) => `<tr><td>${esc(name)}</td><td>${money(total)}</td></tr>`).join('') || '<tr><td colspan="2">Aucune réservation confirmée.</td></tr>'}</tbody></table></div>`;
  }

  function csvCell(value) {
    return `"${String(value ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  }

  function downloadCsv(filename, headers, rows) {
    const content = '\ufeff' + [headers, ...rows].map(row => row.map(csvCell).join(';')).join('\r\n');
    const blob = new Blob([content], {type: 'text/csv;charset=utf-8;'});
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function exportClientData() {
    const rows = (typeof reservations !== 'undefined' ? reservations : []).map(r => [
      r.customer_name, r.customer_phone, r.start_at ? new Date(r.start_at).toLocaleDateString('fr-FR') : '', r.vehicles?.name || '', r.customer_cin, r.cin_is_duplicate ? 'Duplicata' : 'Original', r.cin_acquired_place, r.cin_acquired_at, r.customer_license, r.license_acquired_place, r.license_acquired_at, r.status
    ]);
    downloadCsv(`clients-reservations-${new Date().toISOString().slice(0,10)}.csv`, ['Nom du client','Téléphone','Date de réservation','Véhicule','Numéro CIN','Statut CIN','CIN délivrée à','CIN délivrée le','Numéro de permis','Permis délivré à','Permis délivré le','Statut réservation'], rows);
  }

  function getFinancialRows() {
    return confirmedReservationsForAnalysis();
  }

  function exportGlobalRevenue() {
    const rows = getFinancialRows();
    const billed = rows.reduce((a,r) => a + Number(r.total_amount||0), 0);
    const collected = rows.reduce((a,r) => a + (typeof paidFor === 'function' ? paidFor(r) : Number(r.deposit_amount||0)), 0);
    const maintenance = (typeof maintenances !== 'undefined' ? maintenances : []).reduce((a,m) => a + Number(m.amount||0), 0);
    const historical = (typeof customers !== 'undefined' ? customers : []).reduce((a,c) => a + Number(c.historical_paid_total||0), 0);
    downloadCsv(`synthese-financiere-globale-${new Date().toISOString().slice(0,10)}.csv`, ['Indicateur','Montant (Ar)','Nombre'], [['CA facturé actuel',billed,rows.length],['Encaissements actuels',collected,rows.length],['Dépenses de maintenance',maintenance,''],['Résultat actuel après maintenance',collected-maintenance,''],['CA historique encaissé',historical,'']]);
  }

  function exportRevenueByVehicle() {
    const grouped = {};
    getFinancialRows().forEach(r => { const name = r.vehicles?.name || 'Véhicule non renseigné'; const g = grouped[name] ||= {count:0,billed:0,collected:0}; g.count++; g.billed += Number(r.total_amount||0); g.collected += typeof paidFor === 'function' ? paidFor(r) : Number(r.deposit_amount||0); });
    const rows = Object.entries(grouped).sort((a,b) => b[1].collected-a[1].collected).map(([name,g]) => [name,g.count,g.billed,g.collected,Math.max(0,g.billed-g.collected)]);
    downloadCsv(`chiffre-affaires-par-vehicule-${new Date().toISOString().slice(0,10)}.csv`, ['Véhicule','Nombre de locations','CA facturé (Ar)','Montant encaissé (Ar)','Reste à encaisser (Ar)'], rows);
  }

  function confirmedReservationsForAnalysis() {
    return (typeof reservations !== 'undefined' ? reservations : []).filter(r => ['reserved', 'completed'].includes(r.status));
  }

  function renderFinanceAnalysis() {
    const grid = document.querySelector('#overview .grid');
    if (!grid) return;
    let box = $('finance-analysis');
    if (!box) {
      grid.insertAdjacentHTML('afterend', `<div id="finance-analysis" class="section card"><div class="section-head"><div><h2>Synthèse financière</h2><p class="legend">Les montants par date et par voiture concernent les réservations confirmées ou terminées.</p></div><div class="actions"><button class="btn outline" id="export-clients">Exporter les données clients</button><button class="btn outline" id="export-global">Exporter le CA global</button><button class="btn outline" id="export-vehicles">Exporter le CA par véhicule</button><button class="btn outline" id="finance-reset">Réinitialiser les filtres</button></div></div><div class="filters"><label class="field"><span>Date de début</span><input id="finance-from" type="date"></label><label class="field"><span>Date de fin</span><input id="finance-to" type="date"></label><label class="field"><span>Voiture</span><select id="finance-vehicle"><option value="all">Toutes les voitures</option></select></label></div><div id="finance-metrics" class="grid"></div><div id="finance-breakdown" class="table-wrap"></div></div>`);
      box = $('finance-analysis');
      ['finance-from','finance-to','finance-vehicle'].forEach(id => $(id)?.addEventListener('change', renderFinanceAnalysis));
      $('finance-reset')?.addEventListener('click', () => { $('finance-from').value=''; $('finance-to').value=''; $('finance-vehicle').value='all'; renderFinanceAnalysis(); }); $('export-clients')?.addEventListener('click', exportClientData); $('export-global')?.addEventListener('click', exportGlobalRevenue); $('export-vehicles')?.addEventListener('click', exportRevenueByVehicle);
    }
    const allVehicles = typeof vehicles !== 'undefined' ? vehicles : [];
    const vehicleSelect = $('finance-vehicle');
    const currentValue = vehicleSelect?.value || 'all';
    if (vehicleSelect) vehicleSelect.innerHTML = '<option value="all">Toutes les voitures</option>' + allVehicles.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('');
    if (vehicleSelect && allVehicles.some(v => v.id === currentValue)) vehicleSelect.value = currentValue;
    const from = $('finance-from')?.value ? new Date(`${$('finance-from').value}T00:00:00`) : null;
    const to = $('finance-to')?.value ? new Date(`${$('finance-to').value}T23:59:59`) : null;
    const selectedVehicle = $('finance-vehicle')?.value || 'all';
    const rows = confirmedReservationsForAnalysis().filter(r => {
      const d = new Date(r.start_at);
      return (!from || d >= from) && (!to || d <= to) && (selectedVehicle === 'all' || r.vehicle_id === selectedVehicle);
    });
    const total = rows.reduce((a,r) => a + Number(r.total_amount || 0), 0);
    const collected = rows.reduce((a,r) => a + (typeof paidFor === 'function' ? paidFor(r) : Number(r.deposit_amount || 0)), 0);
    const maintenance = (typeof maintenances !== 'undefined' ? maintenances : []).filter(m => {
      const d = new Date(m.maintenance_date || m.start_at);
      return (!from || d >= from) && (!to || d <= to) && (selectedVehicle === 'all' || m.vehicle_id === selectedVehicle);
    }).reduce((a,m) => a + Number(m.amount || 0), 0);
    const historical = (typeof customers !== 'undefined' ? customers : []).reduce((a,c) => a + Number(c.historical_paid_total || 0), 0);
    $('finance-metrics').innerHTML = `<div class="card"><div class="metric-label">Réservations analysées</div><div class="metric">${rows.length}</div></div><div class="card"><div class="metric-label">CA facturé</div><div class="metric gold">${money(total)}</div></div><div class="card"><div class="metric-label">Encaissement actuel</div><div class="metric gold">${money(collected)}</div></div><div class="card"><div class="metric-label">Résultat après maintenance</div><div class="metric">${money(collected - maintenance)}</div></div>`;
    const grouped = {};
    rows.forEach(r => { const name = r.vehicles?.name || allVehicles.find(v => v.id === r.vehicle_id)?.name || 'Voiture inconnue'; const g = grouped[name] ||= {count:0,total:0,paid:0}; g.count++; g.total += Number(r.total_amount||0); g.paid += typeof paidFor === 'function' ? paidFor(r) : Number(r.deposit_amount||0); });
    $('finance-breakdown').innerHTML = `<p class="notice"><strong>CA historique global importé :</strong> ${money(historical)}. Il n’est pas ventilé par date ou voiture dans le fichier source.</p><table class="table"><thead><tr><th>Voiture</th><th>Locations</th><th>CA facturé</th><th>Payé</th><th>Reste</th></tr></thead><tbody>${Object.entries(grouped).sort((a,b)=>b[1].paid-a[1].paid).map(([name,g]) => `<tr><td><strong>${esc(name)}</strong></td><td>${g.count}</td><td>${money(g.total)}</td><td>${money(g.paid)}</td><td>${money(Math.max(0,g.total-g.paid))}</td></tr>`).join('') || '<tr><td colspan="5">Aucune donnée pour ces filtres.</td></tr>'}</tbody></table>`;
  }

  function adDateInputValue(value) { return value ? new Date(value).toISOString().slice(0,16) : ''; }
  function adIsoValue(id) { const value = $(id)?.value; return value ? new Date(value).toISOString() : null; }
  function resetAdForm() { const form=$('ads-form'); if(!form)return; form.reset(); $('ad-id').value=''; $('ad-active').value='true'; $('ad-image-preview').innerHTML=''; form.classList.add('hidden'); }
  function startAdForm() { const form=$('ads-form'); if(!form)return; resetAdForm(); form.classList.remove('hidden'); $('ad-title').focus(); }
  window.resetAdForm = resetAdForm; window.startAdForm = startAdForm;
  window.editSiteAd = function(id) { const ad=(window.siteAds||[]).find(row=>row.id===id); if(!ad)return; $('ad-id').value=ad.id; $('ad-title').value=ad.title||''; $('ad-alt-text').value=ad.alt_text||''; $('ad-description').value=ad.description||''; $('ad-cta-label').value=ad.cta_label||''; $('ad-target-url').value=ad.target_url||''; $('ad-starts-at').value=adDateInputValue(ad.starts_at); $('ad-ends-at').value=adDateInputValue(ad.ends_at); $('ad-placement').value=ad.placement||'home'; $('ad-active').value=String(ad.active !== false); $('ad-image-file').value=''; $('ad-image-preview').innerHTML=ad.image_url?`<img src="${esc(ad.image_url)}" alt="Aperçu publicité">`:''; $('ads-form').classList.remove('hidden'); $('ads-form').scrollIntoView({behavior:'smooth'}); };
  function bindAdImagePreview() {
    const input = $('ad-image-file'), preview = $('ad-image-preview');
    if (!input || !preview || input.dataset.previewBound) return;
    input.dataset.previewBound = '1';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) { input.value = ''; preview.innerHTML = ''; return; }
      const url = URL.createObjectURL(file);
      preview.innerHTML = `<img src="${url}" alt="Aperçu de la nouvelle image publicitaire">`;
      preview.querySelector('img')?.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
    });
  }
  window.deleteSiteAd = async function(id) { if(!confirm('Supprimer cette publicité ?'))return; const result=await window.rentCarSupabase.from('site_ads').delete().eq('id',id); if(result.error)return alert(`Suppression impossible : ${result.error.message}`); await loadAdsAdmin(); };
  window.loadAdsAdmin = async function() {
    const host=$('ads-table'), form=$('ads-form'), db=window.rentCarSupabase; if(!host||!db)return;
    const result=await db.from('site_ads').select('*').order('created_at',{ascending:false});
    if(result.error){host.innerHTML=`<div class="notice">Impossible de charger les publicités : ${esc(result.error.message)}</div>`;return;}
    window.siteAds=result.data||[];
    host.innerHTML=window.siteAds.length?`<table class="table"><thead><tr><th>Annonce</th><th>Période</th><th>État</th><th>Actions</th></tr></thead><tbody>${window.siteAds.map(ad=>`<tr><td><div class="ad-admin-row"><img src="${esc(ad.image_url)}" alt="${esc(ad.alt_text||ad.title)}"><div><strong>${esc(ad.title)}</strong><br><small>${esc(ad.description||'Sans description')}</small><br><small>${esc(ad.target_url||'Sans lien')}</small></div></div></td><td>${ad.starts_at?new Date(ad.starts_at).toLocaleString('fr-FR'):'Dès maintenant'}<br>→ ${ad.ends_at?new Date(ad.ends_at).toLocaleString('fr-FR'):'Sans date de fin'}</td><td><span class="pill ${ad.active?'available':'inactive'}">${ad.active?'Active':'Désactivée'}</span></td><td><div class="actions"><button class="btn outline" onclick="editSiteAd('${ad.id}')">Modifier</button><button class="btn danger" onclick="deleteSiteAd('${ad.id}')">Supprimer</button></div></td></tr>`).join('')}</tbody></table>`:'<div class="empty">Aucune publicité enregistrée.</div>';
    if(!form.dataset.bound){form.dataset.bound='1';bindAdImagePreview();form.addEventListener('submit',async event=>{event.preventDefault();const button=form.querySelector('button[type="submit"]');button.disabled=true;const resultBox=$('ads-result');try{const id=$('ad-id').value;const file=$('ad-image-file').files?.[0];const title=$('ad-title').value.trim();const altText=$('ad-alt-text').value.trim();const description=$('ad-description').value.trim()||null;const ctaLabel=$('ad-cta-label').value.trim()||'Découvrir l’offre';const target=$('ad-target-url').value.trim()||null;const starts=adIsoValue('ad-starts-at');const ends=adIsoValue('ad-ends-at');const placement=['fleet','booking'].includes($('ad-placement').value)?$('ad-placement').value:'fleet';if(ends&&starts&&new Date(ends)<new Date(starts))throw new Error('La date de fin doit être après la date de début.');if(!id&&!file)throw new Error('Ajoutez une image publicitaire.');let payload={title,alt_text:altText,description,cta_label:ctaLabel,target_url:target,placement,starts_at:starts,ends_at:ends,active:$('ad-active').value==='true',updated_at:new Date().toISOString()};let saved=id?await db.from('site_ads').update(payload).eq('id',id).select('id,image_url').single():await db.from('site_ads').insert({...payload,image_url:'pending',active:false}).select('id,image_url').single();if(saved.error)throw new Error(saved.error.message);let imageUrl=saved.data.image_url;if(file){const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'-');const path=`${saved.data.id}/${Date.now()}-${safe}`;const upload=await db.storage.from('site-ads').upload(path,file,{upsert:false,contentType:file.type});if(upload.error)throw new Error(upload.error.message);imageUrl=db.storage.from('site-ads').getPublicUrl(path).data.publicUrl;const imageUpdate=await db.from('site_ads').update({image_url:imageUrl,updated_at:new Date().toISOString()}).eq('id',saved.data.id);if(imageUpdate.error)throw new Error(imageUpdate.error.message);const activation=await db.from('site_ads').update({active:payload.active,updated_at:new Date().toISOString()}).eq('id',saved.data.id);if(activation.error)throw new Error(activation.error.message);}if(!imageUrl||imageUrl==='pending')throw new Error('Une image est nécessaire pour publier la publicité.');resultBox.textContent='Publicité enregistrée.';resetAdForm();await loadAdsAdmin();}catch(error){resultBox.textContent=`Erreur : ${error.message}`;}finally{button.disabled=false;}})}
  };
  function setupReservationDateActions() {
    const table = $('reservations-table');
    if (!table || table.dataset.dateActionsBound) return;
    table.dataset.dateActionsBound = '1';
    const decorate = () => {
      const allReservations = typeof reservations !== 'undefined' ? reservations : [];
      const filter = $('reservation-status-filter')?.value || 'all';
      const visible = allReservations.filter(row => filter === 'all' || row.status === filter);
      const groups = [];
      const seen = new Set();
      visible.forEach(row => {
        const key = window.RentCarBookingPeriods?.groupKey(row) || row.id;
        if (seen.has(key)) return;
        seen.add(key);
        groups.push(window.RentCarBookingPeriods?.groupReservations(row, allReservations) || [row]);
      });
      [...table.querySelectorAll('tbody tr')].forEach((tr, index) => {
        const group = groups[index] || [];
        const periodCells = [...(tr.children[4]?.children || [])];
        group.forEach((row, periodIndex) => {
          if (!['pre_reserved', 'reserved', 'completed'].includes(row.status) || !periodCells[periodIndex] || periodCells[periodIndex].querySelector('[data-edit-reservation-dates]')) return;
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'btn outline';
          button.dataset.editReservationDates = row.id;
          button.textContent = 'Modifier les dates';
          periodCells[periodIndex].appendChild(button);
        });
      });
    };
    const observer = new MutationObserver(decorate);
    observer.observe(table, { childList: true, subtree: true });
    table.addEventListener('click', event => {
      const button = event.target.closest('[data-edit-reservation-dates]');
      if (!button) return;
      const reservation = (typeof reservations !== 'undefined' ? reservations : []).find(row => row.id === button.dataset.editReservationDates);
      if (typeof window.openReservationDateEditor !== 'function') return alert('Le module de modification des dates n’est pas encore chargé. Actualisez la page.');
      window.openReservationDateEditor(reservation, { onSaved: () => window.refreshAll?.() });
    });
    decorate();
  }
  function loadReservationDateEditor() {
    if (window.openReservationDateEditor) return setupReservationDateActions();
    const script = document.createElement('script');
    script.src = 'reservation-date-editor.js?v=20261121-completed-dates';
    script.onload = setupReservationDateActions;
    script.onerror = () => console.error('Unable to load reservation-date-editor.js');
    document.head.appendChild(script);
  }

  window.editReservationDates = function (id) {
    const reservation = (typeof reservations !== 'undefined' ? reservations : []).find(row => row.id === id);
    if (!reservation) return alert('Réservation introuvable. Actualisez le tableau.');
    if (typeof window.openReservationDateEditor !== 'function') return alert('Le module de modification des dates n’est pas encore chargé. Actualisez la page.');
    window.openReservationDateEditor(reservation, { onSaved: () => window.refreshAll?.() });
  };
  window.printReturnForm = openReturnModal;
  window.applyReservationDiscount = function (id) {
    const reservation = (typeof reservations !== 'undefined' ? reservations : []).find(row => row.id === id);
    if (!reservation) return alert('Réservation introuvable. Actualisez le tableau.');
    if (!window.RentCarDiscountDialog) return alert('Le formulaire de remise n’est pas chargé. Actualisez la page.');
    window.RentCarDiscountDialog.open(reservation, () => window.refreshAll?.());
  };
  window.printDocument = printDocumentEnhanced;
  document.addEventListener('DOMContentLoaded', () => { addMaintenanceFields(); addStyles(); setupOfficeBooking(); loadReservationDateEditor(); setTimeout(renderFinanceAnalysis, 1200); setTimeout(() => window.loadAdsAdmin?.(), 800); });
})();
