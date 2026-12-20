(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = v => `${Number(v || 0).toLocaleString('fr-FR')} Ariary`;
  const day = () => new Date().toLocaleDateString('fr-FR');
  const at = () => `Fait à Antananarivo, le ${day()}`;
  const dateTime = v => v ? new Date(v).toLocaleString('fr-FR') : '________________';
  const exportFilename = (type, reference, dateValue = new Date()) => {
    const date = new Date(dateValue);
    const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
    const ref = String(reference || 'SANS-REF').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase() || 'SANS-REF';
    const day = `${validDate.getFullYear()}${String(validDate.getMonth()+1).padStart(2,'0')}${String(validDate.getDate()).padStart(2,'0')}`;
    return `${String(type).replace(/[^A-Za-z0-9_-]/g, '').toUpperCase()}_${ref}_${day}`;
  };
  window.RentCarExportFilename = exportFilename;
  const reservation = id => (typeof reservations !== 'undefined' ? reservations.find(r => r.id === id) : null);
  const vehicle = r => (r && typeof vehicles !== 'undefined' ? vehicles.find(v => v.id === r.vehicle_id) || {} : {});
  const paid = r => typeof paidFor === 'function' ? paidFor(r) : Number(r?.deposit_amount || 0);
  const printWindow = (html, existing) => { const w = existing || window.open('', '_blank'); if (!w) return alert('Autorisez les fenêtres pop-up pour générer le document.'); w.document.open(); w.document.write(html); w.document.close(); };
  async function downloadHtmlAsPdf(html, filename) {
    if (!window.html2pdf) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.3/html2pdf.bundle.min.js';
        script.onload = resolve;
        script.onerror = () => reject(new Error('La bibliothèque PDF n’a pas pu être chargée. Vérifiez la connexion Internet puis réessayez.'));
        document.head.appendChild(script);
      });
    }
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    parsed.querySelectorAll('script').forEach(script => script.remove());
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;left:-12000px;top:0;width:820px;height:1200px;border:0;';
    document.body.appendChild(iframe);
    try {
      const doc = iframe.contentDocument;
      doc.open(); doc.write('<!doctype html>' + parsed.documentElement.outerHTML); doc.close();
      await new Promise(resolve => { if (doc.readyState === 'complete') resolve(); else iframe.onload = resolve; });
      await Promise.all([...doc.images].map(image => image.decode?.().catch(() => undefined) || Promise.resolve()));
      if (doc.fonts?.ready) await doc.fonts.ready;
      const safeName = String(filename || 'DOCUMENT').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'DOCUMENT';
      const pdfBlob = await window.html2pdf().set({
        margin: [8, 8, 8, 8],
        image: { type: 'jpeg', quality: 0.96 },
        html2canvas: { scale: 1.35, useCORS: true, allowTaint: false, logging: false, windowWidth: 820 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['.document-signatures', '.sign', '.rf-signatures', 'tr'] }
      }).from(doc.body).outputPdf('blob');
      if (!(pdfBlob instanceof Blob) || pdfBlob.type !== 'application/pdf') throw new Error('Le fichier PDF n’a pas pu être créé.');
      if (window.AndroidPdfBridge && typeof window.AndroidPdfBridge.savePdf === 'function') {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.onerror = () => reject(new Error('Lecture du PDF impossible.'));
          reader.readAsDataURL(pdfBlob);
        });
        window.AndroidPdfBridge.savePdf(`${safeName}.pdf`, base64);
      } else {
        const url = URL.createObjectURL(pdfBlob);
        const link = document.createElement('a');
        link.href = url; link.download = `${safeName}.pdf`; link.style.display = 'none';
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 120000);
      }
    } finally {
      iframe.remove();
    }
  }
  window.downloadHtmlAsPdf = downloadHtmlAsPdf;
  const theme = window.RentCarDocumentTheme || {};
  const styles = theme.styles || `body{font:12px Arial;line-height:1.35;padding:28px;color:#111;max-width:850px;margin:auto}h1{text-align:center;font-size:19px;margin:0 0 14px}h2{font-size:14px;margin:14px 0 5px}.intro{text-align:justify}.grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 18px}.box{border:1px solid #777;padding:8px;margin:6px 0}.line{border-bottom:1px solid #555;display:inline-block;min-width:190px}.sign{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:45px;min-height:105px}.small{font-size:11px}.total{font-weight:bold;font-size:15px}.page-break{page-break-before:always}.document-brand{display:flex;align-items:center;gap:12px;margin:0 0 12px}.document-brand img{display:block;width:64px;height:64px;object-fit:contain}.document-brand h1{text-align:left;margin:0}@media print{.document-brand{margin-bottom:3mm}.document-brand img{width:15mm;height:15mm}}@media print{body{padding:18px}}@page{size:A4;margin:8mm}@media print{body{padding:0;max-width:none;margin:0}.contract-document.without-driver{font:10pt/1.14 Arial;color:#111}.contract-document.without-driver .contract-header{margin-bottom:3mm}.contract-document.without-driver h1{font-size:12pt;margin:0 0 2mm}.contract-document.without-driver h2{font-size:10pt;margin:3mm 0 1mm;padding-bottom:1mm;break-after:avoid;page-break-after:avoid}.contract-document.without-driver p{margin:0 0 2mm}.contract-document.without-driver .contract-content{column-count:2;column-gap:7mm;column-fill:balance}.contract-document.without-driver .subarticle{break-inside:avoid;page-break-inside:avoid}.contract-document.without-driver .grid{display:block;margin:1mm 0}.contract-document.without-driver .grid>div{margin:0 0 1mm}.contract-document.without-driver .sign{margin-top:4mm;min-height:17mm;gap:8mm;break-inside:avoid;page-break-inside:avoid}}`;

  async function printContractOrInvoice(id, kind, ownerSignatureDataUrl = '', clientSignatureDataUrl = '', existingPrintTab = null, download = false) {
    const r = reservation(id); if (!r) return; const v = vehicle(r); const isInvoice = kind === 'invoice';
    const allReservations = typeof reservations !== 'undefined' ? reservations : [r];
    const groupedRows = window.RentCarBookingPeriods?.groupReservations(r, allReservations) || [r];
    const bookingRows = groupedRows.length ? groupedRows : [r];
    const sumField = field => bookingRows.reduce((sum, row) => sum + Number(row?.[field] || 0), 0);
    const totalAmount = sumField('total_amount');
    const durationDiscount = row => {
      const hours = (Date.parse(row?.end_at || '') - Date.parse(row?.start_at || '')) / 3600000;
      const days = Number(row?.days || 0) || Math.max(1, Math.ceil(hours / 24));
      if (row?.distance_band !== '0_30' || !(hours > 48)) return 0;
      const rate = days >= 10 ? 0.10 : days >= 5 ? 0.03 : 0;
      const dailyRate = Number(row?.rate_12h || row?.daily_rate || 0);
      return Math.round(dailyRate * days * rate);
    };
    const rowDiscount = row => Number(row?.promo_discount || 0) + durationDiscount(row);
    const totalDiscount = bookingRows.reduce((sum, row) => sum + rowDiscount(row), 0);
    const grossTotal = totalAmount + totalDiscount;
    const amountInWords = value => theme.amountInWords ? theme.amountInWords(value) : `${Math.round(Number(value || 0)).toLocaleString('fr-FR')} Ariary`;
    const periodAmountsMarkup = bookingRows.map((row, index) => {
      const periodAmount = Number(row.total_amount || 0) + rowDiscount(row);
      const trip = `${row.trip_from || r.trip_from || 'Selon destination convenue'} → ${row.trip_to || r.trip_to || '—'}`;
      const rowWithDriver = row.with_driver == null ? (v.driver_mode === 'with_driver' || Boolean(r.with_driver)) : Boolean(row.with_driver);
      const formula = rowWithDriver ? 'Avec chauffeur' : 'Sans chauffeur';
      return `<tr><td><b>Période ${index + 1}</b><br>du ${esc(dateTime(row.start_at))} au ${esc(dateTime(row.end_at))}</td><td>${money(periodAmount)}</td><td>${esc(trip)}</td><td>${formula}</td><td>${esc(amountInWords(periodAmount))}</td></tr>`;
    }).join('');
    const financialSummaryMarkup = `<tr class="document-period-total"><td><b>Total avant remise</b></td><td>${money(grossTotal)}</td><td></td><td></td><td>${esc(amountInWords(grossTotal))}</td></tr><tr class="document-period-total"><td><b>Remise</b></td><td>− ${money(totalDiscount)}</td><td></td><td></td><td>${esc(amountInWords(totalDiscount))}</td></tr><tr class="document-period-total document-period-grand-total"><td><b>Total après remise</b></td><td><b>${money(totalAmount)}</b></td><td></td><td></td><td><b>${esc(amountInWords(totalAmount))}</b></td></tr>`;
    const periodTableHeader = '<thead><tr><th>Information</th><th>Montant (Ar)</th><th>Trajet</th><th>Formule</th><th>Montant en lettres</th></tr></thead>';
    const periodTable = `<table class="document-table document-period-table">${periodTableHeader}<tbody>${periodAmountsMarkup}${financialSummaryMarkup}</tbody></table>`;
    const amountPaid = bookingRows.reduce((sum, row) => sum + Number(paid(row) || 0), 0);
    const totalDays = bookingRows.reduce((sum, row) => sum + Number(row?.days || 0), 0) || bookingRows.length || 1;
    const deliveryFee = sumField('delivery_fee'), recoveryFee = sumField('recovery_fee'), chauffeurFee = sumField('chauffeur_fee');
    const rentalPeriods = bookingRows.map((row, index) => `Période ${index + 1} : ${dateTime(row.start_at)} → ${dateTime(row.end_at)}`).join(' · ');
    const printTab = download ? null : (existingPrintTab || window.open('', '_blank'));
    if (!download && !printTab) return alert('Autorisez les fenêtres pop-up pour générer le document.');
    if (printTab) printTab.document.write('');
    const withDriver = v.driver_mode === 'with_driver' || Boolean(r.with_driver);
    const requiredIdentityKinds = ['cin_recto','cin_verso'];
    const availableIdentityKinds = withDriver ? requiredIdentityKinds : [...requiredIdentityKinds, 'permis_recto'];
    let documentImages = [];
    if (!isInvoice && window.rentCarSupabase) {
      const found = await window.rentCarSupabase.from('contract_documents').select('document_kind,storage_bucket,storage_path,mime_type').eq('reservation_id', id).eq('storage_bucket', 'contract-documents');
      if (found.error) { printTab?.close(); alert('Impossible de lire les pièces jointes. Le contrat n’a pas été généré afin d’éviter une annexe incomplète.'); return; }
      for (const doc of (found.data || [])) {
        if (!availableIdentityKinds.includes(doc.document_kind) || !['image/jpeg','image/png','image/webp'].includes(doc.mime_type) || !String(doc.storage_path || '').startsWith(`${id}/`)) continue;
        const signed = await window.rentCarSupabase.storage.from('contract-documents').createSignedUrl(doc.storage_path, 900);
        if (signed.error || !signed.data?.signedUrl) { printTab?.close(); alert('Impossible de charger une pièce d’identité. Le contrat n’a pas été généré. Vérifiez votre connexion et réessayez.'); return; }
        documentImages.push({kind: doc.document_kind, url: signed.data.signedUrl});
      }
    }
    const documentByKind = kind => documentImages.find(item => item.kind === kind)?.url;
    const documentBox = (label, kind) => `<div><img src="${esc(documentByKind(kind))}" alt="${label}"><small>${label}</small></div>`;
    const documentTiles = (withDriver ? [['CIN — Recto','cin_recto'],['CIN — Verso','cin_verso']] : [['CIN — Recto','cin_recto'],['CIN — Verso','cin_verso'],['Permis — Recto','permis_recto']]).filter(([, kind]) => documentByKind(kind)).map(([label, kind]) => documentBox(label, kind)).join('');
    const documentAppendix = !isInvoice && documentTiles ? `<div class="page-break"><h2>Annexe — Pièces d’identité disponibles</h2><div class="document-grid">${documentTiles}</div></div>` : '';
    const hasLicenseDetails = Boolean(r.customer_license || r.license_acquired_place || r.license_acquired_at);
    const licenseDetails = withDriver || !hasLicenseDetails ? '' : `<br>Numéro de permis : ${esc(r.customer_license || '________________________')}<br>Permis délivré à : ${esc(r.license_acquired_place || '________________________')} — le : ${esc(r.license_acquired_at || '________________')}`;
    const hasCustomOwner = [v.owner_name, v.owner_first_name, v.owner_phone, v.owner_address, v.owner_nif, v.owner_stat].some(Boolean);
    const owner = {name: v.owner_name || 'ANDRIANASOLO', firstName: v.owner_first_name || (hasCustomOwner ? '' : 'Volandrato'), phone: v.owner_phone || '034 91 207 26', address: v.owner_address || '67 HA Nord-Ouest, Antananarivo, 101', nif: v.owner_nif || '', stat: v.owner_stat || ''};
    const ownerFullName = `${owner.name}${owner.firstName ? ` ${owner.firstName}` : ''}`;
    const ownerExtra = `${owner.nif ? `<br>NIF : ${esc(owner.nif)}` : ''}${owner.stat ? `<br>STAT : ${esc(owner.stat)}` : ''}`;
    const title = isInvoice ? 'FACTURE' : `CONTRAT DE LOCATION`;
    const subtitle = isInvoice ? 'Un récapitulatif simple et transparent de votre location.' : `DE VÉHICULE · ${withDriver ? 'AVEC CHAUFFEUR' : 'SANS CHAUFFEUR'}`;
    const ownerHtml = `<strong>${esc(ownerFullName)}</strong>`;
    const tenantHtml = `<strong>${esc(r.customer_name)}</strong><div class="document-tenant-grid"><div><b>Adresse</b><span>${esc(r.customer_address || '________________________')}</span></div><div><b>Téléphone</b><span>${esc(r.customer_phone || '________________________')}</span></div><div><b>Permis</b><span>${esc(r.customer_license || '________________________')}</span></div><div><b>CIN</b><span>${esc(r.customer_cin || '________________________')} — ${r.cin_is_duplicate ? 'DUPLICATA' : 'ORIGINAL'}</span></div><div><b>CIN délivrée à</b><span>${esc(r.cin_acquired_place || '________________________')}</span></div><div><b>Date de délivrance</b><span>${esc(r.cin_acquired_at || '________________')}</span></div></div>`;
    const vehicleName = `${v.make || ''} ${v.model || v.name || ''}`.trim() || 'Véhicule réservé';
    const vehicleDescription = `${v.transmission || '—'} · ${v.fuel || '—'} · ${v.seats || '—'} places · Location ${withDriver ? 'avec chauffeur' : 'sans chauffeur'}`;
    const brandHtml = theme.brand ? theme.brand(title, subtitle, {name: ownerFullName, address: owner.address, phone: owner.phone}) : '<div class="document-brand"><img src="https://avolandrato-blip.github.io/rent-car-services/images/logo.png" alt="Rent Car Services"><h1>' + title + '</h1></div>';
    const vehicleHtml = theme.vehicle ? theme.vehicle(esc(vehicleName), esc(vehicleDescription), money(totalAmount)) : '';
    const infoHtml = theme.infoGrid ? theme.infoGrid([['Périodes', rentalPeriods], ['Trajet', esc(r.trip_from || 'Selon destination convenue') + ' → ' + esc(r.trip_to || '—')], ['Formule', esc(withDriver ? 'Avec chauffeur' : 'Sans chauffeur')]]) : '';
    const bookingSummary = theme.bookingSummary ? theme.bookingSummary(vehicleHtml, infoHtml) : vehicleHtml + infoHtml;
    const header = brandHtml + (theme.meta ? theme.meta([['Référence', r.reference || '—'], ['Émise le', day()], ['Statut', 'Document validé']]) : '') + (theme.parties ? theme.parties(ownerHtml, tenantHtml) : '<div>' + ownerHtml + tenantHtml + '</div>') + bookingSummary;

    const distanceTerms = window.RentCarContractTerms.getDistanceTerms(r.distance_band);
    const details = `<h2>Article 1 : Objet et conditions financières</h2><p class="subarticle"><b>1.1 Objet —</b> La location concerne le véhicule, les dates, le lieu de départ et la destination indiqués dans le récapitulatif ci-dessus.</p><p class="subarticle"><b>1.2 Véhicule, trajet et durée —</b> Les éléments particuliers du véhicule, de la période, du trajet et de la formule sont ceux indiqués dans le tableau récapitulatif ci-dessous.</p>${periodTable}<div class="grid"><div>Palier retenu : ${esc(distanceTerms.label)} — ${esc(distanceTerms.limit)}</div><div>Durée/formule du palier : ${esc(distanceTerms.minimumLabel)}</div><div>Acompte : ${money(amountPaid)}</div><div>Reste à payer : ${money(Math.max(0, totalAmount - amountPaid))}</div><div>Livraison : ${money(deliveryFee)}</div><div>Récupération : ${money(recoveryFee)}</div></div><p><b>Total après remise en toutes lettres :</b> ${esc(amountInWords(totalAmount))}.</p><p class="subarticle"><b>1.3 Modalités financières —</b> Le solde doit être payé avant la remise du véhicule. L’acompte convenu doit être versé dans les 24 heures suivant la demande; sauf accord écrit contraire, il correspond à 50 % du montant total ou à au moins 30 000 Ariary. En cas d’annulation volontaire après confirmation, l’acompte reste acquis au loueur. Pour une location de plus d’une semaine, le paiement s’effectue chaque lundi.</p>`;
    const articles = isInvoice ? '<p>Cette facture reprend les montants enregistrés pour l’ensemble des périodes liées.</p>' : window.RentCarContractTerms.buildContractTerms(withDriver, r.distance_band);
    const safeOwnerSignature = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(ownerSignatureDataUrl) ? ownerSignatureDataUrl : '';
    const safeClientSignature = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(clientSignatureDataUrl) ? clientSignatureDataUrl : '';
    const ownerStampMark = '<img class="document-owner-stamp-image" src="https://avolandrato-blip.github.io/rent-car-services/images/owner-stamp.png" alt="Tampon Rent Car Services">';
    const ownerSignatureMark = `<div class="document-owner-signature-slot">${ownerStampMark}${safeOwnerSignature ? `<img class="document-owner-signature-image" src="${esc(safeOwnerSignature)}" alt="Signature permanente du loueur">` : '<div class="document-signature-line"></div>Signature'}</div>`;
    const clientSignatureMark = `<div class="client-document-signature-slot">${safeClientSignature ? `<img class="document-client-signature-image" src="${esc(safeClientSignature)}" alt="Signature temporaire du client">` : ''}<div class="document-signature-line"></div>Signature du client</div>`;
    const tenantSignatureCard = theme.card ? theme.card('Le locataire', `Bon pour acceptation — Lu et approuvé<div class="client-document-signature-slot">${clientSignatureMark}</div>`) : `<section>LOCATAIRE<br>${clientSignatureMark}</section>`;
    const ownerSignatureCard = theme.card ? theme.card('Le loueur', `Lu et approuvé${ownerSignatureMark}`) : `<section>LOUEUR<br>Lu et approuvé${ownerSignatureMark}</section>`;
    const signatureCards = tenantSignatureCard + ownerSignatureCard;
    const documentBody = isInvoice
      ? '<section class="document-section"><h2>Détail de la facture</h2>' + periodTable + '<div class="document-finance"><div class="document-note"><b>Merci pour votre confiance.</b><br>Le solde est à régler avant la remise du véhicule, conformément aux conditions de location.<br>Pour toute question, contactez notre équipe.</div><div class="document-total"><div><span>Total avant remise</span><b>' + money(grossTotal) + '</b></div><div><span>Remise</span><b>− ' + money(totalDiscount) + '</b></div><div><span>Total après remise</span><b>' + money(totalAmount) + '</b></div><div><span>Total en lettres</span><b>' + esc(amountInWords(totalAmount)) + '</b></div><div><span>Acompte</span><b>' + money(amountPaid) + '</b></div><div><span>Reste à payer</span><b>' + money(Math.max(0, totalAmount - amountPaid)) + '</b></div></div></div>' + articles + '</section><div class="document-signatures owner-invoice-signature">' + tenantSignatureCard + ownerSignatureCard + '</div>'
      : '<section class="document-section contract-article-one"><h2>CONTRAT DE LOCATION DE VÉHICULE ' + (withDriver ? 'AVEC' : 'SANS') + ' CHAUFFEUR</h2><p>Le présent contrat est conclu entre le loueur et le locataire identifiés ci-dessus. Il comprend les clauses ci-après, ainsi que les éléments particuliers de véhicule, de trajet, de durée et de prix inscrits à l’article 1.</p>' + details + '</section><section class="document-section contract-articles">' + articles + '</section><div class="document-signatures">' + signatureCards + '</div>';
    const html = `<html><head><meta charset="utf-8"><title>${exportFilename(isInvoice ? 'FACT' : 'CONT', r.reference)}</title><style>${styles}.document-period-table{table-layout:fixed;font-size:9px}.document-period-table th,.document-period-table td{vertical-align:top;overflow-wrap:anywhere;word-break:normal}.document-period-table th:nth-child(1){width:24%}.document-period-table th:nth-child(2){width:13%}.document-period-table th:nth-child(3){width:19%}.document-period-table th:nth-child(4){width:13%}.document-period-table th:nth-child(5){width:31%}.document-period-total td{background:#f3f7fa}.document-period-grand-total td{font-weight:700;color:#08243a}.document-period-table td:last-child,.document-period-table th:last-child{text-align:left}.document-owner-signature{display:block;width:150px;max-width:100%;height:58px;object-fit:contain;object-position:left center;margin-top:5px}.document-client-signature-image{display:block;max-width:220px;max-height:70px;object-fit:contain;object-position:left center;margin:4px 0}.owner-invoice-signature{grid-template-columns:1fr 1fr}</style></head><body><main class="document-page ${isInvoice ? 'document-invoice' : 'document-contract'}">${header}<div class="document-callout">${isInvoice ? 'Un cadre clair pour une location en toute confiance.' : 'Le présent contrat encadre la mise à disposition du véhicule et les conditions de location convenues.'}</div>${documentBody}${documentAppendix}${theme.footer ? theme.footer() : ''}</main><script>window.addEventListener('load',async()=>{await Promise.all([...document.images].map(image=>image.decode?.().catch(()=>{})||Promise.resolve()));window.print()});<\/script></body></html>`;
    if (download) await downloadHtmlAsPdf(html, exportFilename(isInvoice ? 'FACT' : 'CONT', r.reference));
    else printWindow(html, printTab);
  }

  let returnSignatureHasInk=false,returnSignatureDrawing=false;
  const fuelOptions=()=>'<option value="">Choisir</option><option value="0">0</option><option value="1/4">¼</option><option value="1/3">⅓</option><option value="1/2">½</option><option value="3/4">¾</option><option value="1/1">¹/¹</option>';
  function setupReturnSignature(){
    const canvas=document.getElementById('rf-signature-canvas');if(!canvas)return;
    const rect=canvas.getBoundingClientRect();if(!rect.width)return;
    const ratio=Math.max(window.devicePixelRatio||1,1);canvas.width=Math.round(rect.width*ratio);canvas.height=Math.round(150*ratio);
    const ctx=canvas.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);ctx.lineWidth=2.2;ctx.lineCap='round';ctx.strokeStyle='#102d46';returnSignatureHasInk=false;
    const point=e=>{const r=canvas.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top];};
    canvas.onpointerdown=e=>{e.preventDefault();returnSignatureDrawing=true;returnSignatureHasInk=true;canvas.setPointerCapture(e.pointerId);const[x,y]=point(e);ctx.beginPath();ctx.moveTo(x,y);};
    canvas.onpointermove=e=>{if(!returnSignatureDrawing)return;e.preventDefault();const[x,y]=point(e);ctx.lineTo(x,y);ctx.stroke();};
    canvas.onpointerup=()=>{returnSignatureDrawing=false;};canvas.onpointercancel=()=>{returnSignatureDrawing=false;};
  }
  function clearReturnSignature(){const canvas=document.getElementById('rf-signature-canvas');if(!canvas)return;canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);returnSignatureHasInk=false;const status=document.getElementById('rf-signature-status');if(status)status.textContent='Signature effacée. Le client peut signer à nouveau.';}
  function closeReturnModal(){document.getElementById('reference-model-modal')?.remove();returnSignatureHasInk=false;returnSignatureDrawing=false;}
  function modal(id, kind){
    const r=reservation(id);if(!r)return alert('Réservation introuvable.');const v=vehicle(r),rest=kind==='restitution';closeReturnModal();
    document.body.insertAdjacentHTML('beforeend',`<div id="reference-model-modal" class="admin-modal-backdrop"><div class="admin-modal" role="dialog" aria-modal="true" aria-labelledby="rf-title"><h2 id="rf-title">${rest?'RESTITUTION DU VÉHICULE':'RECONNAISSANCE DE DÉGRADATIONS ET SOMMES DUES'}</h2><p class="notice">Le présent formulaire complète le contrat de location signé entre les parties.<br><b>Locataire :</b> ${esc(r.customer_name)}<br><b>Véhicule :</b> ${esc(v.make||'')} ${esc(v.model||v.name||'')} — ${esc(v.registration_number||'')}<br><b>Date et heure :</b> ${dateTime(new Date().toISOString())}</p><form id="reference-model-form"><div class="form-grid"><div class="field"><label for="rf-phone">Téléphone du locataire</label><input id="rf-phone" value="${esc(r.customer_phone)}"></div><div class="field"><label for="rf-place">Lieu du constat / restitution</label><input id="rf-place" value="Antananarivo"></div><div class="field"><label for="rf-km-start">Kilométrage au départ</label><input id="rf-km-start" type="number" min="0" value="${esc(r.start_km||'')}"></div><div class="field"><label for="rf-km-end">Kilométrage à la restitution</label><input id="rf-km-end" type="number" min="0" required></div><div class="field"><label for="rf-fuel-start">Carburant au départ</label><select id="rf-fuel-start">${fuelOptions()}</select></div><div class="field"><label for="rf-fuel-end">Carburant à la restitution</label><select id="rf-fuel-end" required>${fuelOptions()}</select></div>${rest?'<div class="field"><label for="rf-fuel-status">État du carburant</label><select id="rf-fuel-status" required><option value="">Choisir</option><option value="ok">OK</option><option value="nok">NOK</option></select></div>':''}<div class="field"><label for="rf-keys-given">Nombre de clés remises</label><input id="rf-keys-given" type="number" min="0"></div><div class="field"><label for="rf-keys-returned">Nombre de clés restituées</label><input id="rf-keys-returned" type="number" min="0" required></div><div class="field full"><label for="rf-details">${rest?'État du véhicule et observations':'Description détaillée des dégradations, pertes, frais ou manquements'}</label><textarea id="rf-details" rows="4" required></textarea></div>${rest?'<div class="field"><label for="rf-delay">Retard constaté</label><input id="rf-delay"></div><div class="field"><label for="rf-delay-cost">Frais de retard (Ar)</label><input id="rf-delay-cost" type="number" min="0" value="0"></div><div class="field"><label for="rf-fuel-missing">Carburant manquant</label><input id="rf-fuel-missing"></div><div class="field"><label for="rf-fuel-cost">Frais de carburant (Ar)</label><input id="rf-fuel-cost" type="number" min="0" value="0"></div><div class="field"><label for="rf-other-cost">Autres frais (Ar)</label><input id="rf-other-cost" type="number" min="0" value="0"></div>':'<div class="field"><label for="rf-repair">Total des éléments de casse sélectionnés (Ar)</label><input id="rf-repair" type="number" min="0" value="0" readonly></div><div class="field"><label for="rf-other-repair">Autres réparations / pièces hors liste (Ar)</label><input id="rf-other-repair" type="number" min="0" value="0"></div><div class="field"><label for="rf-labor">Main-d’œuvre (Ar)</label><input id="rf-labor" type="number" min="0" value="0"></div><div class="field"><label for="rf-tow">Remorquage / déplacement / récupération (Ar)</label><input id="rf-tow" type="number" min="0" value="0"></div><div class="field"><label for="rf-cleaning">Nettoyage / carburant / clés / accessoires (Ar)</label><input id="rf-cleaning" type="number" min="0" value="0"></div><div class="field"><label for="rf-other-cost">Retard / immobilisation / autres frais (Ar)</label><input id="rf-other-cost" type="number" min="0" value="0"></div><div class="field full"><label for="rf-proof">Justificatifs remis ou transmis</label><input id="rf-proof"></div><div class="field full"><label for="rf-contestation">Observations ou contestation du locataire</label><textarea id="rf-contestation" rows="3"></textarea></div>'}<div class="field full"><label class="rf-photo-label"><input id="rf-photos-whatsapp" type="checkbox"> Photos prises puis envoyées via WhatsApp</label><small>Les photos sont transmises par WhatsApp; elles ne sont pas téléversées dans cette fiche.</small></div><div class="field"><label for="rf-total">Total ${rest?'estimatif':'à payer'} (Ar)</label><input id="rf-total" type="number" min="0" value="0" required></div><div class="field"><label for="rf-due">Date limite de règlement</label><input id="rf-due" type="date"></div></div><section class="rf-signature-section" style="margin:14px 0;padding:14px;border:1px solid #dce6ed;border-radius:12px;background:#f8fbfd"><h3>Signature du client</h3><p>La signature confirme la prise de connaissance de la fiche.</p><canvas id="rf-signature-canvas" class="rf-signature-canvas" style="display:block;width:100%;height:150px;box-sizing:border-box;border:1px dashed #91a4b1;border-radius:10px;background:repeating-linear-gradient(to bottom,#fff 0,#fff 46px,#e7edf1 47px,#fff 48px);touch-action:none;cursor:crosshair" tabindex="0" role="img" aria-label="Zone pour dessiner la signature du client">Zone de signature du client</canvas><div class="modal-actions"><button type="button" class="btn outline" id="rf-signature-clear">Effacer la signature</button></div><p id="rf-signature-status" role="status" aria-live="polite"></p></section><div class="modal-actions"><button type="button" class="btn outline" id="rf-cancel">Annuler</button><button id="rf-submit" class="btn primary">Enregistrer et générer le PDF signé</button></div></form><p id="rf-result" class="notice" role="alert" aria-live="assertive" hidden></p></div></div>`);
    document.getElementById('rf-cancel').onclick=closeReturnModal;document.getElementById('rf-signature-clear').onclick=clearReturnSignature;requestAnimationFrame(setupReturnSignature);
    document.getElementById('reference-model-form').onsubmit=async e=>{
      e.preventDefault();const val=field=>document.getElementById(field)?.value||'',status=document.getElementById('rf-signature-status'),result=document.getElementById('rf-result');
      if(!returnSignatureHasInk){status.textContent='La signature du client est obligatoire pour générer cette fiche.';document.getElementById('rf-signature-canvas').focus();return;}
      const clientSignature=document.getElementById('rf-signature-canvas').toDataURL('image/png');if(clientSignature.length>500000){status.textContent='La signature est trop volumineuse. Effacez-la et recommencez.';return;}
      const tab=window.open('','_blank');if(!tab){result.hidden=false;result.textContent='Autorisez les fenêtres pop-up pour générer le PDF.';return;}tab.document.write('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Préparation de la fiche</title><body>Chargement de votre signature et préparation du document…</body></html>');
      const button=document.getElementById('rf-submit');button.disabled=true;result.hidden=true;
      try{
        await window.loadLessorSignature?.();const ownerSignature=window.getLessorSignatureForPrint?.()||'';if(!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(ownerSignature))throw new Error('Signature permanente introuvable. Enregistrez-la d’abord dans l’onglet « Ma signature ».');
        const payload={recorded_at:new Date().toISOString(),place:val('rf-place'),phone:val('rf-phone'),km_start:val('rf-km-start'),km_end:val('rf-km-end'),fuel_start:val('rf-fuel-start'),fuel_end:val('rf-fuel-end'),fuel_status:val('rf-fuel-status'),keys_given:val('rf-keys-given'),keys_returned:val('rf-keys-returned'),details:val('rf-details'),damage_items:kind==='degradation'?(window.rentCarReturnDamageSummary?.()||[]):[],damage_items_total:Number(val('rf-repair')),other_repair:Number(val('rf-other-repair')),delay:val('rf-delay'),delay_cost:Number(val('rf-delay-cost')),fuel_missing:val('rf-fuel-missing'),fuel_cost:Number(val('rf-fuel-cost')),repair:Number(val('rf-repair'))+Number(val('rf-other-repair')),labor:Number(val('rf-labor')),tow:Number(val('rf-tow')),cleaning:Number(val('rf-cleaning')),other:Number(val('rf-other-cost')),proof:val('rf-proof'),contestation:val('rf-contestation'),total:Number(val('rf-total')),due_date:val('rf-due'),photos_sent_whatsapp:document.getElementById('rf-photos-whatsapp').checked,client_signature_data:clientSignature,lessor_signature_data:ownerSignature};
        const saved=await window.rentCarSupabase.from('return_forms').insert({reservation_id:id,kind,payload});if(saved.error)throw saved.error;document.getElementById('reference-model-modal')?.remove();printReturnPdf(r,payload,kind,tab);
      }catch(error){tab.close();result.hidden=false;result.textContent=`Fiche non enregistrée : ${error?.message||error}`;}finally{button.disabled=false;}
    };
  }

  function printReturnPdf(r,p,kind,existingPrintTab=null){
    const rest=kind==='restitution',v=vehicle(r),heading=rest?'RESTITUTION DU VÉHICULE':'RECONNAISSANCE DE DÉGRADATIONS ET SOMMES DUES',prefix=rest?'RESTIT':'DEGRAD',damageItemsMarkup=!rest&&typeof window.renderDamageItemsForPdf==='function'?window.renderDamageItemsForPdf(p):'';
    const stamp='https://avolandrato-blip.github.io/rent-car-services/images/owner-stamp.png';
    const signatureMarkup=(src,alt)=>src?`<img src="${esc(src)}" alt="${alt}">`:'';
    const financial=rest?`<p>Retard constaté : ${esc(p.delay||'—')} — Frais de retard : ${money(p.delay_cost)}<br>Carburant manquant : ${esc(p.fuel_missing||'—')} — Frais de carburant : ${money(p.fuel_cost)}<br>Autres frais constatés : ${money(p.other)}<br><b>Total provisoire : ${money(p.total)}</b></p>`:`${damageItemsMarkup}<p>Éléments de casse tarifés : ${money(p.damage_items_total??0)}<br>Autres réparations / pièces hors liste : ${money(p.other_repair??p.repair)}<br>Main-d’œuvre : ${money(p.labor)}<br>Remorquage / déplacement / récupération : ${money(p.tow)}<br>Nettoyage / carburant / clés / accessoires : ${money(p.cleaning)}<br>Retard / immobilisation / autres frais : ${money(p.other)}<br><b>Total estimatif : ${money(p.total)}</b></p><p>Justificatifs remis ou transmis : ${esc(p.proof||'—')}</p><p>Observations ou contestation : ${esc(p.contestation||'—')}</p>`;
    const photos=`<p><b>Photos :</b> ${p.photos_sent_whatsapp?'prises et envoyées via WhatsApp':'non confirmées'}</p>`;
    const html=`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${exportFilename(prefix, r.reference, p.recorded_at || new Date())}</title><style>${styles}.rf-signatures{display:grid;grid-template-columns:1fr 1fr;gap:26px;margin-top:35px;break-inside:avoid}.rf-signatures>div{min-height:165px;border-top:1px solid #777;padding-top:8px}.rf-signatures img{display:block;max-width:190px;max-height:85px;object-fit:contain;margin:10px auto}.rf-signatures .stamp{max-width:110px;max-height:100px}.rf-legal{font-size:11px;color:#526577;border-left:3px solid #d9a441;padding:8px 12px}@media(max-width:600px){.rf-signatures{gap:12px}}@media print{.rf-signatures{break-inside:avoid}}</style></head><body><h1>${heading}</h1><p class="intro">${rest?'Le présent procès-verbal constate la restitution ou la reprise du véhicule et complète le contrat de location signé entre les parties.':'Ce constat décrit les dommages ou frais observés au moment de la restitution; les justificatifs et réserves sont consignés ci-dessous.'}</p><h2>1. Identification</h2><div class="box">Nom du loueur : ANDRIANASOLO Volandrato<br>Nom du locataire : ${esc(r.customer_name)}<br>Téléphone du locataire : ${esc(p.phone||r.customer_phone)}<br>Véhicule / immatriculation : ${esc(v.make||'')} ${esc(v.model||v.name||'')} / ${esc(v.registration_number||'')}<br>Contrat du : ${day()}<br>Date et heure du constat : ${dateTime(p.recorded_at)}<br>Lieu du constat : ${esc(p.place)}</div><h2>2. ${rest?'Relevés au départ et à la restitution':'Description des dégradations ou sommes dues'}</h2>${rest?`<div class="box">Kilométrage au départ : ${esc(p.km_start||'—')} km<br>Kilométrage à la restitution : ${esc(p.km_end)} km<br>Niveau de carburant au départ : ${esc(p.fuel_start||'—')}<br>Niveau de carburant à la restitution : ${esc(p.fuel_end)} — ${esc(p.fuel_status==='ok'?'OK':'NOK')}<br>Nombre de clés remises : ${esc(p.keys_given||'—')}<br>Nombre de clés restituées : ${esc(p.keys_returned)}</div><p><b>État du véhicule et observations :</b><br>${esc(p.details)}</p>`:`<p>${esc(p.details)}</p>`}${financial}${photos}<p>${rest?'Le présent document décrit l’état apparent du véhicule au moment de la restitution ou de la reprise. Les réserves et justificatifs complémentaires peuvent être joints ou transmis ultérieurement.':'Le présent formulaire constate les dommages ou frais indiqués au moment de sa signature; les sommes sont estimatives et restent à justifier. Les désaccords du client sont consignés sans constituer une reconnaissance de responsabilité.'}</p><p>${at()}</p><p class="rf-legal">La signature du client atteste la prise de connaissance de la fiche; elle ne vaut pas, à elle seule, reconnaissance de responsabilité ni acceptation d’un montant contesté.</p><div class="rf-signatures"><div><b>CLIENT — prise de connaissance</b><br>Nom : ${esc(r.customer_name)}<br>${signatureMarkup(p.client_signature_data,'Signature du client')}<br>Date : ${dateTime(p.recorded_at)}</div><div><b>LOUEUR — ANDRIANASOLO Volandrato</b>${signatureMarkup(p.lessor_signature_data,'Signature permanente du loueur')}<img class="stamp" src="${stamp}" alt="Tampon Rent Car Service"></div></div><script>window.addEventListener('load',async()=>{await Promise.all([...document.images].map(img=>img.decode?.().catch(()=>{})||Promise.resolve()));window.print()});<\/script></body></html>`;
    printWindow(html,existingPrintTab);
  }

  window.printDocument = printContractOrInvoice;
  window.downloadDocumentPdf = (id, kind, ownerSignature = '', clientSignature = '') => printContractOrInvoice(id, kind, ownerSignature, clientSignature, null, true);
  window.printReturnForm = modal;
})();
