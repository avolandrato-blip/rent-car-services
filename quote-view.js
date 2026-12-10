(() => {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const money = value => value == null ? 'Sur devis' : `${Math.round(Number(value) || 0).toLocaleString('fr-FR')} Ar`;
  const dateTime = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
  };
  const zoneLabel = zone => zone === 'under_150' ? 'Province jusqu’à 150 km de Tana' : zone === 'over_150' ? 'Province au-delà de 150 km de Tana' : 'Tana et environs';
  let quote = null;

  function quoteItems() {
    if (Array.isArray(quote?.items) && quote.items.length) return quote.items;
    return [{
      vehicle_name: quote?.vehicle?.name || [quote?.vehicle?.make, quote?.vehicle?.model].filter(Boolean).join(' ') || 'Véhicule',
      vehicle_make: quote?.vehicle?.make,
      vehicle_model: quote?.vehicle?.model,
      vehicle_uid: quote?.vehicle?.uid,
      start_at: quote?.start_at,
      end_at: quote?.end_at,
      destination: quote?.destination,
      zone: quote?.zone,
      days: quote?.days,
      daily_rate: quote?.daily_rate,
      total_amount: quote?.total_amount
    }];
  }

  function lineVehicle(line) {
    return line.vehicle_name || [line.vehicle_make, line.vehicle_model].filter(Boolean).join(' ') || 'Véhicule';
  }

  function downloadPdf() {
    if (!quote || !window.jspdf?.jsPDF) {
      $('quote-state').textContent = 'Le générateur PDF est indisponible. Rechargez la page puis réessayez.';
      return;
    }
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    const left = 20;
    let y = 24;
    const add = (text, size = 11, style = 'normal', gap = 7) => {
      pdf.setFont('helvetica', style);
      pdf.setFontSize(size);
      const lines = pdf.splitTextToSize(String(text), 170);
      const height = lines.length * (size * 0.42) + gap;
      if (y + height > 278) {
        pdf.addPage();
        y = 20;
      }
      pdf.text(lines, left, y);
      y += height;
    };
    const items = quoteItems();
    const totalDays = Number(quote.days) || items.reduce((sum, item) => sum + Number(item.days || 0), 0);

    pdf.setTextColor(18, 61, 92);
    add('RENT CAR SERVICE', 19, 'bold', 4);
    pdf.setDrawColor(217, 164, 65);
    pdf.setLineWidth(1.2);
    pdf.line(left, y, 190, y);
    y += 10;
    pdf.setTextColor(25, 43, 59);
    add('DEMANDE DE DEVIS / PROFORMA', 15, 'bold', 4);
    add(`Référence : ${quote.reference}`, 11, 'bold');
    add(`Client : ${quote.customer_name || '—'}`);
    add(`Destination : ${quote.destination || '—'}`);
    add(`Zone : ${zoneLabel(quote.zone)}`);
    add('VOITURES ET PÉRIODES', 12, 'bold', 4);
    items.forEach((item, index) => {
      const uid = item.vehicle_uid == null ? '' : ` · UID-${String(item.vehicle_uid).padStart(6, '0')}`;
      add(`${index + 1}. ${lineVehicle(item)}${uid}`, 11, 'bold', 3);
      add(`Période : ${dateTime(item.start_at)} → ${dateTime(item.end_at)}`, 10, 'normal', 3);
      add(`Durée : ${Number(item.days || 0)} jour(s) · Tarif / jour : ${money(item.daily_rate)} · Total ligne : ${money(item.total_amount)}`, 10, 'normal', 5);
    });
    add(`TOTAL : ${totalDays} jour(s)-véhicule`, 12, 'bold', 3);
    add(`Total estimatif : ${money(quote.total_amount)}`, 14, 'bold', 10);
    add('Document indicatif, sous réserve de confirmation de disponibilité et de validation des conditions par Rent Car Service.', 10, 'normal', 4);
    add('67 Ha Nord Ouest, Parking FJKM SALEMA · 034 91 207 26', 9);
    const file = `devis-${String(quote.reference || 'rent-car-service').replace(/[^a-z0-9-]/gi, '-')}.pdf`;
    pdf.save(file);
  }

  async function init() {
    const token = new URLSearchParams(location.search).get('token') || '';
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      $('quote-state').textContent = 'Ce lien est incomplet ou invalide. Contactez Rent Car Service pour en obtenir un nouveau.';
      return;
    }
    if (!window.rentCarSupabase) {
      $('quote-state').textContent = 'Le service est momentanément indisponible. Rechargez la page puis réessayez.';
      return;
    }
    try {
      const response = await window.rentCarSupabase.rpc('get_public_quote_by_token', { p_token: token });
      if (response.error || !response.data) throw new Error(response.error?.message || 'Lien introuvable.');
      quote = response.data;
      const items = quoteItems();
      const totalDays = Number(quote.days) || items.reduce((sum, item) => sum + Number(item.days || 0), 0);
      const itemHtml = items.map((item, index) => {
        const vehicle = lineVehicle(item);
        const uid = item.vehicle_uid == null ? '' : ` · UID-${String(item.vehicle_uid).padStart(6, '0')}`;
        return `<article class="booking-summary"><p><strong>${index + 1}. Véhicule :</strong> ${esc(vehicle + uid)}</p><p><strong>Période :</strong> ${esc(dateTime(item.start_at))} → ${esc(dateTime(item.end_at))}</p><p><strong>Destination :</strong> ${esc(item.destination || quote.destination || '—')}</p><p><strong>Zone :</strong> ${esc(zoneLabel(item.zone || quote.zone))}</p><p><strong>Durée :</strong> ${esc(Number(item.days || 0))} jour(s)</p><p><strong>Tarif / jour :</strong> ${esc(money(item.daily_rate))}</p><p><strong>Total ligne :</strong> ${esc(money(item.total_amount))}</p></article>`;
      }).join('');
      $('quote-content').innerHTML = `<div class="booking-summary"><p><strong>Référence :</strong> ${esc(quote.reference)}</p><p><strong>Client :</strong> ${esc(quote.customer_name || '—')}</p></div><h2>Voitures et périodes</h2>${itemHtml}<div class="booking-summary"><p><strong>Total jours-véhicules :</strong> ${esc(totalDays)} jour(s)</p><p><strong>Total estimatif :</strong> ${esc(money(quote.total_amount))}</p></div><p class="muted">Cette estimation doit être confirmée par Rent Car Service. Elle ne confirme pas encore la réservation.</p>`;
      $('quote-content').hidden = false;
      $('quote-state').textContent = `Demande ${quote.reference} — lien valide.`;
      $('quote-download').hidden = false;
      $('quote-download').addEventListener('click', downloadPdf);
    } catch (error) {
      $('quote-state').textContent = 'Ce lien a expiré ou ne correspond à aucune demande. Contactez Rent Car Service pour un nouveau lien.';
      console.warn('Secure quote lookup failed:', error?.message || error);
    }
  }

  const pdf = document.createElement('script');
  pdf.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  pdf.async = true;
  pdf.onload = init;
  pdf.onerror = init;
  document.head.appendChild(pdf);
})();
