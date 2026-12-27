let siteConfig = {};
let bookingOnlineOpen = true;
let activePromo = null;
let userSelectedTab = false;
const secureInvoiceLinkRequested = new URLSearchParams(window.location.hash.slice(1)).get('invoice') === 'access';
function promoEligibility(quote, eligibleDays = quote?.days) {
    const automaticDiscount = Math.max(0, Number(quote?.automaticDiscount || 0));
    if (!activePromo) return { valid: true, discount: 0, appliedPromoDiscount: 0, automaticDiscount };
    const minimumDays = Number(activePromo.minimum_days || 0);
    if (minimumDays && Number(eligibleDays || 0) < minimumDays) return { valid: false, discount: 0, appliedPromoDiscount: 0, automaticDiscount, message: `Le code ${activePromo.code} nécessite une location d’au moins ${minimumDays} jours.` };
    const promoBasis = Math.max(0, Number(quote?.promoBaseTotal ?? ((quote?.total ?? 0) + automaticDiscount)));
    const raw = activePromo.discount_type === 'percent' ? promoBasis * Number(activePromo.discount_value || 0) / 100 : Number(activePromo.discount_value || 0);
    const candidate = Math.round(Math.min(promoBasis, Math.max(0, raw)));
    const applies = candidate > automaticDiscount;
    return { valid: true, discount: applies ? candidate - automaticDiscount : 0, appliedPromoDiscount: applies ? candidate : 0, automaticDiscount };
}
function setClientTheme(theme) {
    document.body.dataset.theme = theme;
    try { localStorage.setItem("rentcar-theme", theme); } catch (_) {}
}
function initClientTheme() {
    let mode = "";
    let legacyTheme = "";
    try {
        mode = localStorage.getItem("rentcar-theme-mode") || "";
        legacyTheme = localStorage.getItem("rentcar-theme") || "";
    } catch (_) {}
    const theme = mode === "dark" ? "royal-night" : mode === "light" ? "premium-white" : legacyTheme || "premium-white";
    setClientTheme(theme);
}

document.addEventListener('DOMContentLoaded', async () => {
    await initSite();
    await loadDistanceBandSettings();
});

function setClientBookingAvailability(isOpen) {
    bookingOnlineOpen = Boolean(isOpen);
    const form = document.getElementById('booking-form');
    const bookingAd = document.getElementById('ads-slot-booking');
    const existingNotice = document.getElementById('booking-closed-notice');
    if (form) form.classList.toggle('hidden', !bookingOnlineOpen);
    if (bookingAd && !bookingOnlineOpen) bookingAd.classList.add('hidden');
    if (bookingOnlineOpen) {
        existingNotice?.remove();
        return;
    }
    if (!form || existingNotice) return;
    const panel = form.closest('.booking-panel');
    if (!panel) return;
    const notice = document.createElement('div');
    notice.id = 'booking-closed-notice';
    notice.className = 'notice booking-closed-notice';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    const phone = String(siteConfig.footer?.whatsapp || '261349120726').replace(/\D/g, '');
    notice.innerHTML = `Les réservations en ligne sont temporairement fermées. Pour toute demande, <a href="https://wa.me/${phone}" target="_blank" rel="noopener noreferrer">contactez-nous sur WhatsApp</a>.`;
    form.before(notice);
}

async function loadDynamicSiteSettings() {
    if (!window.rentCarSupabase) return;
    const { data } = await window.rentCarSupabase.from('site_settings').select('settings').eq('id', true).maybeSingle();
    if (!data?.settings) return;
    const merge = (a, b) => Object.keys(b || {}).reduce((out, key) => { out[key] = b[key] && typeof b[key] === 'object' && !Array.isArray(b[key]) ? merge(out[key] || {}, b[key]) : b[key]; return out; }, { ...a });
    siteConfig = merge(siteConfig, data.settings);
    setClientBookingAvailability(siteConfig.booking?.online_open !== false);
    applyBookingDepartureDateLimits();
    const seo = siteConfig.seo || {};
    if (seo.title) document.title = seo.title;
    let description = document.querySelector('meta[name="description"]');
    if (!description) { description = document.createElement('meta'); description.name = 'description'; document.head.appendChild(description); }
    if (seo.description) description.content = seo.description;
    let canonical = document.querySelector('link[rel="canonical"]');
    if (seo.canonical) { if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); } canonical.href = seo.canonical; }
    let structured = document.getElementById('dynamic-business-schema');
    if (!structured) { structured = document.createElement('script'); structured.id = 'dynamic-business-schema'; structured.type = 'application/ld+json'; document.head.appendChild(structured); }
    structured.textContent = JSON.stringify({ '@context':'https://schema.org', '@type':'LocalBusiness', name:siteConfig.header?.nom || 'Rent Car Service', description:seo.description || '', telephone:siteConfig.footer?.telephone || '', url:seo.canonical || location.href, address:{'@type':'PostalAddress',streetAddress:siteConfig.footer?.adresse || '',addressLocality:'Antananarivo',addressCountry:'MG'}, areaServed:['Antananarivo','Madagascar'] });
}

async function initSite() {
        initClientTheme();
    try {
        const resConfig = await fetch('config.json');
        siteConfig = await resConfig.json();
        applyBookingDepartureDateLimits();
        await loadDynamicSiteSettings();

        // 1. Thème et Fond Global (Correction forcée pour soarano.png)
        document.documentElement.style.setProperty('--primary', siteConfig.theme.primary);
        document.documentElement.style.setProperty('--accent', siteConfig.theme.accent);

        if (siteConfig.theme.site_bg) {
            // Application du fond sur l'élément racine pour garantir la visibilité
            document.documentElement.style.backgroundImage = `url('${siteConfig.theme.site_bg}')`;
            document.documentElement.style.backgroundAttachment = "fixed";
            document.documentElement.style.backgroundSize = "cover";
            document.documentElement.style.backgroundPosition = "center";
            // On rend le body transparent pour ne pas masquer le fond du html
            document.body.style.backgroundColor = "transparent";
        }

        // 2. Header (Logo + Nom + Suffixe)
        document.getElementById('brand-name').innerHTML = `
            <img src="${siteConfig.header.logo_url}" alt="Logo" style="height: 40px; vertical-align: middle; margin-right: 10px;">
            ${siteConfig.header.nom} <span>${siteConfig.header.suffixe}</span>
        `;

        // 3. Footer (Infos, Téléphone, NIF/STAT)
        const legalInfo = (siteConfig.footer.nif || siteConfig.footer.stat)
            ? `<p style="font-size:0.8rem; margin-top:5px; color:#777;">NIF: ${siteConfig.footer.nif || '—'} | STAT: ${siteConfig.footer.stat || '—'}</p>`
            : '';
        document.getElementById('footer-info').innerHTML = `
            <p><b>${siteConfig.header.nom}</b><br>${siteConfig.footer.adresse}</p>
            <p style="margin-top:5px;">
                <i class="fas fa-phone"></i> ${siteConfig.footer.telephone}
            </p>
            ${legalInfo}
        `;

        // 4. Réseaux Sociaux (incluant le bouton Google Maps)
        const socialIcons = {
            facebook: 'fab fa-facebook',
            tiktok: 'fab fa-tiktok',
            instagram: 'fab fa-instagram',
            maps: 'fas fa-map-marker-alt'
        };
        document.getElementById('social-links').innerHTML = Object.entries(siteConfig.social_links || {})
            .filter(([name, value]) => {
                if (!socialIcons[name] || !String(value || '').trim()) return false;
                const url = safePublicUrl(value);
                return Boolean(url) && new URL(url).origin !== window.location.origin;
            })
            .map(([name, url]) => `<a href="${escapePublicHtml(safePublicUrl(url))}" target="_blank" rel="noopener noreferrer" aria-label="${name}" title="${name === 'maps' ? 'Google Maps' : name}"><i class="${socialIcons[name]}"></i></a>`)
            .join('');

        // 5. Liens d'action directs (Bouton d'appel et WhatsApp)
        const fabCall = document.getElementById('fab-call');
        if(fabCall) fabCall.href = `tel:${siteConfig.footer.telephone.replace(/\s/g, '')}`;

        const heroWhatsapp = document.getElementById('hero-whatsapp');
        if(heroWhatsapp) heroWhatsapp.href = `https://wa.me/${siteConfig.footer.whatsapp}`;
        const footerWhatsapp = document.getElementById('footer-whatsapp');
        if (footerWhatsapp) footerWhatsapp.href = `https://wa.me/${String(siteConfig.footer.whatsapp || siteConfig.footer.telephone || '').replace(/\D/g, '')}?text=${encodeURIComponent('Bonjour, je souhaite un devis pour une location de voiture.')}`;

        // 6. Chargement des modules de données
        const safeLoad = async (loader, label) => { try { await loader(); } catch (error) { console.warn(`Chargement ${label} impossible, le reste du site continue.`, error); } };
        await safeLoad(loadHome, 'accueil');
        await safeLoad(loadAds, 'publicités');
        await safeLoad(loadCards, 'cartes');
        await safeLoad(loadCars, 'voitures');
        await safeLoad(loadFun, 'divertissement');
        await safeLoad(loadContact, 'contact');
        await safeLoad(loadBookingData, 'réservation');
        const initialTab = location.hash.slice(1);
        if (!userSelectedTab && !secureInvoiceLinkRequested) {
            if (initialTab && document.getElementById(initialTab)?.classList.contains('tab')) openTab(initialTab, { silent: true });
            else if (!initialTab) openTab('home', { silent: true });
        }

    } catch (e) {
        console.error("Erreur lors de l'initialisation du site:", e);
    }
}

function escapePublicHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
}
function safePublicUrl(value) {
    try { const url = new URL(String(value || ''), window.location.href); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; } catch (_) { return ''; }
}
async function loadAds() {
    const slots = { fleet: document.getElementById('ads-slot-fleet'), booking: document.getElementById('ads-slot-booking') };
    if (!Object.values(slots).some(Boolean) || !window.rentCarSupabase) return;
    const { data, error } = await window.rentCarSupabase.from('site_ads').select('id,title,description,cta_label,image_url,target_url,alt_text,placement,starts_at,ends_at').eq('active', true).order('created_at', { ascending: false });
    if (error) { Object.values(slots).forEach(slot => { if (slot) { slot.innerHTML = ''; slot.classList.add('hidden'); } }); return; }
    const now = Date.now();
    const ads = (data || []).filter(ad => (!ad.starts_at || new Date(ad.starts_at).getTime() <= now) && (!ad.ends_at || new Date(ad.ends_at).getTime() >= now) && safePublicUrl(ad.image_url));
    Object.entries(slots).forEach(([placement, slot]) => {
        if (!slot) return;
        const placedAds = ads.filter(ad => (ad.placement || 'home') === placement);
        slot.innerHTML = placedAds.map(ad => {
            const image = safePublicUrl(ad.image_url);
            const target = safePublicUrl(ad.target_url);
            const title = escapePublicHtml(ad.title || 'Une offre pensée pour vous');
            const description = escapePublicHtml(ad.description || 'Découvrez notre sélection et échangez avec notre équipe pour trouver la solution qui vous correspond.');
            const cta = escapePublicHtml(ad.cta_label || 'Découvrir l’offre');
            const copy = `<div class="ad-slot-copy"><span class="ad-slot-kicker">Rent Car Service · Offre à découvrir</span><strong class="ad-slot-title">${title}</strong><span class="ad-slot-description">${description}</span>${target ? `<span class="ad-slot-cta">${cta} <i class="fas fa-arrow-right"></i></span>` : ''}</div>`;
            const content = `<img src="${escapePublicHtml(image)}" alt="${escapePublicHtml(ad.alt_text || ad.title || 'Annonce')}" loading="lazy">${copy}`;
            return target ? `<a href="${escapePublicHtml(target)}" target="_blank" rel="sponsored noopener noreferrer">${content}</a>` : `<div>${content}</div>`;
        }).join('');
        slot.classList.toggle('hidden', !placedAds.length || (placement === 'booking' && !bookingOnlineOpen));
    });
}
async function loadHome() {
    const res = await fetch('home.json');
    const data = await res.json();
    const banner = document.getElementById('hero-banner');
    if(banner) banner.style.backgroundImage = `url('${data.hero.image}')`;

    document.getElementById('hero-title').innerText = data.hero.titre;
    document.getElementById('hero-slogan').innerText = data.hero.slogan;
    document.getElementById('hero-desc').innerText = data.hero.description;
}

// Gestion des Cartes Tournantes (Flip Cards)
async function loadCards() {
    const res = await fetch('data_cards.json?v=20261023-zone-short1', { cache: 'no-cache' });
    const data = await res.json();

    // Grille "Pourquoi nous choisir" avec effet rotation
    document.getElementById('features-grid').innerHTML = data.features.map(f => `
        <div class="flip-card" onclick="this.classList.toggle('flipped')">
            <div class="flip-card-inner">
                <div class="flip-front">
                    <i class="fas ${f.icon}"></i>
                    <h3>${f.titre}</h3>
                </div>
                <div class="flip-back">
                    <p>${f.description}</p>
                </div>
            </div>
        </div>
    `).join('');

    // Grille "Conditions" avec effet rotation
    document.getElementById('conditions-grid').innerHTML = data.conditions.map(c => `
        <div class="flip-card" onclick="this.classList.toggle('flipped')">
            <div class="flip-card-inner">
                <div class="flip-front">
                    <i class="fas ${c.icon}"></i>
                    <h4>${c.titre}</h4>
                </div>
                <div class="flip-back">
                    <p>${c.reponse}</p>
                </div>
            </div>
        </div>
    `).join('');
}

// Galerie des véhicules
let publicCars = [];
let publicRentalCounts = {};

function publicFleetState(group) {
    const startDate = document.getElementById('booking-start-date')?.value;
    const endDate = document.getElementById('booking-end-date')?.value;
    const startTime = document.getElementById('booking-start-time')?.value || '00:00';
    const endTime = document.getElementById('booking-end-time')?.value || '23:59';
    if (!startDate || !endDate || !window.RentCarFleet) return { label: 'Choisissez vos dates', available: true, availableCount: group.capacity, totalCount: group.capacity };
    const result = window.RentCarFleet.countAvailability(group, `${startDate}T${startTime}`, `${endDate}T${endTime}`, bookingReservations, bookingMaintenance);
    return { label: result.availableCount === 0 ? 'Aucune disponibilité' : 'Disponible', available: result.availableCount > 0, availableCount: result.availableCount, totalCount: result.totalCount };
}

function getClientVehicleName(vehicle) {
    const source = vehicle?.model || vehicle?.name || vehicle?.nom || 'Véhicule';
    return String(source).trim().toUpperCase();
}
function formatWhatsAppBookingDate(date, time) {
    if (!date) return 'À préciser';
    const parts = String(date).split('-');
    const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : String(date);
    return `${formattedDate}${time ? ` à ${time}` : ''}`;
}
function buildWhatsAppReservationUrl(car, name, uid, state) {
    const phone = String(siteConfig.footer?.whatsapp || siteConfig.footer?.telephone || '').replace(/\D/g, '');
    if (!phone) return '#';
    const startDate = document.getElementById('booking-start-date')?.value;
    const endDate = document.getElementById('booking-end-date')?.value;
    const startTime = document.getElementById('booking-start-time')?.value;
    const endTime = document.getElementById('booking-end-time')?.value;
    const distanceSelect = document.getElementById('booking-distance-band');
    const zone = distanceSelect?.selectedOptions?.[0]?.textContent?.trim() || 'À préciser';
    const destination = document.getElementById('booking-trip-to')?.value?.trim();
    const driverMode = car.driver_mode === 'with_driver' ? 'Avec chauffeur' : 'Sans chauffeur';
    const price = car.pricing
        ? `12 h : ${car.pricing.half_day || 'Sur devis'} / 24 h : ${car.pricing.full_day || 'Sur devis'}`
        : car.prix || 'Sur devis';
    const message = [
        'Bonjour, je souhaite demander une réservation pour ce véhicule :',
        `Véhicule : ${name}`,
        `Référence : ${uid}`,
        `Départ : ${formatWhatsAppBookingDate(startDate, startTime)}`,
        `Retour : ${formatWhatsAppBookingDate(endDate, endTime)}`,
        `Zone d’utilisation : ${zone}${destination ? ` — destination : ${destination}` : ''}`,
        `Chauffeur : ${driverMode}`,
        `Tarif affiché : ${price}`,
        `Disponibilité affichée : ${state.label}`,
        'Autres périodes éventuelles : à préciser dans votre message.',
        '',
        'Merci de confirmer la disponibilité et le tarif final. Cette demande WhatsApp ne bloque pas le véhicule : la réservation sera effective seulement après votre confirmation.'
    ].join('\n');
    return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
function renderPublicCars() {
    const search = (document.getElementById('fleet-search')?.value || '').trim().toLowerCase();
    const seats = document.getElementById('fleet-seats')?.value || 'all';
    const maxPrice = Number(document.getElementById('fleet-max-price')?.value || Infinity);
    const sort = document.getElementById('fleet-sort')?.value || 'price-asc';
    const transmissionFilter = document.getElementById('fleet-transmission')?.value || 'all';
    const driverFilter = document.getElementById('fleet-driver-mode')?.value || 'all';
    let cars = publicCars.filter(group => {
        const car = group.vehicle || group;
        const haystack = `${car.name || car.nom || ''} ${car.make || ''} ${car.model || ''} ${car.uid || ''}`.toLowerCase();
        const driverMode = car.driver_mode || 'without_driver';
        return (!search || haystack.includes(search)) && (transmissionFilter === 'all' || car.transmission === transmissionFilter) && (driverFilter === 'all' || driverMode === driverFilter) && (seats === 'all' || String(car.seats ?? car.places) === seats) && Number(car.price_per_day || 0) <= maxPrice;
    });
    cars.sort((a,b) => { const av=a.vehicle||a,bv=b.vehicle||b; return sort === 'popular' ? (publicRentalCounts[b.id] || 0) - (publicRentalCounts[a.id] || 0) : sort === 'price-asc' ? Number(av.price_per_day||0)-Number(bv.price_per_day||0) : sort === 'price-desc' ? Number(bv.price_per_day||0)-Number(av.price_per_day||0) : String(a.displayName || av.name).localeCompare(String(b.displayName || bv.name), 'fr') || String(av.uid || a.id || '').localeCompare(String(bv.uid || b.id || ''), 'fr'); });
    document.getElementById('cars-grid').innerHTML = cars.map(group => {
        const car = group.vehicle || group;
        const state = publicFleetState(group);
        const photos = Array.isArray(group.photos) && group.photos.length ? group.photos : (Array.isArray(car.photos) ? car.photos : (Array.isArray(car.image_urls) ? car.image_urls : []));
        const name = group.displayName || car.nom || car.name;
        const uid = window.RentCarFleet?.formatVehicleUid?.(car) || `UID-${String(car.id || '').replace(/-/g, '').toUpperCase()}`;
        const description = group.displayDescription || car.description || (window.RentCarFleet?.catchyDescription?.(car) || 'Un véhicule confortable et prêt à vous accompagner.');
        const currentStatus = vehicleClientStatus(group);
        const currentStatusLabels = {
            available: ['fleet-status-available', 'Disponible maintenant'],
            reserved: ['fleet-status-reserved', 'Réservée actuellement'],
            maintenance: ['fleet-status-maintenance', 'En maintenance'],
            unknown: ['fleet-status-unknown', 'Disponibilité à confirmer'],
        };
        const [statusClass, statusLabel] = currentStatusLabels[currentStatus] || currentStatusLabels.unknown;
        const fleetId = group.id || car.id;
        const safeName = name.replace(/'/g, "\\'");
        const whatsappUrl = buildWhatsAppReservationUrl(car, name, uid, state);
        return `<div class="car-card" data-fleet-id="${fleetId}"><div class="car-gallery">${photos.map(photo => `<img src="${photo}" loading="lazy" alt="${name}">`).join('')}</div><div class="car-info"><h3>${name}</h3><small class="car-uid">${escapeFunHtml(uid)}</small><p class="booking-mode-label">${car.driver_mode === 'with_driver' ? 'Location avec chauffeur' : 'Location sans chauffeur'}</p><div class="car-price">${car.pricing ? `<span>12 h : ${car.pricing.half_day || '—'}</span><span>24 h : ${car.pricing.full_day || '—'}</span>` : (car.prix || 'Sur devis')}</div><div class="car-tags"><span><i class="fas fa-cog"></i> ${car.transmission || '—'}</span><span><i class="fas fa-gas-pump"></i> ${car.carburant || car.fuel || '—'}</span><span><i class="fas fa-users"></i> ${car.places || car.seats || '—'}</span></div><p class="car-desc">${description}</p><button type="button" class="fleet-status-button fleet-status-button-card ${statusClass}" onclick="openBookingForFleet('${fleetId}','${safeName}')" aria-label="${name} : ${statusLabel}"><strong><i class="fas fa-circle-check"></i> ${statusLabel}</strong><span>Voir la disponibilité et réserver</span></button><div class="car-actions"><button class="btn btn-primary btn-reserve" ${state.available ? '' : 'disabled'} onclick="openBookingForVehicle('${fleetId}','${safeName}')"><i class="fas fa-calendar-check"></i> Réserver</button><button class="btn btn-outline btn-quote" onclick="openQuoteForVehicle('${fleetId}')"><i class="fas fa-file-invoice"></i> Devis</button><a class="btn btn-whatsapp" target="_blank" rel="noopener noreferrer" href="${whatsappUrl}" title="Envoyer une demande WhatsApp préremplie ; la réservation reste à confirmer." aria-label="Demander la réservation de ${escapeFunHtml(name)} via WhatsApp"><i class="fab fa-whatsapp"></i> WhatsApp</a></div></div></div>`
    }).join('') || '<p class="fleet-empty">Aucune voiture ne correspond à vos critères.</p>';
}

function bindPublicCarFilters() {
    ['fleet-search','fleet-seats','fleet-max-price','fleet-sort','fleet-transmission','fleet-driver-mode'].forEach(id => document.getElementById(id)?.addEventListener('input', renderPublicCars));
}

async function loadCars() {
    let normalized = [];
    if (window.rentCarSupabase) {
        try {
            const { data: remoteCars, error: vehicleError } = await window.rentCarSupabase.from('public_fleet_vehicles').select('id,name,slug,description,price_per_day,transmission,fuel,seats,status,image_urls,make,model,price_12h,price_24h,driver_mode,driver_fee,extra_driver_fee,province_under_150_mode,province_under_150_price,province_over_150_mode,province_over_150_price,price_30_100_per_day,price_100_200_per_day,price_over_200_per_day,contract_start_date,contract_end_date,owner_phone,owner_whatsapp_enabled,uid,partner_daily_surcharge').order('price_per_day',{ascending:true}).order('name',{ascending:true});
            if (!vehicleError && remoteCars?.length) normalized = remoteCars.map(car => ({...car,nom:car.name,prix:car.price_per_day ? `${formatMGA(car.price_per_day)} / jour` : 'Sur devis',pricing:{half_day:car.price_12h ? formatMGA(car.price_12h) : 'Sur devis',full_day:car.price_24h ? formatMGA(car.price_24h) : 'Sur devis'},places:car.seats,carburant:car.fuel || '—',photos:car.image_urls || []}));
            const { data: booked } = await window.rentCarSupabase.from('reservations').select('vehicle_id,status').neq('status','cancelled').limit(1000);
            publicRentalCounts = (booked || []).reduce((acc,row) => { if (row.vehicle_id) acc[row.vehicle_id] = (acc[row.vehicle_id] || 0) + 1; return acc; }, {});
        } catch (error) { console.warn('Chargement distant des voitures impossible.', error); }
    }
    publicCars = window.RentCarFleet ? window.RentCarFleet.individualFleetVehicles(normalized) : normalized;
    window.publicCars = publicCars;
    const source = publicCars.map(group => group.vehicle || group);
    const transmissions = [...new Set(source.map(c => c.transmission).filter(v => v && v !== '—'))].sort();
    const seats = [...new Set(source.map(c => c.seats ?? c.places).filter(v => v && v !== '—'))].sort((a,b) => Number(a)-Number(b));
    document.getElementById('fleet-transmission') && (document.getElementById('fleet-transmission').innerHTML = '<option value="all">Toutes</option>' + transmissions.map(v => `<option value="${v}">${v}</option>`).join(''));
    document.getElementById('fleet-seats') && (document.getElementById('fleet-seats').innerHTML = '<option value="all">Toutes</option>' + seats.map(v => `<option value="${v}">${v} places</option>`).join(''));
    bindPublicCarFilters(); renderPublicCars();
}

// Musique et Divertissement
function escapeFunHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function getYouTubePlaylistId(link) {
    try {
        const url = new URL(link);
        return url.searchParams.get('list') || '';
    } catch (_) {
        return '';
    }
}

function renderYouTubePlaylist(playlist) {
    const frame = document.getElementById('youtube-playlist-frame');
    const empty = document.getElementById('youtube-playlist-empty');
    const external = document.getElementById('youtube-playlist-external');
    const title = document.getElementById('youtube-playlist-title');
    if (!frame || !empty || !external || !title) return;

    const playlistId = getYouTubePlaylistId(playlist?.link || '');
    if (!playlist || !playlistId) {
        frame.classList.add('hidden');
        external.classList.add('hidden');
        empty.classList.remove('hidden');
        title.textContent = 'Aucune playlist sélectionnée';
        return;
    }

    title.textContent = playlist.nom;
    frame.src = `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(playlistId)}&rel=0&modestbranding=1`;
    frame.classList.remove('hidden');
    empty.classList.add('hidden');
    external.href = playlist.link;
    external.classList.remove('hidden');
}

function bindEntertainmentPlayers(data) {
    const radioSelect = document.getElementById('radio-select');
    const radioPlayer = document.getElementById('radio-player');
    const radioTitle = document.getElementById('radio-current-title');
    const radioLogo = document.getElementById('radio-current-logo');
    const playlistSelect = document.getElementById('youtube-playlist-select');
    if (!radioSelect || !radioPlayer || !playlistSelect) return;

    radioSelect.innerHTML = '<option value="">Choisir une radio</option>' + data.radios.map((radio, index) => `<option value="${index}">${escapeFunHtml(radio.nom)}</option>`).join('');
    radioSelect.addEventListener('change', () => {
        const radio = radioSelect.value === '' ? null : data.radios[Number(radioSelect.value)];
        if (!radio) {
            radioPlayer.pause();
            radioPlayer.removeAttribute('src');
            radioPlayer.load();
            radioTitle.textContent = 'Aucune radio sélectionnée';
            radioLogo.removeAttribute('src');
            return;
        }
        radioPlayer.src = radio.url;
        radioPlayer.load();
        radioTitle.textContent = radio.nom;
        if (radio.logo) {
            radioLogo.src = radio.logo;
            radioLogo.alt = radio.nom;
        }
    });

    playlistSelect.innerHTML = '<option value="">Choisir une playlist YouTube</option>' + data.playlists.map((playlist, index) => `<option value="${index}">${escapeFunHtml(playlist.nom)}</option>`).join('');
    playlistSelect.addEventListener('change', () => renderYouTubePlaylist(playlistSelect.value === '' ? null : data.playlists[Number(playlistSelect.value)]));
    renderYouTubePlaylist(null);
}

async function loadFun() {
    const res = await fetch('fun.json', { cache: 'no-store' });
    const localData = await res.json();
    let data = { radios: localData.radios || [], playlists: localData.playlists || [] };
    if (window.rentCarSupabase) {
        const { data: custom } = await window.rentCarSupabase.from('entertainment_items').select('*').eq('active', true).order('sort_order');
        if (custom?.length) {
            const customRadios = custom.filter(item => item.kind === 'radio').map(item => ({ nom: item.name, logo: item.logo_url, url: item.stream_url }));
            const customPlaylists = custom.filter(item => item.kind === 'playlist').map(item => ({ nom: item.name, logo: item.logo_url, link: item.link_url }));
            data = { radios: [...data.radios, ...customRadios], playlists: [...data.playlists, ...customPlaylists] };
        }
    }

    data.radios = [...new Map(data.radios.filter(radio => radio?.url).map(radio => [radio.url, radio])).values()];
    // Une même playlist peut arriver avec des paramètres YouTube différents : on déduplique par son ID réel.
    const uniquePlaylists = new Map();
    data.playlists
        .filter(playlist => /youtube\.com|youtu\.be/i.test(playlist?.link || '') && getYouTubePlaylistId(playlist.link))
        .forEach(playlist => {
            const playlistId = getYouTubePlaylistId(playlist.link);
            if (!uniquePlaylists.has(playlistId)) uniquePlaylists.set(playlistId, playlist);
        });
    data.playlists = [...uniquePlaylists.values()].sort((a, b) => String(a.nom || '').localeCompare(String(b.nom || ''), 'fr', { sensitivity: 'base', numeric: true }));

    document.getElementById('radios-grid').innerHTML = `
        <div class="entertainment-panel">
            <div class="entertainment-panel-heading"><i class="fas fa-radio"></i><div><h3>Radios en direct</h3><p>Choisissez une station puis utilisez le lecteur audio.</p></div></div>
            <label class="entertainment-label" for="radio-select">Station radio</label>
            <select id="radio-select" class="entertainment-select"></select>
            <div class="radio-now-playing"><img id="radio-current-logo" class="radio-current-logo" alt=""><div><strong id="radio-current-title">Aucune radio sélectionnée</strong><span>La lecture démarre après votre action.</span></div></div>
            <audio id="radio-player" class="audio-player" controls preload="none"></audio>
        </div>
        <div class="entertainment-panel youtube-panel">
            <div class="entertainment-panel-heading"><i class="fab fa-youtube"></i><div><h3>Playlists YouTube</h3><p>Classement par pays, genre et style musical.</p></div></div>
            <label class="entertainment-label" for="youtube-playlist-select">Playlist</label>
            <select id="youtube-playlist-select" class="entertainment-select"></select>
            <h4 id="youtube-playlist-title" class="youtube-playlist-title">Aucune playlist sélectionnée</h4>
            <div id="youtube-playlist-empty" class="youtube-playlist-empty">Sélectionnez une playlist pour afficher le lecteur.</div>
            <iframe id="youtube-playlist-frame" class="youtube-playlist-frame hidden" title="Lecteur de playlist YouTube" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
            <p class="multitask-note"><i class="fas fa-window-restore"></i> Pour écouter en multitâche, ouvrez la playlist dans un nouvel onglet. Brave est recommandé avec le mode image dans l’image lorsque disponible.</p>
            <a id="youtube-playlist-external" class="btn btn-primary hidden" target="_blank" rel="noopener noreferrer"><i class="fas fa-external-link-alt"></i> Ouvrir dans un nouvel onglet</a>
        </div>
        <div class="entertainment-panel games-panel">
            <div class="entertainment-panel-heading"><i class="fas fa-gamepad"></i><div><h3>Mini-jeux</h3><p>Une pause ludique, sur ordinateur ou téléphone.</p></div></div>
            <p class="entertainment-games-copy">Choisissez parmi 10 jeux : Morpion, Snake, Memory, Démineur, dames, course automobile, Puissance 4 et plus encore. Plusieurs proposent un mode deux joueurs sur le même appareil.</p>
            <a class="btn btn-primary" href="games.html?v=20261101-snake-swipe"><i class="fas fa-play"></i> Ouvrir les mini-jeux</a>
        </div>`;
    bindEntertainmentPlayers(data);
}

// Formulaire de contact dynamique
async function loadContact() {
    const res = await fetch('contact.json');
    const data = await res.json();
    const form = document.getElementById('dynamic-form');

    form.innerHTML = data.formulaire.map(f => {
        let inputHtml = '';
        if(f.type === 'select') {
            inputHtml = `<select id="${f.id}">${f.options.map(o => `<option value="${o}">${o}</option>`).join('')}</select>`;
        } else if(f.type === 'textarea') {
            inputHtml = `<textarea id="${f.id}" rows="4" placeholder="${f.placeholder}"></textarea>`;
        } else {
            inputHtml = `<input type="${f.type}" id="${f.id}" placeholder="${f.placeholder}">`;
        }
        return `<div class="form-group"><label>${f.label}</label>${inputHtml}</div>`;
    }).join('') + `<button type="submit" class="btn btn-whatsapp btn-submit">Envoyer sur WhatsApp <i class="fab fa-whatsapp"></i></button>`;
}

// Fonctions utilitaires (Onglets, Menu, Prefill)
function openTab(id, options = {}) {
    const target = document.getElementById(id);
    if (!target?.classList.contains('tab')) return;
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    target.classList.add('active');
    document.getElementById('nav-menu')?.classList.remove('active');
    if (!options.silent) {
        userSelectedTab = true;
        history.replaceState(null, '', `#${id}`);
    }
    window.scrollTo(0,0);
}

function toggleMenu() {
    const menu = document.getElementById('nav-menu');
    const burger = document.querySelector('.menu-burger');
    if (!menu) return;
    const open = !menu.classList.contains('active');
    menu.classList.toggle('active', open);
    burger?.setAttribute('aria-expanded', String(open));
    burger?.querySelector('i')?.classList.toggle('fa-bars', !open);
    burger?.querySelector('i')?.classList.toggle('fa-xmark', open);
}

function prefill(car) {
    openTab('contact');
    setTimeout(() => {
        const msgField = document.getElementById('message');
        if(msgField) {
            msgField.value = `Bonjour, je suis intéressé par la location de la ${car}.`;
            msgField.scrollIntoView();
        }
    }, 300);
}

function openBookingForFleet(fleetId, fleetName) {
    pendingBookingFleetId = fleetId;
    openTab('booking');
    const select = document.getElementById('booking-vehicle');
    if (select && fleetId && [...select.options].some(option => option.value === fleetId)) select.value = fleetId;
    const availability = document.getElementById('availability-vehicle');
    if (availability) availability.value = fleetId;

    updateBookingQuote();
    document.getElementById('booking-form')?.scrollIntoView({ behavior: 'smooth' });
}

function openBookingForVehicle(vehicleId, vehicleName) {
    pendingBookingFleetId = vehicleId;
    openTab('booking');
    const select = document.getElementById('booking-vehicle');
    if (select && vehicleId && [...select.options].some(option => option.value === vehicleId)) select.value = vehicleId;

    updateBookingQuote();
    document.getElementById('booking-form')?.scrollIntoView({ behavior: 'smooth' });
}

function publicBookingVehicleLabel(group) {
    const car = group?.vehicle || group || {};
    const name = group?.displayName || car.name || car.nom || 'Véhicule';
    const transmission = car.transmission || 'Transmission à confirmer';
    const uid = window.RentCarFleet?.formatVehicleUid?.(car) || `UID-${String(car.id || '').replace(/-/g, '').toUpperCase()}`;
    const price = Number(car.price_per_day || 0) > 0 ? `${formatMGA(car.price_per_day)} / jour` : (car.prix || 'Sur devis');
    return `${name} — ${uid} — ${transmission} — ${price}`;
}

function bookingVehicleRateForBand(group, bandValue) {
    const car = group?.vehicle || group || {};
    const priceKey = distanceBandConfig[bandValue]?.priceKey;
    const amount = bandValue === '0_30'
        ? Number(car.price_per_day || car.price_12h || 0)
        : Number(priceKey ? car[priceKey] || 0 : 0);
    return amount > 0 ? amount : 0;
}

function refreshBookingVehicleOptions(preferredId = '') {
    const select = document.getElementById('booking-vehicle');
    if (!select) return;
    const allGroups = window.bookingFleets || [];
    const bandValue = document.getElementById('booking-distance-band')?.value || '0_30';
    // Keep the whole fleet visible. Sort cars with a price for this band first;
    // quote-only cars remain selectable and changing bands never substitutes a car.
    const groups = [...allGroups].sort((a, b) => {
        const rateA = bookingVehicleRateForBand(a, bandValue);
        const rateB = bookingVehicleRateForBand(b, bandValue);
        if (rateA && rateB) return rateA - rateB;
        if (rateA) return -1;
        if (rateB) return 1;
        const nameA = a?.displayName || a?.vehicle?.name || a?.name || '';
        const nameB = b?.displayName || b?.vehicle?.name || b?.name || '';
        return String(nameA).localeCompare(String(nameB), 'fr') || String(a?.uid || a?.vehicle?.uid || a?.id || '').localeCompare(String(b?.uid || b?.vehicle?.uid || b?.id || ''), 'fr');
    });
    const wantedId = preferredId || select.value || pendingBookingFleetId;
    const startDate = document.getElementById('booking-start-date')?.value;
    const startTime = document.getElementById('booking-start-time')?.value;
    const endDate = document.getElementById('booking-end-date')?.value;
    const endTime = document.getElementById('booking-end-time')?.value;
    const start = startDate && startTime ? `${startDate}T${startTime}` : '';
    const end = endDate && endTime ? `${endDate}T${endTime}` : '';
    const hasValidPeriod = start && end && new Date(end) > new Date(start);
    select.innerHTML = `<option value="">Choisissez un véhicule</option>${groups.map(group => {
        const car = group?.vehicle || group || {};
        const name = group?.displayName || car.name || car.nom || 'Véhicule';
        const rate = bookingVehicleRateForBand(group, bandValue);
        const price = rate ? `${formatMGA(rate)} / jour` : 'Sans tarif pour ce palier — sur devis';
        const slot = hasValidPeriod && bookingAvailabilityLoaded ? bookingSlotAvailability(group.id, start, end) : null;
        const availability = slot ? (slot.available ? ' — Disponible aux dates choisies' : ' — Indisponible aux dates choisies') : '';
        const uid = window.RentCarFleet?.formatVehicleUid?.(car) || `UID-${String(car.id || '').replace(/-/g, '').toUpperCase()}`;
        const label = `${name} — ${uid} — ${price}${availability}`;
        return `<option value="${escapeFunHtml(group.id)}">${escapeFunHtml(label)}</option>`;
    }).join('')}`;
    if (allGroups.some(group => group.id === wantedId)) select.value = wantedId;
    else select.value = '';
    return { previousId: wantedId, selectedId: select.value };
}

function openLongTermQuote(vehicleName) {
    openTab('contact');
    setTimeout(() => {
        const message = document.getElementById('message');
        if (message) message.value = `Bonjour, je souhaite demander un devis pour une location longue durée${vehicleName ? ` de la ${vehicleName}` : ''}.`;
        document.getElementById('dynamic-form')?.scrollIntoView({ behavior: 'smooth' });
    }, 300);
}

async function shareVehicle(vehicleId, vehicleName) {
    const shareUrl = `${window.location.origin}${window.location.pathname}?vehicle=${encodeURIComponent(vehicleId)}#cars`;
    const shareData = {
        title: `${vehicleName} — Rent Car Service`,
        text: `Découvrez ${vehicleName} et demandez une réservation auprès de Rent Car Service.`,
        url: shareUrl,
    };
    try {
        if (navigator.share) {
            await navigator.share(shareData);
            return;
        }
        await navigator.clipboard.writeText(shareUrl);
        alert('Lien de la voiture copié. Vous pouvez maintenant le coller sur Facebook ou WhatsApp.');
    } catch (error) {
        if (error?.name !== 'AbortError') window.prompt('Copiez le lien de partage :', shareUrl);
    }
}

function sendWhatsApp(e) {
    e.preventDefault();
    const inputs = document.querySelectorAll('#dynamic-form input, #dynamic-form select, #dynamic-form textarea');
    let msg = "Bonjour, voici ma demande :%0A%0A";
    inputs.forEach(input => {
        const label = input.previousElementSibling ? input.previousElementSibling.innerText : "Champ";
        if(input.value) msg += `*${label}*: ${input.value}%0A`;
    });
    window.open(`https://wa.me/${siteConfig.footer.whatsapp}?text=${msg}`, '_blank');
}

let bookingVehicles = [];
let bookingReservations = [];
let bookingMaintenance = [];
let bookingCurrentReservations = [];
let bookingCurrentMaintenance = [];
let bookingAvailabilityLoaded = false;
let bookingAvailabilityUpdatedAt = null;
let pendingBookingFleetId = null;

function usePublicCarsAsBookingFallback() {
    bookingVehicles = (publicCars || []).flatMap(group => group.units || [group.vehicle || group]).filter(Boolean);
    window.bookingVehicles = bookingVehicles;
    window.bookingFleets = window.RentCarFleet ? window.RentCarFleet.individualFleetVehicles(bookingVehicles) : bookingVehicles.map(vehicle => ({ id: vehicle.id, uid: vehicle.uid, displayName: vehicle.name || vehicle.nom, vehicle, units: [vehicle], capacity: 1 }));
    refreshBookingVehicleOptions(pendingBookingFleetId);

    updateBookingQuote();
}

async function loadBookingData() {
    if (!window.rentCarSupabase) { usePublicCarsAsBookingFallback(); return; }
    const db = window.rentCarSupabase;
    let result;
    try {
        result = await Promise.all([
            db.from('public_fleet_vehicles').select('id,name,slug,description,price_per_day,transmission,fuel,seats,status,image_urls,make,model,price_12h,price_24h,driver_mode,driver_fee,extra_driver_fee,province_under_150_mode,province_under_150_price,province_over_150_mode,province_over_150_price,price_30_100_per_day,price_100_200_per_day,price_over_200_per_day,contract_start_date,contract_end_date,owner_phone,owner_whatsapp_enabled,uid,partner_daily_surcharge').eq('status','available').order('name'),
            db.from('public_fleet_busy_slots').select('vehicle_id,start_at,end_at,slot_type').limit(1000)
        ]);
    } catch (error) { console.warn('Supabase booking data unavailable:', error); usePublicCarsAsBookingFallback(); return; }
    const [{ data: vehicles, error: vehicleError }, { data: busySlots, error: busyError }] = result;
    if (vehicleError) { console.warn('Supabase booking data unavailable:', vehicleError.message); usePublicCarsAsBookingFallback(); return; }
    bookingVehicles = vehicles || []; window.bookingVehicles = bookingVehicles;
    if (!publicCars.length && bookingVehicles.length) {
        publicCars = window.RentCarFleet ? window.RentCarFleet.individualFleetVehicles(bookingVehicles) : bookingVehicles;
        const source = publicCars.map(group => group.vehicle || group);
        const transmissions = [...new Set(source.map(c => c.transmission).filter(Boolean))].sort();
        const seats = [...new Set(source.map(c => c.seats ?? c.places).filter(Boolean))].sort((a,b) => Number(a)-Number(b));
        document.getElementById('fleet-transmission') && (document.getElementById('fleet-transmission').innerHTML = '<option value="all">Toutes</option>' + transmissions.map(v => `<option value="${v}">${v}</option>`).join(''));
        document.getElementById('fleet-seats') && (document.getElementById('fleet-seats').innerHTML = '<option value="all">Toutes</option>' + seats.map(v => `<option value="${v}">${v} places</option>`).join(''));
    }
    window.bookingFleets = window.RentCarFleet ? window.RentCarFleet.individualFleetVehicles(bookingVehicles) : bookingVehicles.map(vehicle => ({id:vehicle.id,uid:vehicle.uid,displayName:vehicle.name,vehicle,units:[vehicle],capacity:1}));
    bookingReservations = (busySlots || []).filter(slot => slot.slot_type === 'pre_reserved' || slot.slot_type === 'reserved'); bookingMaintenance = (busySlots || []).filter(slot => slot.slot_type === 'maintenance');
    const now = new Date();
    if (busyError) {
        bookingAvailabilityLoaded = false;
        bookingCurrentReservations = [];
        bookingCurrentMaintenance = [];
    } else {
        const currentSlots = (busySlots || []).filter(slot => new Date(slot.start_at) <= now && new Date(slot.end_at) > now);
        bookingAvailabilityLoaded = true;
        bookingAvailabilityUpdatedAt = now;
        bookingCurrentReservations = currentSlots.filter(slot => slot.slot_type === 'pre_reserved' || slot.slot_type === 'reserved');
        bookingCurrentMaintenance = currentSlots.filter(slot => slot.slot_type === 'maintenance');
    }
    refreshBookingVehicleOptions(pendingBookingFleetId);
    const availabilityVehicle = document.getElementById('availability-vehicle');
    if (availabilityVehicle) availabilityVehicle.innerHTML = `<option value="all">Toutes les voitures</option>${window.bookingFleets.map(group => { const car = group.vehicle || group; return `<option value="${escapeFunHtml(group.id)}">${escapeFunHtml(group.displayName)} — ${escapeFunHtml(window.RentCarFleet?.formatVehicleUid?.(car) || car.uid || '')}</option>`; }).join('')}`;
     window.updateClientDriverLabel?.(); window.bookingSlotAvailability = bookingSlotAvailability; window.getBookingFleet = id => (window.bookingFleets || []).find(group => group.id === id); ['booking-start-date','booking-end-date','booking-start-time','booking-end-time'].forEach(id => document.getElementById(id)?.addEventListener('input', renderPublicCars)); updateBookingQuote(); renderLiveFleetButtons(); renderPublicCars();
}

function vehicleClientStatus(vehicleOrGroup) {
    if (!bookingAvailabilityLoaded) return 'unknown';
    const units = vehicleOrGroup?.units || [vehicleOrGroup];
    const activeUnits = units.filter(unit => unit && unit.status !== 'inactive' && unit.status !== 'contract_ended');
    if (activeUnits.some(unit => !bookingCurrentMaintenance.some(item => item.vehicle_id === unit.id))) {
        const free = activeUnits.some(unit => !bookingCurrentMaintenance.some(item => item.vehicle_id === unit.id) && !bookingCurrentReservations.some(item => item.vehicle_id === unit.id));
        if (free) return 'available';
    }
    if (activeUnits.some(unit => bookingCurrentReservations.some(item => item.vehicle_id === unit.id))) return 'reserved';
    if (activeUnits.some(unit => bookingCurrentMaintenance.some(item => item.vehicle_id === unit.id))) return 'maintenance';
    return 'unknown';
}

function renderLiveFleetButtons() {
    const target = document.getElementById('live-fleet-buttons');
    if (!target) return;
    if (!bookingAvailabilityLoaded) {
        target.innerHTML = '<p class="muted live-fleet-empty">Disponibilité momentanément indisponible.</p>';
        return;
    }
    const groups = (publicCars || []).map(item => item.units ? item : ({ id: item.id, displayName: item.name || item.nom || 'Véhicule', vehicle: item, units: [item], capacity: 1 }));
    const labels = { available: ['fleet-status-available', 'Disponible maintenant'], reserved: ['fleet-status-reserved', 'Réservée actuellement'], maintenance: ['fleet-status-maintenance', 'En maintenance'], unknown: ['fleet-status-unknown', 'Statut à confirmer'] };
    target.innerHTML = groups.map(group => {
        const car = group.vehicle || group;
        const [className, label] = labels[vehicleClientStatus(group)] || labels.unknown;
        return `<button type="button" class="fleet-status-button ${className}" onclick="openBookingForFleet('${group.id}','${String(group.displayName || car.name || '').replace(/'/g, "\\'")}')"><strong>${group.displayName || car.name || 'Véhicule'}</strong><small>${escapeFunHtml(window.RentCarFleet?.formatVehicleUid?.(car) || `UID-${String(car.id || '').replace(/-/g, '').toUpperCase()}`)}</small><span>${label}</span></button>`;
    }).join('') || '<p class="muted live-fleet-empty">Aucun véhicule actif pour le moment.</p>';
    const updated = document.getElementById('live-fleet-updated');
    if (updated && bookingAvailabilityUpdatedAt) updated.textContent = `Statut vérifié à ${bookingAvailabilityUpdatedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
}

function bookingSlotAvailability(fleetId, start, end) {
    const group = (window.bookingFleets || []).find(item => item.id === fleetId);
    if (!group || !window.RentCarFleet) return null;
    const result = window.RentCarFleet.countAvailability(group, start, end, bookingReservations, bookingMaintenance);
    return { ...result, available: result.availableCount > 0 };
}

function overlaps(start, end, item) {
    return new Date(item.start_at) < new Date(end) && new Date(item.end_at) > new Date(start);
}

function getVehicleAvailability(vehicleId, start, end) {
    if (!start || !end) return 'unknown';
    if (bookingMaintenance.some(item => item.vehicle_id === vehicleId && overlaps(start, end, item))) return 'maintenance';
    const reservation = bookingReservations.find(item => item.vehicle_id === vehicleId && overlaps(start, end, item));
    return reservation ? reservation.status : 'available';
}

function formatAvailabilityDate(value) {
    return new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function availabilityConflict(vehicleId, start, end) {
    const blocks = bookingReservations.filter(item => item.vehicle_id === vehicleId && overlaps(start, end, item)).sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
    const maintenance = bookingMaintenance.filter(item => item.vehicle_id === vehicleId && overlaps(start, end, item)).map(item => ({ ...item, status: 'maintenance' }));
    return [...blocks, ...maintenance].sort((a, b) => new Date(a.start_at) - new Date(b.start_at))[0] || null;
}

function availabilityExplanation(vehicle, start, end) {
    const conflict = availabilityConflict(vehicle.id, start, end);
    if (!conflict) return '';
    const conflictStart = new Date(conflict.start_at), conflictEnd = new Date(conflict.end_at), requestedStart = new Date(start);
    const kind = conflict.status === 'maintenance' ? 'indisponible pour maintenance' : 'réservée';
    let firstFree;
    const requestedEnd = new Date(end);
    if (conflictStart > requestedStart && conflictEnd < requestedEnd) firstFree = `au milieu de la période, à partir du ${formatAvailabilityDate(conflictEnd)}`;
    else if (conflictStart > requestedStart) firstFree = `avant cette période, jusqu’au ${formatAvailabilityDate(conflictStart)}`;
    else firstFree = `après cette période, à partir du ${formatAvailabilityDate(conflictEnd)}`;
    return `<p class="availability-detail"><strong>${vehicle.name} est ${kind} du ${formatAvailabilityDate(conflict.start_at)} au ${formatAvailabilityDate(conflict.end_at)}.</strong><br>Première date disponible : ${firstFree}.</p>`;
}

function availabilityLabel(status) {
    return { available: 'Disponible', pre_reserved: 'Pré-réservée', reserved: 'Réservée', maintenance: 'En maintenance', unknown: 'Dates à choisir' }[status] || status;
}

const distanceBandConfig = {
    '0_30': { label: 'Tana -> 30 km', minDays: 1, minHours: 12, priceKey: null },
    '30_100': { label: 'Tana -> 100 km', minDays: 2, minHours: 48, priceKey: 'price_30_100_per_day' },
    '100_200': { label: 'Tana -> 200 km', minDays: 3, minHours: 72, priceKey: 'price_100_200_per_day' },
    'over_200': { label: 'Tana -> +200 km', minDays: 4, minHours: 96, priceKey: 'price_over_200_per_day' }
};
async function loadDistanceBandSettings() {
    if (!window.rentCarSupabase) return;
    const { data, error } = await window.rentCarSupabase.from('distance_band_settings').select('distance_band,minimum_days');
    if (error || !Array.isArray(data)) return;
    data.forEach(row => {
        const value = Number(row.minimum_days);
        if (Number.isInteger(value) && value >= 1 && distanceBandConfig[row.distance_band]) {
            distanceBandConfig[row.distance_band].minDays = value;
            if (row.distance_band !== '0_30') distanceBandConfig[row.distance_band].minHours = value * 24;
        }
    });
    document.querySelectorAll('#booking-vehicle').forEach(select => {
        const vehicle = (window.bookingFleets || []).find(item => item.id === select.value)?.vehicle ||
            (window.bookingVehicles || []).find(item => item.id === select.value);
        if (vehicle) updateBookingDistanceOptionLabels(vehicle);
    });
    if (typeof updateBookingQuote === 'function') updateBookingQuote();
}
function distanceBandLabel(band) { return distanceBandConfig[band]?.label || 'zone d’utilisation autour de Tana'; }
function normalizeDistanceVehicleText(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function usesCumulativePkLabels(vehicle) {
    if (!vehicle) return false;
    const model = normalizeDistanceVehicleText(`${vehicle.make || ''} ${vehicle.model || ''} ${vehicle.name || ''} ${vehicle.nom || ''}`);
    const transmission = normalizeDistanceVehicleText(`${vehicle.transmission || ''} ${vehicle.name || ''} ${vehicle.nom || ''}`);
    return (/\bi30\b/.test(model) || /\bpride\b/.test(model)) && /\bmanuel(?:le)?\b/.test(transmission);
}
const cumulativePkBandLabels = {
    '0_30': 'Tana -> 30 km',
    '30_100': 'Tana -> 100 km',
    '100_200': 'Tana -> 200 km',
    'over_200': 'Tana -> +200 km'
};
function customerDistanceBandLabel(vehicle, band) {
    return cumulativePkBandLabels[band] || distanceBandLabel(band);
}
function formatBookingRate(value) {
    const amount = Number(value || 0);
    return amount > 0 ? `${amount.toLocaleString('fr-FR').replace(/[\s\u00a0\u202f]/g, '.')} Ar` : 'Sur devis';
}
function formatBookingDailyRate(value) {
    const formatted = formatBookingRate(value);
    return formatted === 'Sur devis' ? formatted : `${formatted}/jour`;
}
function updateBookingDistanceOptionLabels(vehicle) {
    const select = document.getElementById('booking-distance-band');
    if (!select || !vehicle) return;
    const labels = {
        '0_30': usesCumulativePkLabels(vehicle)
            ? `${cumulativePkBandLabels['0_30']} — 12 h : ${formatBookingRate(vehicle.price_12h || vehicle.price_per_day)} · 24 h : ${formatBookingRate(vehicle.price_24h)}`
            : `${cumulativePkBandLabels['0_30']} — ${formatBookingDailyRate(vehicle.price_per_day || vehicle.price_12h)}`,
        '30_100': `${cumulativePkBandLabels['30_100']} — ${formatBookingDailyRate(vehicle.price_30_100_per_day)}`,
        '100_200': `${cumulativePkBandLabels['100_200']} — ${formatBookingDailyRate(vehicle.price_100_200_per_day)}`,
        'over_200': `${cumulativePkBandLabels.over_200} — ${formatBookingDailyRate(vehicle.price_over_200_per_day)}`
    };
    Array.from(select.options || []).forEach(option => {
        if (labels[option.value]) option.textContent = labels[option.value];
    });
}
function renderBookingDistancePrices(vehicle) {
    const panel = document.getElementById('booking-distance-prices');
    if (!panel) return;
    if (!vehicle) { panel.innerHTML = ''; panel.hidden = true; return; }
    updateBookingDistanceOptionLabels(vehicle);
    const selectedBand = document.getElementById('booking-distance-band')?.value || '0_30';
    const rate12 = Number(vehicle.price_12h || vehicle.price_per_day || 0);
    const rate24 = Number(vehicle.price_24h || 0);
    const cumulative = usesCumulativePkLabels(vehicle);
    const rows = Object.entries(distanceBandConfig).map(([key, band]) => {
        let pricing;
        if (key === '0_30') {
            const dailyRate = vehicle.price_per_day || rate12;
            pricing = cumulative
                ? `<span><strong>${formatBookingRate(rate12)} / 12 h</strong></span><small>Formule 24 h : ${formatBookingRate(rate24)}</small>`
                : `<span><strong>${formatBookingDailyRate(dailyRate)}</strong></span>${rate24 > 0 && rate24 !== Number(dailyRate) ? `<small>Formule 24 h : ${formatBookingRate(rate24)}</small>` : ''}`;
        } else {
            pricing = `<span><strong>${formatBookingDailyRate(vehicle[band.priceKey])}</strong></span>`;
        }
        const minimum = key === '0_30' ? 'Formules 12 h ou 24 h' : 'Tarif journalier — durée flexible';
        const title = cumulativePkBandLabels[key];
        return `<li class="booking-distance-price${key === selectedBand ? ' is-selected' : ''}"${key === selectedBand ? ' aria-current="true"' : ''}><div class="booking-distance-price-head"><strong>${title}</strong>${key === selectedBand ? '<span class="booking-distance-selected">Palier choisi</span>' : ''}</div><div class="booking-distance-price-values">${pricing}</div><small>${minimum}</small></li>`;
    }).join('');
    panel.hidden = false;
    panel.innerHTML = `<div class="booking-distance-prices-title"><strong>Tarifs de ${escapeFunHtml(vehicle.name || vehicle.nom || 'la voiture choisie')}</strong><span>Choisissez un palier pour voir le prix correspondant.</span></div><ul class="booking-distance-price-list">${rows}</ul><small class="booking-distance-price-note">Prix de location hors options et autres frais éventuels. Le palier sélectionné est encadré.</small>`;
}
const DEFAULT_PUBLIC_BOOKING_START_MIN_DATE = '2027-01-15';
let PUBLIC_BOOKING_START_MIN_DATE = DEFAULT_PUBLIC_BOOKING_START_MIN_DATE;
let PUBLIC_BOOKING_START_MAX_DATE = '';
let PUBLIC_BOOKING_START_MIN_LABEL = '15 janvier 2027';
let PUBLIC_BOOKING_START_MAX_LABEL = '';
function isIsoCalendarDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function formatBookingDateLimit(value) {
    return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00.000Z`));
}
function bookingDepartureDateLimitMessage() {
    if (PUBLIC_BOOKING_START_MAX_DATE) return `Les départs doivent être compris entre le ${PUBLIC_BOOKING_START_MIN_LABEL} et le ${PUBLIC_BOOKING_START_MAX_LABEL}, dates incluses.`;
    return `Les départs sont acceptés à partir du ${PUBLIC_BOOKING_START_MIN_LABEL}.`;
}
function applyBookingDepartureDateLimits(root = document) {
    const booking = siteConfig.booking || {};
    PUBLIC_BOOKING_START_MIN_DATE = isIsoCalendarDate(booking.departure_start_min) ? booking.departure_start_min : DEFAULT_PUBLIC_BOOKING_START_MIN_DATE;
    PUBLIC_BOOKING_START_MAX_DATE = isIsoCalendarDate(booking.departure_start_max) ? booking.departure_start_max : '';
    PUBLIC_BOOKING_START_MIN_LABEL = formatBookingDateLimit(PUBLIC_BOOKING_START_MIN_DATE);
    PUBLIC_BOOKING_START_MAX_LABEL = PUBLIC_BOOKING_START_MAX_DATE ? formatBookingDateLimit(PUBLIC_BOOKING_START_MAX_DATE) : '';
    root.querySelectorAll('#booking-start-date, [data-period-start-date]').forEach(input => {
        input.min = PUBLIC_BOOKING_START_MIN_DATE;
        if (PUBLIC_BOOKING_START_MAX_DATE) input.max = PUBLIC_BOOKING_START_MAX_DATE;
        else input.removeAttribute('max');
    });
    const guidance = document.getElementById('booking-time-guidance');
    if (guidance) guidance.textContent = `${bookingDepartureDateLimitMessage()} La date de retour peut dépasser la dernière date de départ autorisée. La demande reste soumise à la disponibilité réelle du véhicule et du créneau choisi.`;
}
function bookingDepartureDateWindowError() {
    return `${bookingDepartureDateLimitMessage()} Corrigez toutes les périodes concernées.`;
}
function findBookingStartOutsideDateWindow(segments) {
    return segments.find(period => {
        const startDate = period.start.slice(0, 10);
        return startDate < PUBLIC_BOOKING_START_MIN_DATE || (PUBLIC_BOOKING_START_MAX_DATE && startDate > PUBLIC_BOOKING_START_MAX_DATE);
    }) || null;
}
function getBookingSegments() {
    const startDate = document.getElementById('booking-start-date')?.value;
    const startTime = document.getElementById('booking-start-time')?.value || '07:00';
    const endDate = document.getElementById('booking-end-date')?.value;
    const endTime = document.getElementById('booking-end-time')?.value || '18:00';
    const segments = [];
    if (startDate && endDate) segments.push({ start: `${startDate}T${startTime}`, end: `${endDate}T${endTime}` });
    if (document.getElementById('booking-multi-period-enabled')?.checked) {
        document.querySelectorAll('.booking-extra-period').forEach(row => {
            const sd = row.querySelector('[data-period-start-date]')?.value;
            const st = row.querySelector('[data-period-start-time]')?.value || '07:00';
            const ed = row.querySelector('[data-period-end-date]')?.value;
            const et = row.querySelector('[data-period-end-time]')?.value || '18:00';
            if (sd && ed) segments.push({ start: `${sd}T${st}`, end: `${ed}T${et}` });
        });
    }
    return segments;
}
function renderBookingPeriodRows() {
    const enabled = document.getElementById('booking-multi-period-enabled')?.checked;
    const container = document.getElementById('booking-extra-periods');
    const add = document.getElementById('booking-add-period');
    if (!container || !add) return;
    container.classList.toggle('hidden', !enabled);
    add.classList.toggle('hidden', !enabled);
    if (!enabled) { container.innerHTML = ''; updateBookingQuote(); return; }
    if (!container.children.length) addBookingPeriod();
    updateBookingQuote();
}
function addBookingPeriod() {
    const container = document.getElementById('booking-extra-periods');
    if (!container || container.children.length >= 19) return;
    const index = container.children.length + 2;
    const row = document.createElement('div');
    row.className = 'booking-extra-period';
    row.dataset.periodIndex = String(index);
    row.innerHTML = `<div class="booking-extra-period-title"><strong>Période ${index}</strong><button type="button" class="btn btn-link booking-remove-period">Supprimer</button></div><div class="date-range"><label>Date de départ<input data-period-start-date type="date" required></label><label>Heure de départ<select data-period-start-time><option value="07:00">07h00</option><option value="19:00">19h00</option></select></label><label>Date de retour<input data-period-end-date type="date" required></label><label>Heure de retour<select data-period-end-time><option value="18:00">18h00</option><option value="06:00">06h00</option></select></label></div>`;
    container.appendChild(row);
    applyBookingDepartureDateLimits(row);
    row.querySelectorAll('input,select').forEach(el => el.addEventListener('input', updateBookingQuote));
    row.querySelector('.booking-remove-period')?.addEventListener('click', () => { row.remove(); [...container.children].forEach((item, i) => item.querySelector('strong').textContent = `Période ${i + 2}`); updateBookingQuote(); });
}
function getBookingQuotes(vehicle) {
    if (!vehicle) return { segments: [], total: 0, requiresQuote: false, quoteReason: '' };
    const rentalType = document.getElementById('booking-rental-type')?.value;
    const rawSegments = getBookingSegments();
    const segments = rawSegments.map(period => ({ ...period, quote: calculateBookingQuote(vehicle, period.start, period.end, rentalType) }));
    const invalid = segments.find(item => !(new Date(item.end) > new Date(item.start)));
    if (invalid) return { segments, total: 0, invalid: true, requiresQuote: false, quoteReason: '' };
    const requiresQuote = segments.some(item => item.quote.requiresQuote);
    const options = segments.length
        ? Number(segments[0].quote.delivery || 0) + Number(segments[0].quote.recovery || 0) + segments.reduce((sum, item) => sum + Number(item.quote.chauffeur || 0), 0)
        : 0;
    const rental = segments.reduce((sum, item) => sum + Number(item.quote.rentalAmount || 0), 0);
    return { segments, rental, options, total: rental + options, requiresQuote, quoteReason: segments.find(item => item.quote.quoteReason)?.quoteReason || '' };
}
function formatBookingPeriod(period) {
    const start = new Date(period.start), end = new Date(period.end);
    return `${start.toLocaleDateString('fr-FR')} ${start.toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'})} → ${end.toLocaleDateString('fr-FR')} ${end.toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'})}`;
}
function calculateBookingQuote(vehicle, start, end, rentalType) {
    const hours = (new Date(end) - new Date(start)) / 3600000;
    const dailySurcharge = Math.max(0, Number(vehicle.partner_daily_surcharge || 0));
    const clientRate12 = Number(vehicle.price_12h || vehicle.price_per_day || 0);
    const clientRate24 = Number(vehicle.price_24h || 0);
    const rate12 = Math.max(0, clientRate12 - dailySurcharge);
    const hasRate24 = clientRate24 > 0;
    const rate24 = hasRate24 ? Math.max(0, clientRate24 - dailySurcharge) : 0;
    const billedHours = Math.max(1, Math.ceil(hours));
    const days = Math.max(1, Math.ceil(hours / 24));
    const distanceBand = document.getElementById('booking-distance-band')?.value || '0_30';
    const band = distanceBandConfig[distanceBand] || distanceBandConfig['0_30'];
    let baseRentalAmount = 0;
    let rentalBeforeAutoDiscount = 0;
    let automaticDiscount = 0;
    let requiresQuote = false;
    let quoteReason = '';
    if (distanceBand === '0_30') {
        if (billedHours <= 12) baseRentalAmount = rate12;
        else if (!hasRate24) { requiresQuote = true; quoteReason = 'Tarif 24 heures non renseigné'; }
        else if (billedHours <= 24) baseRentalAmount = rate24;
        else if (billedHours <= 36) baseRentalAmount = rate24 + rate12;
        else if (billedHours <= 48) baseRentalAmount = rate24 * 2;
        else {
            rentalBeforeAutoDiscount = rate12 * days;
            baseRentalAmount = rentalBeforeAutoDiscount;
            const discountRate = days >= 10 ? 0.10 : days >= 5 ? 0.03 : 0;
            baseRentalAmount = Math.round(baseRentalAmount * (1 - discountRate));
            automaticDiscount = Math.max(0, rentalBeforeAutoDiscount - baseRentalAmount);
        }
    } else {
        const bandRate = Math.max(0, Number(vehicle[band.priceKey] || 0) - dailySurcharge);
        if (bandRate <= 0) { requiresQuote = true; quoteReason = 'Tarif de ce palier non renseigné'; }
        else baseRentalAmount = bandRate * days;
    }
    const delivery = document.getElementById('booking-delivery')?.checked ? 20000 : 0;
    const recovery = document.getElementById('booking-recovery')?.checked ? 20000 : 0;
    const extraDriverRequested = Boolean(document.getElementById('booking-driver')?.checked);
    const driverRate = Number(vehicle.driver_mode === 'with_driver' ? (vehicle.extra_driver_fee || 0) : (vehicle.driver_fee || 30000));
    const chauffeur = extraDriverRequested ? driverRate * days : 0;
    const bandRate = Number(vehicle[band.priceKey] || 0);
    if (requiresQuote) return { hours, billedHours, days, rate12: clientRate12, rate24: clientRate24, rentalAmount: 0, delivery: 0, recovery: 0, chauffeur: 0, distanceBand, band, bandRate, requiresQuote, quoteReason, total: 0 };
    if (!rentalBeforeAutoDiscount) rentalBeforeAutoDiscount = baseRentalAmount;
    const partnerSurcharge = dailySurcharge * days;
    const rentalAmount = baseRentalAmount + partnerSurcharge;
    const promoBaseTotal = dailySurcharge > 0 ? rentalBeforeAutoDiscount : rentalBeforeAutoDiscount + delivery + recovery + chauffeur;
    return { hours, billedHours, days, rate12: clientRate12, rate24: clientRate24, rentalAmount, rentalBaseAmount: baseRentalAmount, rentalBeforeAutoDiscount, automaticDiscount, partnerSurcharge, promoBaseTotal, delivery, recovery, chauffeur, distanceBand, band, bandRate, requiresQuote, quoteReason, total: rentalAmount + delivery + recovery + chauffeur };
}
function updateBookingQuote() {
    const selectedGroup = (window.bookingFleets || []).find(item => item.id === document.getElementById('booking-vehicle')?.value);
    const vehicle = selectedGroup?.vehicle || bookingVehicles.find(item => item.id === document.getElementById('booking-vehicle')?.value);
    const quote = document.getElementById('booking-quote');
    const mini = document.getElementById('booking-quote-mini');
    const submit = document.getElementById('booking-submit-button');
    const driverOptionLabel = document.getElementById('booking-driver-label');
    if (driverOptionLabel) {
        const driverRate = vehicle ? Number(vehicle.driver_mode === 'with_driver' ? (vehicle.extra_driver_fee || 0) : (vehicle.driver_fee || 30000)) : 30000;
        driverOptionLabel.textContent = vehicle?.driver_mode === 'with_driver' ? `Ajouter un chauffeur supplémentaire${driverRate ? ` — ${formatMGA(driverRate)} / jour` : ' — sur devis'}` : `Ajouter un chauffeur — ${formatMGA(driverRate)} / jour`;
    }
    renderBookingDistancePrices(vehicle);
    const aggregate = getBookingQuotes(vehicle);
    const outsideDateWindow = findBookingStartOutsideDateWindow(aggregate.segments);
    if (outsideDateWindow) {
        const message = bookingDepartureDateWindowError();
        if (quote) quote.textContent = message;
        if (mini) mini.innerHTML = `<strong>Date de départ hors période</strong><span>${escapePublicHtml(message)}</span>`;
        return;
    }
    if (!vehicle || !aggregate.segments.length || aggregate.invalid) {
        if (quote) quote.textContent = '';
        if (mini) mini.innerHTML = '<strong>Récapitulatif du prix</strong><span>Sélectionnez le véhicule et des périodes valides.</span>';
        if (submit) submit.innerHTML = '<i class="fas fa-paper-plane"></i> Confirmer et soumettre la demande';
        return;
    }
    const durationDays = aggregate.segments.reduce((sum, item) => sum + Number(item.quote.days || 0), 0);
    if (aggregate.requiresQuote) {
        if (quote) quote.textContent = `${aggregate.quoteReason}. La demande sera transmise à Rent Car Service pour établir le prix.`;
        if (mini) mini.innerHTML = `<strong>Demande de devis</strong><span>${durationDays} jour(s) estimé(s) · ${aggregate.segments.length} période(s) sélectionnée(s).</span>`;
        if (submit) submit.innerHTML = '<i class="fas fa-file-invoice"></i> Demander un devis';
        return;
    }
    const promoState = promoEligibility(aggregate.segments[0].quote, durationDays), promoDiscount = promoState.discount, finalTotal = Math.max(0, aggregate.total - promoDiscount);
    const deposit = Number(document.getElementById('booking-deposit')?.value || 0);
    const periods = aggregate.segments.map((item, i) => `${i + 1}. ${formatBookingPeriod(item)}`).join(' · ');
    const promoNote = promoState.appliedPromoDiscount ? ` Code promo ${activePromo.code} appliqué : ${formatMGA(promoState.appliedPromoDiscount)}, en remplacement de la remise automatique de ${formatMGA(promoState.automaticDiscount)}.` : activePromo && promoState.automaticDiscount ? ` Code promo non appliqué : la remise automatique de ${formatMGA(promoState.automaticDiscount)} est plus avantageuse.` : '';
    if (quote) quote.textContent = `${periods} — location ${formatMGA(aggregate.rental)} + options ${formatMGA(aggregate.options)} = ${formatMGA(aggregate.total)}.${promoNote} Total final : ${formatMGA(finalTotal)}. Acompte : ${formatMGA(deposit)}. Reste : ${formatMGA(Math.max(0, finalTotal - deposit))}.`;
    if (mini) mini.innerHTML = `<strong>Total estimatif : ${formatMGA(finalTotal)}</strong><span>${durationDays} jour(s) estimé(s) · ${aggregate.segments.length} période(s) · ${periods}</span>`;
    const balanceNote = document.getElementById('booking-balance-note'); if (balanceNote) balanceNote.textContent = `Reste à payer au moment de récupérer la voiture : ${formatMGA(Math.max(0, finalTotal - deposit))}.`;
    if (submit) submit.innerHTML = '<i class="fas fa-paper-plane"></i> Confirmer et soumettre la demande';
}
function checkAvailability() {
    const start = document.getElementById('availability-start').value;
    const end = document.getElementById('availability-end').value;
    const list = document.getElementById('availability-list');
    if (!start || !end || new Date(end) <= new Date(start)) {
        list.innerHTML = '<p class="booking-error">Veuillez choisir une période valide.</p>';
        return;
    }
    const selectedVehicle = document.getElementById('availability-vehicle')?.value || 'all';
    const displayedVehicles = bookingVehicles.filter(vehicle => selectedVehicle === 'all' || vehicle.id === selectedVehicle);
    list.innerHTML = displayedVehicles.map(vehicle => {
        const rawStatus = getVehicleAvailability(vehicle.id, `${start}T00:00:00`, `${end}T23:59:59`);
        const status = rawStatus === 'available' ? 'available' : 'reserved';
        return `<div class="availability-row"><div><strong>${vehicle.name}</strong><small>${formatMGA(vehicle.price_per_day)} / jour</small>${status === 'reserved' ? availabilityExplanation(vehicle, `${start}T00:00:00`, `${end}T23:59:59`) : ''}</div><span class="availability-badge ${status}">${status === 'available' ? 'Disponible' : 'Réservé'}</span></div>`;
    }).join('') || '<p class="muted">Aucun véhicule actif pour le moment.</p>';
    const alternatives = bookingVehicles.filter(vehicle => vehicle.id !== selectedVehicle && getVehicleAvailability(vehicle.id, `${start}T00:00:00`, `${end}T23:59:59`) === 'available');
    if (selectedVehicle !== 'all' && alternatives.length) list.innerHTML += `<p class="availability-alternatives"><strong>Vous pouvez choisir une autre voiture disponible :</strong> ${alternatives.map(vehicle => vehicle.name).join(', ')}.</p>`;
}

async function submitReservation(event) {
    event.preventDefault();
    const result = document.getElementById('booking-result');
    if (!bookingOnlineOpen) { result.className = 'booking-result booking-error'; result.textContent = 'Les réservations en ligne sont temporairement fermées. Contactez-nous sur WhatsApp pour votre demande.'; return; }
    const vehicle = bookingVehicles.find(item => item.id === document.getElementById('booking-vehicle').value);
    const aggregate = getBookingQuotes(vehicle);
    if (!vehicle || !aggregate.segments.length || aggregate.invalid) { result.className = 'booking-result booking-error'; result.textContent = 'Vérifiez le véhicule et toutes les périodes choisies.'; return; }
    const outsideDateWindow = findBookingStartOutsideDateWindow(aggregate.segments);
    if (outsideDateWindow) { result.className = 'booking-result booking-error'; result.textContent = bookingDepartureDateWindowError(); return; }
    for (const item of aggregate.segments) {
        if (getVehicleAvailability(vehicle.id, item.start, item.end) !== 'available') { result.className = 'booking-result booking-error'; result.textContent = `Le véhicule est indisponible sur la période ${formatBookingPeriod(item)}.`; return; }
    }
    if (document.getElementById('booking-promo')?.value.trim()) {
        const promoValidation = await validatePromoCode();
        if (!promoValidation.valid) { result.className = 'booking-result booking-error'; result.textContent = promoValidation.message; return; }
    }
    const deposit = Math.max(0, Number(document.getElementById('booking-deposit').value || 0));
    const durationDays = aggregate.segments.reduce((sum, item) => sum + Number(item.quote.days || 0), 0);
    const promoState = promoEligibility(aggregate.segments[0].quote, durationDays), promoDiscount = promoState.discount;
    const totalAmount = Math.max(0, aggregate.total - promoDiscount);
    if (deposit > totalAmount) { result.className = 'booking-result booking-error'; result.textContent = 'L’acompte ne peut pas dépasser le montant total.'; return; }
    const paymentMethod = document.getElementById('booking-payment-method').value || null;
    if (deposit > 0 && !paymentMethod) { result.className = 'booking-result booking-error'; result.textContent = 'Sélectionnez le mode de paiement de l’acompte.'; return; }
    if (!document.getElementById('booking-terms-consent')?.checked) { result.className = 'booking-result booking-error'; result.textContent = 'Lisez et acceptez les conditions de location avant d’envoyer la réservation.'; return; }
    const first = aggregate.segments[0].quote;
    const signatureData = window.getBookingClientSignature?.() || '';
    const basePayload = {
        vehicle_id: vehicle.id, customer_name: document.getElementById('booking-name').value.trim(), customer_phone: document.getElementById('booking-phone').value.trim(), customer_email: document.getElementById('booking-email').value.trim() || null, customer_address: document.getElementById('booking-address').value.trim(), customer_license: document.getElementById('booking-license').value.trim(), license_acquired_place: document.getElementById('booking-license-place').value.trim(), license_acquired_at: document.getElementById('booking-license-date').value || null, customer_cin: document.getElementById('booking-cin').value.trim(), cin_is_duplicate: document.getElementById('booking-cin-type').value === 'true', cin_acquired_place: document.getElementById('booking-cin-place').value.trim(), cin_acquired_at: document.getElementById('booking-cin-date').value || null,
        with_driver: vehicle.driver_mode === 'with_driver' || document.getElementById('booking-driver').checked, extra_driver_requested: Boolean(document.getElementById('booking-driver').checked), rental_type: document.getElementById('booking-rental-type').value, rate_12h: first.rate12, rate_24h: first.rate24, daily_rate: first.rate12, trip_from: document.getElementById('booking-trip-from').value.trim(), trip_to: document.getElementById('booking-trip-to').value.trim(), province_zone: first.provinceZone, delivery_fee: first.delivery, recovery_fee: first.recovery, chauffeur_fee: first.chauffeur, extra_fees: first.delivery + first.recovery, total_amount: totalAmount, promo_code: document.getElementById('booking-promo')?.value.trim().toUpperCase() || null, promo_discount: promoDiscount, deposit_amount: deposit, payment_method: paymentMethod, mobile_reference: document.getElementById('booking-mobile-reference').value.trim() || null, mobile_number: document.getElementById('booking-mobile-number').value.trim() || null, notes: document.getElementById('booking-notes').value.trim() || null, distance_band: document.getElementById('booking-distance-band').value || '0_30', distance_km: null, delivery_requested: Boolean(document.getElementById('booking-delivery').checked), recovery_requested: Boolean(document.getElementById('booking-recovery').checked), quote_requested: Boolean(aggregate.requiresQuote), quote_reason: aggregate.quoteReason || null, terms_accepted_at: new Date().toISOString()
    };
    const segments = aggregate.segments.map((item, index) => ({ start_at: new Date(item.start).toISOString(), end_at: new Date(item.end).toISOString(), total_amount: Math.max(0, Number(item.quote.rentalAmount || 0) + Number(item.quote.chauffeur || 0) + (index === 0 ? Number(item.quote.delivery || 0) + Number(item.quote.recovery || 0) - promoDiscount : 0)) }));
    const rpcName = segments.length > 1 ? 'create_public_multi_period_reservation' : 'create_public_distance_reservation';
    const rpcPayload = segments.length > 1 ? { ...basePayload, segments } : { ...basePayload, start_at: segments[0].start_at, end_at: segments[0].end_at };
    const { data: created, error } = await window.rentCarSupabase.rpc(rpcName, { p_payload: rpcPayload });
    if (error) { result.className = 'booking-result booking-error'; result.textContent = /code|promo|promotion|réservation en cours|déjà associé|départ en ligne/i.test(error.message || '') ? error.message : 'Impossible d’enregistrer la demande. Vérifiez les disponibilités ou contactez-nous par WhatsApp.'; console.error(error); return; }
    const data = Array.isArray(created) ? created[0] : created;
    const reservationId = data?.id || data?.reservation_ids?.[0];
    const reference = data?.reference || data?.group_reference;
    if (!reservationId || !reference) { result.className = 'booking-result booking-error'; result.textContent = 'La réservation n’a pas pu être confirmée. Contactez-nous par WhatsApp.'; return; }
    let signatureSaveFailed = false;
    if (signatureData && segments.length === 1) {
        const { data: signatureSaved, error: signatureError } = await window.rentCarSupabase.rpc('save_public_reservation_signature', { p_reservation_id: reservationId, p_reference: reference, p_phone: basePayload.customer_phone, p_signature_data: signatureData });
        signatureSaveFailed = Boolean(signatureError || signatureSaved !== true); if (signatureError) console.error('Client signature was not stored:', signatureError);
    }
    result.className = 'booking-result booking-success'; result.textContent = `${deposit > 0 ? `Réservation groupée ${reference} enregistrée.` : `Demande groupée ${reference} enregistrée.`} ${segments.length > 1 ? `${segments.length} périodes ont été enregistrées.` : ''} La demande sera confirmée après validation.${signatureSaveFailed ? ' Votre signature pourra être ajoutée plus tard.' : ''}`;
    document.getElementById('booking-form').reset(); activePromo = null; document.getElementById('booking-extra-periods').innerHTML = ''; document.getElementById('booking-extra-periods').classList.add('hidden'); document.getElementById('booking-add-period').classList.add('hidden'); window.clearBookingClientSignature?.(); await loadBookingData();
}
async function verifyInvoiceOtp(event, credentials) {
    event?.preventDefault?.();
    const result = document.getElementById('invoice-access-result');
    window.resetClientDocumentSignature?.();
    document.getElementById('invoice-client-signature-panel')?.classList.add('hidden');
    document.getElementById('invoice-print-button')?.classList.add('hidden');
    const reference = String(credentials?.reference ?? document.getElementById('invoice-reference').value).trim();
    const phone = String(credentials?.phone ?? document.getElementById('invoice-phone').value).trim();
    const otp = String(credentials?.otp ?? document.getElementById('invoice-otp').value).trim();
    result.className = 'booking-result';
    result.textContent = 'Vérification du code et préparation de la facture…';
    const { data: packageData, error } = await window.rentCarSupabase.functions.invoke('get-invoice-contract-package', { body: { reference, phone, otp } });
    document.getElementById('invoice-otp').value = '';
    const reservation = packageData?.invoice?.reservation;
    if (error || !reservation) { globalThis.document.getElementById('invoice-access-form').classList.remove('hidden'); result.className = 'booking-result booking-error'; result.textContent = 'Référence, téléphone ou code OTP incorrect. La facture et le contrat sont accessibles après validation de l’acompte.'; return; }
    const groupedReservations = Array.isArray(packageData.invoice.reservations) && packageData.invoice.reservations.length ? packageData.invoice.reservations : [reservation];
    const data = { ...reservation, vehicles: packageData.invoice.vehicle || {} };
    data.total_amount = groupedReservations.reduce((sum, item) => sum + Number(item.total_amount || 0), 0) || Number(data.total_amount || 0);
    data.deposit_amount = groupedReservations.reduce((sum, item) => sum + Number(item.deposit_amount || 0), 0);
    data.promo_discount = groupedReservations.reduce((sum, item) => sum + Number(item.promo_discount || 0), 0) || Number(data.promo_discount || 0);
    data.promo_code = groupedReservations.find(item => Number(item.promo_discount || 0) > 0)?.promo_code || data.promo_code || '';
    data.days = groupedReservations.reduce((sum, item) => sum + Number(item.days || 0), 0) || groupedReservations.length || 1;
    document.title = `Facture et contrat ${data.reference || 'location'} — Rent Car Service`;
    const typeLabel = data.rental_type === 'night' ? 'Nuit — 12 h (19h00 à 06h00)' : data.rental_type === '24h' ? '24 heures' : 'Jour — 12 h (07h00 à 18h00)';
    const rentalOnly = Number(data.total_amount||0) - Number(data.delivery_fee||0) - Number(data.recovery_fee||0) - Number(data.chauffeur_fee||0);
    const reste = Math.max(0, Number(data.total_amount||0) - Number(data.deposit_amount||0));
    const vehicle = `${data.vehicles?.make || ''} ${data.vehicles?.model || data.vehicles?.name || ''}`.trim();
    const escapeFunHtml = value => String(value ?? '—').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    const contractEscape = escapeFunHtml;
    const documentTheme = window.RentCarDocumentTheme || {};
    const lessorSignature = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(String(packageData.lessorSignature || '')) ? packageData.lessorSignature : '';
    const lessorSignatureImage = lessorSignature ? `<img class=\"document-owner-signature-image\" src=\"${lessorSignature}\" alt=\"Signature du loueur\">` : '';
    const lessorStampImage = `<img class=\"document-owner-stamp-image\" src=\"https://avolandrato-blip.github.io/rent-car-services/images/owner-stamp.png\" alt=\"Tampon Rent Car Services\">`;
    const hasLicenseDetails = Boolean(data.customer_license || data.license_acquired_place || data.license_acquired_at);
    const licenseDetails = data.with_driver || !hasLicenseDetails ? '' : `<br>Permis : ${contractEscape(data.customer_license || '—')} — délivré à ${contractEscape(data.license_acquired_place || '—')} le ${contractEscape(data.license_acquired_at || '—')}`;
    const periodSummary = groupedReservations.map((item, index) => `<div><b>Période ${index + 1} :</b> ${new Date(item.start_at).toLocaleString('fr-FR')} → ${new Date(item.end_at).toLocaleString('fr-FR')}</div>`).join('');
    const shared = `<p>Référence : ${contractEscape(data.reference)}<br>Client : ${contractEscape(data.customer_name)}<br>Téléphone : ${contractEscape(data.customer_phone)}<br>Adresse : ${contractEscape(data.customer_address || '—')}${licenseDetails}<br>CIN : ${contractEscape(data.customer_cin || '—')} — ${data.cin_is_duplicate ? 'Duplicata' : 'Original'} — délivrée à ${contractEscape(data.cin_acquired_place || '—')} le ${contractEscape(data.cin_acquired_at || '—')}<br>Véhicule : ${contractEscape(vehicle)}<br>Mode : ${data.with_driver ? 'Avec chauffeur' : 'Sans chauffeur'}<br>Immatriculation : ${contractEscape(data.vehicles?.registration_number || '—')}<br>${periodSummary}<br>Nombre de jour(s) : ${data.days || 1}<br>Formule : ${contractEscape(typeLabel)}</p>`;
    const extraDriverLine = Number(data.chauffeur_fee || 0) > 0 ? `<br>Chauffeur supplémentaire : ${formatMGA(data.chauffeur_fee)}` : data.with_driver ? '<br>Chauffeur : inclus dans le tarif' : '';
    const finance = `<p>Location : ${formatMGA(rentalOnly)}<br>Livraison : ${formatMGA(data.delivery_fee)}<br>Récupération : ${formatMGA(data.recovery_fee)}${extraDriverLine}<br>Acompte payé : ${formatMGA(data.deposit_amount)}</p><p class="total">Total : ${formatMGA(data.total_amount)}<br>Reste à payer : ${formatMGA(reste)}</p><p><b>Important :</b> prix hors carburant. Avec chauffeur, seuls les repas et l’hébergement du chauffeur restent exclus.</p>`;
    if (!window.RentCarContractTerms) {
        result.className = 'booking-result booking-error';
        result.textContent = 'Le contrat complet n’est pas disponible. Actualisez la page et réessayez.';
        return;
    }
    const distanceTerms = window.RentCarContractTerms.getDistanceTerms(data.distance_band);
    const contractArticles = window.RentCarContractTerms.buildContractTerms(Boolean(data.with_driver), data.distance_band);
    const contractArticle1 = `<h2>Article 1 : Objet et conditions financières</h2><p class="subarticle"><b>1.1 Objet —</b> La location concerne le véhicule, les dates, le lieu de départ et la destination indiqués dans le récapitulatif ci-dessus.</p><p class="subarticle"><b>1.2 Véhicule, trajet et durée —</b> Les éléments particuliers du véhicule, de la période, du trajet et de la formule sont ceux indiqués dans les blocs récapitulatifs du présent document.</p><div class="grid"><div>Palier retenu : ${contractEscape(distanceTerms.label)} — ${contractEscape(distanceTerms.limit)}</div><div>Durée/formule du palier : ${contractEscape(distanceTerms.minimumLabel)}</div><div>Montant total : ${formatMGA(data.total_amount)}</div><div>Acompte : ${formatMGA(data.deposit_amount)}</div><div>Reste à payer : ${formatMGA(reste)}</div><div>Livraison : ${formatMGA(data.delivery_fee)}</div><div>Récupération : ${formatMGA(data.recovery_fee)}</div></div><p class="subarticle"><b>1.3 Modalités financières —</b> Le solde doit être payé avant la remise du véhicule. L’acompte convenu doit être versé dans les 24 heures suivant la demande; sauf accord écrit contraire, il correspond à 50 % du montant total ou à au moins 30 000 Ariary. En cas d’annulation volontaire après confirmation, l’acompte reste acquis au loueur. Pour une location de plus d’une semaine, le paiement s’effectue chaque lundi.</p>`;
    const contractHeading = `CONTRAT DE LOCATION DE VÉHICULE ${data.with_driver ? 'AVEC' : 'SANS'} CHAUFFEUR`;
    const ownerHtml = `<strong>ANDRIANASOLO Volandrato</strong>`;
    const tenantHtml = `<strong>${contractEscape(data.customer_name)}</strong><div class="document-tenant-grid"><div><b>Adresse</b><span>${contractEscape(data.customer_address || '—')}</span></div><div><b>Téléphone</b><span>${contractEscape(data.customer_phone || '—')}</span></div><div><b>Permis</b><span>${contractEscape(data.customer_license || '—')}</span></div><div><b>CIN</b><span>${contractEscape(data.customer_cin || '—')} — ${data.cin_is_duplicate ? 'Duplicata' : 'Original'}</span></div><div><b>CIN délivrée à</b><span>${contractEscape(data.cin_acquired_place || '—')}</span></div><div><b>Date de délivrance</b><span>${contractEscape(data.cin_acquired_at || '—')}</span></div></div>`;
    const brand = (title, subtitle) => documentTheme.brand ? documentTheme.brand(title, subtitle) : `<div class="document-brand"><img src="https://avolandrato-blip.github.io/rent-car-services/images/logo.png" alt="Rent Car Services"><h1>${title}</h1></div>`;
    const meta = documentTheme.meta ? documentTheme.meta([['Référence', data.reference], ['Émise le', new Date().toLocaleDateString('fr-FR')], ['Statut', 'Document validé']]) : '';
    const parties = documentTheme.parties ? documentTheme.parties(ownerHtml, tenantHtml) : '';
    const vehicleBand = documentTheme.vehicle ? documentTheme.vehicle(contractEscape(vehicle), `${data.vehicles?.transmission || '—'} · ${data.vehicles?.fuel || '—'} · ${data.vehicles?.seats || '—'} places · ${data.with_driver ? 'Avec chauffeur' : 'Sans chauffeur'}`, formatMGA(data.total_amount)) : '';
    const periodGridValue = groupedReservations.map((item, index) => `Période ${index + 1} : ${new Date(item.start_at).toLocaleString('fr-FR')} → ${new Date(item.end_at).toLocaleString('fr-FR')}`).join('<br>');
    const infoGrid = documentTheme.infoGrid ? documentTheme.infoGrid([['Périodes', periodGridValue], ['Trajet', `${contractEscape(data.trip_from || 'Selon destination convenue')} → ${contractEscape(data.trip_to || '—')}`], ['Formule', contractEscape(typeLabel)]]) : '';
    const invoicePromoNote = data.promo_discount > 0 ? `<p><b>Code promo utilisé :</b> ${contractEscape(data.promo_code)} — remise accordée : ${formatMGA(data.promo_discount)} (déjà déduite du total).</p>` : '';
    const invoiceTable = `<table class="document-table"><thead><tr><th>Prestation</th><th>Quantité</th><th>Montant</th></tr></thead><tbody><tr><td>Location du véhicule · ${contractEscape(vehicle)}</td><td>${data.days || 1} jour(s)</td><td>${formatMGA(rentalOnly)}</td></tr><tr><td>Options et services</td><td>Livraison, récupération${Number(data.chauffeur_fee || 0) ? ', chauffeur supplémentaire' : ''}</td><td>${formatMGA(Number(data.delivery_fee || 0) + Number(data.recovery_fee || 0) + Number(data.chauffeur_fee || 0))}</td></tr></tbody></table>${invoicePromoNote}`;
    const invoiceFinance = `<div class="document-finance"><div class="document-note"><b>Merci pour votre confiance.</b><br>Le solde est à régler avant la remise du véhicule, conformément aux conditions de location.<br>Pour toute question, contactez notre équipe.</div><div class="document-total"><div><span>Total location</span><b>${formatMGA(data.total_amount)}</b></div><div><span>Acompte</span><b>${formatMGA(data.deposit_amount)}</b></div><div><span>Reste à payer</span><b>${formatMGA(reste)}</b></div></div></div>`;
    const invoiceSignature = `<div class="document-signatures invoice-client-signature"><section class="document-card"><h3>Le loueur</h3><p>ANDRIANASOLO Volandrato — Lu et approuvé</p><div class="document-owner-signature-slot">${lessorStampImage}${lessorSignatureImage}<div class="document-signature-line"></div>Signature du loueur</div></section><section class="document-card"><h3>Signature du client</h3><p>Lu et approuvé</p><div class="client-document-signature-slot" data-client-signature-slot="invoice"><div class="document-signature-line"></div>Signature du client</div></section></div>`;
    const signatures = `<div class="document-signatures"><section class="document-card"><h3>Le locataire</h3><div>Bon pour acceptation — Lu et approuvé</div><div class="client-document-signature-slot" data-client-signature-slot="contract"><div class="document-signature-line"></div>Signature du client</div></section><section class="document-card"><h3>Le loueur</h3><div>ANDRIANASOLO Volandrato — Lu et approuvé</div><div class="document-owner-signature-slot">${lessorStampImage}${lessorSignatureImage}<div class="document-signature-line"></div>Signature du loueur</div></section></div>`;
    const html = `<style>${documentTheme.styles || ''}</style><div class="document-page document-invoice"><div class="document-content">${brand('FACTURE', 'Un récapitulatif simple et transparent de votre location.')}${meta}${parties}${documentTheme.bookingSummary ? documentTheme.bookingSummary(vehicleBand, infoGrid) : vehicleBand + infoGrid}<div class="document-callout">Un cadre clair pour une location en toute confiance.</div><section class="document-section"><h2>Détail de la facture</h2>${invoiceTable}${invoiceFinance}<p><b>Important :</b> prix hors carburant. Avec chauffeur, seuls les repas et l’hébergement du chauffeur restent exclus.</p></section>${invoiceSignature}${documentTheme.footer ? documentTheme.footer() : ''}</div></div><div class="page-break"></div><div class="document-page document-contract"><div class="document-content">${brand('CONTRAT DE LOCATION', `DE VÉHICULE · ${data.with_driver ? 'AVEC CHAUFFEUR' : 'SANS CHAUFFEUR'}`)}${meta}${parties}${documentTheme.bookingSummary ? documentTheme.bookingSummary(vehicleBand, infoGrid) : vehicleBand + infoGrid}<div class="document-callout">Le présent contrat encadre la mise à disposition du véhicule et les conditions de location convenues.</div><section class="document-section contract-article-one"><h2>${contractHeading}</h2><p>Le présent contrat est conclu entre le loueur et le locataire identifiés ci-dessus. Il comprend les clauses ci-après, ainsi que les éléments particuliers de véhicule, de trajet, de durée et de prix inscrits à l’article 1.</p>${contractArticle1}</section><section class="document-section contract-articles">${contractArticles}</section>${signatures}${documentTheme.footer ? documentTheme.footer() : ''}</div></div>`;
    const documentsHtml = (packageData.documents || []).map(doc => `<div><img src="${escapeFunHtml(doc.url)}" alt="${escapeFunHtml(doc.label)}"><small>${escapeFunHtml(doc.label)}</small></div>`).join('');
    const htmlWithAcceptance = html;
    const htmlWithDocuments = htmlWithAcceptance + (documentsHtml ? `<div class="page-break"></div><div class="document-page"><section class="document-section"><h2>Annexes — pièces d’identité</h2><div class="document-grid">${documentsHtml}</div></section></div>` : '');
    {
        const document = new DOMParser().parseFromString(htmlWithDocuments, 'text/html');
        await Promise.all([...document.images].map(image => image.decode().catch(() => undefined)));
        const brokenImages = [...document.images].filter(image => !image.naturalWidth);
        if (brokenImages.length) {
            result.className = 'booking-result booking-error';
            result.textContent = 'Certaines pièces d’identité n’ont pas pu être chargées. Actualisez la page ou contactez Rent Car Service avant d’imprimer le contrat.';
            return;
        }
        const output = globalThis.document.getElementById('invoice-access-document');
        if (!output) { result.className = 'booking-result booking-error'; result.textContent = 'La zone d’affichage de la facture est indisponible. Actualisez la page puis réessayez.'; return; }
        output.innerHTML = document.body.innerHTML;
        output.classList.remove('hidden');
        globalThis.document.getElementById('invoice-access-form').classList.add('hidden');
        window.showClientDocumentSignature?.(packageData.customerSignature || '');
        result.className = 'booking-result booking-success';
        result.textContent = 'Votre facture et votre contrat sont affichés ci-dessous. Choisissez de signer avec la signature enregistrée, d’en dessiner une nouvelle, ou de continuer sans signature.';
    }
}

['booking-vehicle','booking-start-date','booking-start-time','booking-end-date','booking-end-time','booking-rental-type','booking-deposit','booking-delivery','booking-recovery','booking-driver'].forEach(id => document.getElementById(id)?.addEventListener('input', updateBookingQuote));
['booking-vehicle','booking-start-date','booking-start-time','booking-end-date','booking-end-time','booking-rental-type','booking-deposit','booking-delivery','booking-recovery','booking-driver'].forEach(id => document.getElementById(id)?.addEventListener('input', updateBookingQuote));
document.getElementById('booking-vehicle')?.addEventListener('change', event => {
    delete event.currentTarget.dataset.bandSwitchNotice;
    updateBookingQuote();
});
document.getElementById('booking-distance-band')?.addEventListener('change', () => {
    const select = document.getElementById('booking-vehicle');
    const selectedId = select?.value || '';
    if (select) delete select.dataset.bandSwitchNotice;
    refreshBookingVehicleOptions(selectedId);
    updateBookingQuote();
});
['booking-start-date','booking-start-time','booking-end-date','booking-end-time'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
        refreshBookingVehicleOptions(document.getElementById('booking-vehicle')?.value || '');
        updateBookingQuote();
    });
});


document.getElementById('booking-multi-period-enabled')?.addEventListener('change', renderBookingPeriodRows); document.getElementById('booking-add-period')?.addEventListener('click', () => { addBookingPeriod(); updateBookingQuote(); });
function syncRentalTimes() {
    const type = document.getElementById('booking-rental-type')?.value;
    const start = document.getElementById('booking-start-time'), end = document.getElementById('booking-end-time');
    if (!start || !end) return;
    if (type === 'day') { start.value = '07:00'; end.value = '18:00'; }
    if (type === 'night') { start.value = '19:00'; end.value = '06:00'; }
    if (type === '24h') { if (start.value === '07:00') end.value = '06:00'; else { start.value = '19:00'; end.value = '18:00'; } }
    updateBookingQuote();
}
document.getElementById('booking-rental-type')?.addEventListener('change', syncRentalTimes);
document.getElementById('booking-start-time')?.addEventListener('change', () => { if (document.getElementById('booking-rental-type')?.value === '24h') { document.getElementById('booking-end-time').value = document.getElementById('booking-start-time').value === '07:00' ? '06:00' : '18:00'; } updateBookingQuote(); });


async function validatePromoCode() {
    const input = document.getElementById('booking-promo');
    const status = document.getElementById('booking-promo-result');
    const code = input?.value.trim().toUpperCase();
    activePromo = null;
    if (!code) {
        input?.setCustomValidity('');
        if (status) status.textContent = '';
        updateBookingQuote();
        return { valid: true, message: '' };
    }
    if (!window.rentCarSupabase) {
        const message = 'La vérification du code est indisponible. Réessayez dans un instant.';
        if (input) input.setCustomValidity(message);
        if (status) status.textContent = message;
        return { valid: false, message };
    }
    const vehicle = bookingVehicles.find(item => item.id === document.getElementById('booking-vehicle')?.value);
    const aggregate = getBookingQuotes(vehicle);
    const days = aggregate.segments.reduce((sum, item) => sum + Number(item.quote.days || 0), 0);
    let data, error;
    try {
        ({ data, error } = await window.rentCarSupabase.rpc('validate_public_promo_code', { p_code: code, p_days: days }));
    } catch (exception) {
        console.error('La validation du code promo a échoué.', exception);
        const message = 'La vérification du code est indisponible. Réessayez dans un instant.';
        if (input) input.setCustomValidity(message);
        if (status) status.textContent = message;
        updateBookingQuote();
        return { valid: false, message };
    }
    const valid = !error && data?.valid === true && data?.promo;
    const message = error ? 'La vérification du code est indisponible. Réessayez dans un instant.' : (data?.message || 'Code inexistant ou incorrect. Vérifiez la référence de votre facture.');
    if (valid) activePromo = data.promo;
    if (input) input.setCustomValidity(valid ? '' : message);
    if (status) status.textContent = valid ? `Code valable${data.promo.is_invoice_reference ? ' — remise facture de 5 %, valable 3 mois et utilisable une seule fois' : ''}.` : message;
    updateBookingQuote();
    return { valid: Boolean(valid), message: valid ? '' : message };
}
document.getElementById('booking-promo')?.addEventListener('change', validatePromoCode);
document.getElementById('booking-promo')?.addEventListener('blur', validatePromoCode);
document.getElementById('booking-promo')?.addEventListener('input', () => {
    activePromo = null;
    document.getElementById('booking-promo')?.setCustomValidity('');
    const status = document.getElementById('booking-promo-result'); if (status) status.textContent = '';
    updateBookingQuote();
});

function updatePaymentFields() {
    const method = document.getElementById('booking-payment-method')?.value;
    const visible = method === 'mobile_money';
    ['mobile-reference-field','mobile-number-field'].forEach(id => document.getElementById(id)?.classList.toggle('hidden', !visible));
    if (!visible) {
        const ref = document.getElementById('booking-mobile-reference'), number = document.getElementById('booking-mobile-number');
        if (ref) ref.value = '';
        if (number) number.value = '';
    }
}
document.getElementById('booking-payment-method')?.addEventListener('change', updatePaymentFields);
document.getElementById('availability-vehicle')?.addEventListener('change', checkAvailability);
updatePaymentFields();
