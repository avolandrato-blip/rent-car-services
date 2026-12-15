(() => {
  const $ = id => document.getElementById(id);
  const statusLabels = { new: 'Nouvelle', pending: 'En attente', contacted: 'Contactée', accepted: 'Acceptée', rejected: 'Refusée', archived: 'Archivée' };
  const vehicleLabels = [
    ['make', 'Marque'], ['model', 'Modèle'], ['year', 'Année'], ['seats', 'Places'],
    ['transmission', 'Transmission'], ['fuel', 'Carburant'], ['max_distance_km', 'Distance maximale (km)'],
    ['gps_installed', 'GPS installé'], ['available_without_driver', 'Location sans chauffeur'],
    ['available_with_driver', 'Location avec chauffeur'], ['partner_price_12h', 'Tarif 12 h'], ['partner_price_24h', 'Tarif 24 h'],
    ['partner_price_per_day', 'Tarif / jour'], ['partner_price_30_100_per_day', 'Tarif 30–100 km / jour'],
    ['partner_price_100_200_per_day', 'Tarif 100–200 km / jour'], ['partner_price_over_200_per_day', 'Tarif >200 km / jour'],
    ['partner_price_driver_per_day', 'Chauffeur / jour'], ['partner_price_delivery', 'Livraison'], ['partner_price_recovery', 'Récupération']
  ];
  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined && text !== null) element.textContent = String(text);
    if (className) element.className = className;
    return element;
  };
  const valueText = (key, value) => {
    if (key === 'available_without_driver' || key === 'available_with_driver') return value === undefined || value === null ? 'Non renseigné' : value ? 'Proposé' : 'Non proposé';
    if (value === null || value === undefined || value === '') return '—';
    if (key === 'gps_installed') return value ? 'Oui' : 'Non';
    if (key === 'max_distance_km' && value === 'over_200') return 'Plus de 200 km';
    return String(value);
  };
  const addDetail = (list, label, value) => {
    const item = document.createElement('div');
    item.className = 'partner-request-detail';
    item.append(node('dt', label), node('dd', valueText(label === 'GPS installé' ? 'gps_installed' : label === 'Distance maximale (km)' ? 'max_distance_km' : '', value)));
    list.append(item);
  };
  const field = (form, name, labelText, type = 'text', required = false) => {
    const wrapper = node('div', undefined, 'field');
    const label = node('label', labelText);
    const input = document.createElement(type === 'select' ? 'select' : 'input');
    input.name = name;
    if (type !== 'select') input.type = type;
    input.required = required;
    if (type === 'select') {
      [['per_booking', 'Par jour — prix client +30 000 Ar/jour'], ['monthly', 'Forfaitaire — 150 000 Ar/mois partenaire, prix client au tarif proposé']].forEach(([value, text]) => {
        const option = node('option', text);
        option.value = value;
        input.append(option);
      });
    }
    label.append(input);
    wrapper.append(label);
    form.append(wrapper);
    return input;
  };
  const payloadFor = row => {
    const raw = row.payload || {};
    return raw.payload && typeof raw.payload === 'object' ? raw.payload : raw;
  };

  window.loadPartnerRequests = async () => {
    const host = $('partner-requests-table');
    const db = window.rentCarSupabase;
    if (!host || !db) return;
    host.replaceChildren();
    const { data, error } = await db.from('partner_requests')
      .select('id,request_type,payload,status,created_at,updated_at')
      .order('created_at', { ascending: false }).limit(200);
    if (error) {
      host.append(node('div', `Impossible de charger les demandes : ${error.message}`, 'notice'));
      return;
    }
    (data || []).forEach(row => {
      const p = payloadFor(row);
      const isP2P = row.request_type === 'vehicle_owner';
      const card = node('article', undefined, 'card partner-request-admin');
      const heading = node('div', undefined, 'section-head');
      const headingText = node('div');
      headingText.append(node('strong', isP2P ? 'Proposition de véhicule (P2P)' : 'Demande entreprise (B2B)'));
      const created = row.created_at ? new Date(row.created_at).toLocaleString('fr-FR') : 'Date inconnue';
      headingText.append(node('br'), node('small', `${created} · Réf. ${row.id || '—'} · ${p.contact_name || '—'} · ${p.phone || '—'}`));
      const status = node('span', statusLabels[row.status] || row.status || 'Statut inconnu', 'partner-request-status');
      heading.append(headingText, status);
      card.append(heading);

      const contactDetails = document.createElement('dl');
      contactDetails.className = 'partner-request-details';
      [['Nom complet', p.contact_name], ['Téléphone', p.phone], ['WhatsApp', p.whatsapp_phone], ['Email', p.email], ['Message', p.message], ['Durée souhaitée (mois)', p.duration_months]].forEach(([label, value]) => {
        if (value !== undefined && value !== null && value !== '') addDetail(contactDetails, label, value);
      });
      if (!isP2P) {
        [['Entreprise', p.company_name], ['Type de voiture', p.car_type], ['Places', p.seats], ['Nombre de voitures', p.vehicle_count], ['Durée (jours)', p.duration_days], ['Trajet', p.route]].forEach(([label, value]) => addDetail(contactDetails, label, value));
      }
      card.append(contactDetails);

      if (isP2P) {
        const vehicles = Array.isArray(p.vehicles) ? p.vehicles : [];
        vehicles.forEach((vehicle, index) => {
          const section = node('section', undefined, 'partner-request-vehicle');
          section.append(node('h4', `Voiture ${index + 1}`));
          const details = document.createElement('dl');
          details.className = 'partner-request-details';
          vehicleLabels.forEach(([key, label]) => addDetail(details, label, vehicle[key]));
          section.append(details);
          card.append(section);
        });
        const review = node('form', undefined, 'partner-request-review');
        review.noValidate = true;
        review.append(node('h4', 'Données internes de vérification et de provisionnement'));
        field(review, 'cin', 'CIN', 'text', true);
        field(review, 'address', 'Adresse', 'text', true);
        const contact1 = field(review, 'contact_1', 'Contact 1', 'text', true);
        contact1.value = String(p.phone || '');
        const contact2 = field(review, 'contact_2', 'Contact 2', 'text', true);
        contact2.value = String(p.whatsapp_phone || '');
        field(review, 'contract_start_date', 'Date de début du contrat', 'date', true);
        field(review, 'compensation_mode', 'Mode de rémunération', 'select', true);
        const gpsHeading = node('strong', 'Contrôle GPS par voiture');
        review.append(gpsHeading);
        const gpsControls = [];
        vehicles.forEach((vehicle, index) => {
          const label = node('label', undefined, 'checkbox-line partner-gps-verify');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.name = `gps_verified_${index}`;
          checkbox.required = true;
          const carName = [vehicle.make, vehicle.model].filter(Boolean).join(' ') || `Voiture ${index + 1}`;
          label.append(checkbox, document.createTextNode(` GPS vérifié et installé — ${carName}`));
          review.append(label);
          gpsControls.push(checkbox);
        });
        const actions = node('div', undefined, 'partner-request-admin-actions');
        const approve = node('button', 'Accepter et provisionner', 'btn btn-primary');
        approve.type = 'button';
        approve.addEventListener('click', () => approveRequest(row, review, gpsControls, approve));
        const reject = node('button', 'Refuser', 'btn btn-outline');
        reject.type = 'button';
        reject.addEventListener('click', () => rejectRequest(row, reject));
        actions.append(approve, reject);
        review.append(actions);
        const feedback = node('p', '', 'booking-result');
        feedback.setAttribute('role', 'status');
        review.append(feedback);
        if (row.status === 'accepted') approve.disabled = true;
        if (row.status === 'rejected') reject.disabled = true;
        card.append(review);
      } else {
        card.append(node('p', 'Demande B2B consultable uniquement dans cet écran : la provision des comptes B2B n’est pas gérée ici.', 'muted'));
      }
      host.append(card);
    });
    if (!(data || []).length) host.append(node('div', 'Aucune demande partenaire.', 'empty'));
  };

  async function approveRequest(row, review, gpsControls, button) {
    const feedback = review.querySelector('[role="status"]');
    if (!review.reportValidity()) return;
    if (!gpsControls.length || gpsControls.some(control => !control.checked)) {
      feedback.textContent = 'Vérifiez et confirmez l’installation du GPS pour chaque voiture avant d’accepter.';
      feedback.className = 'booking-result booking-error';
      return;
    }
    const values = new FormData(review);
    const reviewData = {
      cin: String(values.get('cin') || '').trim(),
      address: String(values.get('address') || '').trim(),
      contact_1: String(values.get('contact_1') || '').trim(),
      contact_2: String(values.get('contact_2') || '').trim(),
      contract_start_date: String(values.get('contract_start_date') || ''),
      compensation_mode: String(values.get('compensation_mode') || ''),
      gps_verified: gpsControls.map(control => control.checked)
    };
    const db = window.rentCarSupabase;
    if (!db?.functions?.invoke) {
      feedback.textContent = 'Le service de provisionnement est indisponible.';
      feedback.className = 'booking-result booking-error';
      return;
    }
    button.disabled = true;
    feedback.textContent = 'Provisionnement en cours…';
    try {
      const { data, error } = await db.functions.invoke('manage-partner-account', {
        body: { action: 'approve_partner_request', request_id: row.id, review_data: reviewData }
      });
      if (error) throw error;
      feedback.textContent = `Demande acceptée. Le compte partenaire ${data?.login_name || 'a été créé'} et ses ${data?.vehicle_count || ''} véhicule(s) ont été provisionnés. Login : ${data?.login_name || '—'} · Mot de passe temporaire (à communiquer de façon sûre puis non récupérable) : ${data?.initial_password || '—'}. Le partenaire devra le remplacer à sa première connexion.`;
      feedback.className = 'booking-result booking-success';
      button.disabled = true;
    } catch (error) {
      feedback.textContent = `Impossible d’accepter la demande : ${error.message || 'réessayez plus tard.'}`;
      feedback.className = 'booking-result booking-error';
      button.disabled = false;
    }
  }

  async function rejectRequest(row, button) {
    if (!window.confirm('Refuser cette demande P2P ?')) return;
    button.disabled = true;
    try {
      const db = window.rentCarSupabase;
      const { data: auth, error: authError } = await db.auth.getUser();
      if (authError || !auth?.user?.id) throw authError || new Error('Session administrateur indisponible.');
      const { error } = await db.from('partner_requests').update({
        status: 'rejected', rejected_by: auth.user.id, rejected_at: new Date().toISOString(), updated_at: new Date().toISOString()
      }).eq('id', row.id);
      if (error) throw error;
      await window.loadPartnerRequests();
    } catch (error) {
      button.disabled = false;
      window.alert(`Impossible de refuser la demande : ${error.message || 'réessayez plus tard.'}`);
    }
  }

  document.addEventListener('DOMContentLoaded', () => setTimeout(window.loadPartnerRequests, 700));
})();
