(() => {
  const db = window.rentCarSupabase;
  const money = value => `${Math.round(Number(value || 0)).toLocaleString('fr-FR')} Ar`;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function styles() {
    if (document.getElementById('reservation-mode-editor-styles')) return;
    const style = document.createElement('style');
    style.id = 'reservation-mode-editor-styles';
    style.textContent = '#reservation-mode-editor-backdrop .admin-modal{width:min(560px,100%)}#reservation-mode-editor-backdrop .mode-summary{padding:12px;border-radius:10px;background:#f4f8fb;margin:12px 0;color:#345}#reservation-mode-editor-backdrop .mode-help{font-size:12px;color:#66788a;margin-top:5px}';
    document.head.appendChild(style);
  }

  window.openReservationModeEditor = function (id) {
    const reservation = (typeof reservations !== 'undefined' ? reservations : []).find(row => row.id === id);
    if (!reservation) return alert('Réservation introuvable. Actualisez le tableau.');
    styles();
    document.getElementById('reservation-mode-editor-backdrop')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<div id="reservation-mode-editor-backdrop" class="admin-modal-backdrop"><div class="admin-modal" role="dialog" aria-modal="true" aria-labelledby="reservation-mode-editor-title"><h2 id="reservation-mode-editor-title">Modifier la formule de réservation</h2><p class="muted"><strong>${esc(reservation.reference || 'Réservation')}</strong> — ${esc(reservation.customer_name || 'Client')}</p><div class="mode-summary">Cette modification est réservée à l’administration. L’interface client et les tarifs publics ne seront pas modifiés.</div><form id="reservation-mode-editor-form"><div class="field"><label for="reservation-mode-select">Formule</label><select id="reservation-mode-select"><option value="false" ${reservation.with_driver ? '' : 'selected'}>Sans chauffeur</option><option value="true" ${reservation.with_driver ? 'selected' : ''}>Avec chauffeur</option></select></div><div class="field"><label for="reservation-mode-total">Tarif total personnalisé (Ar)</label><input id="reservation-mode-total" type="number" min="0" step="1000" value="${esc(reservation.total_amount ?? 0)}" required><div class="mode-help">Laissez le montant actuel si vous ne souhaitez pas le modifier. Le montant doit rester supérieur ou égal aux paiements déjà enregistrés : ${money(reservation.deposit_amount)}.</div></div><p id="reservation-mode-editor-status" class="notice" hidden role="status"></p><div class="modal-actions"><button type="button" class="btn outline" id="reservation-mode-editor-cancel">Annuler</button><button type="submit" class="btn primary" id="reservation-mode-editor-save">Enregistrer</button></div></form></div></div>`);
    const modal = document.getElementById('reservation-mode-editor-backdrop');
    const form = document.getElementById('reservation-mode-editor-form');
    const status = document.getElementById('reservation-mode-editor-status');
    document.getElementById('reservation-mode-editor-cancel').onclick = () => modal.remove();
    form.onsubmit = async event => {
      event.preventDefault();
      const total = Number(document.getElementById('reservation-mode-total').value);
      const withDriver = document.getElementById('reservation-mode-select').value === 'true';
      const paid = Math.max(Number(reservation.deposit_amount || 0), (typeof paidFor === 'function' ? paidFor(reservation) : 0));
      if (!Number.isFinite(total) || total < 0) { status.hidden = false; status.textContent = 'Saisissez un tarif total valide.'; return; }
      if (total < paid) { status.hidden = false; status.textContent = `Le tarif ne peut pas être inférieur aux paiements déjà enregistrés (${money(paid)}).`; return; }
      const button = document.getElementById('reservation-mode-editor-save');
      button.disabled = true; status.hidden = false; status.textContent = 'Enregistrement…';
      const paymentStatus = paid <= 0 ? 'pending' : (paid >= total && total > 0 ? 'paid' : 'partial');
      const payload = { with_driver: withDriver, total_amount: total, deposit_amount: paid, payment_status: paymentStatus, manual_discount_type: 'amount', manual_discount_value: 0, manual_discount_amount: 0, updated_at: new Date().toISOString() };
      const result = await db.from('reservations').update(payload).eq('id', id).select('id').maybeSingle();
      if (result.error || !result.data) { status.textContent = `Enregistrement impossible : ${result.error?.message || 'aucune réservation mise à jour'}`; button.disabled = false; return; }
      modal.remove();
      await window.refreshAll?.();
    };
  };
})();
