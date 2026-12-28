(function () {
  'use strict';
  var loaded = false;
  var map = null;
  var markers = [];
  var latest = [];

  function fmtKm(v) {
    var n = Number(v || 0);
    return n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' km';
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('fr-FR', { timeZone: 'Indian/Antananarivo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return iso; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function renderTable(rows) {
    var body = document.getElementById('gps-vehicles-body');
    var meta = document.getElementById('gps-vehicles-meta');
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="7">Aucune donnée GPS pour le moment. Ouvrez DAGPS pour actualiser le suivi en direct.</td></tr>';
      if (meta) meta.textContent = 'Aucun instantané GPS disponible.';
      return;
    }
    body.innerHTML = rows.map(function (r) {
      var plate = r.plate_number ? esc(r.plate_number) : '—';
      return '<tr><td><strong>' + esc(r.device_name) + '</strong><br><small>' + plate + '</small></td>' +
        '<td>' + fmtKm(r.km_today) + '</td><td>' + fmtKm(r.km_week) + '</td><td>' + fmtKm(r.km_month) + '</td><td>' + fmtKm(r.km_semester) + '</td>' +
        '<td>' + (r.latitude != null && r.longitude != null ? esc(Number(r.latitude).toFixed(5)) + ', ' + esc(Number(r.longitude).toFixed(5)) : '—') + '</td>' +
        '<td>' + fmtDate(r.captured_at) + '</td></tr>';
    }).join('');
    if (meta) meta.textContent = 'Dernière capture DAGPS : ' + fmtDate(rows[0].captured_at) + ' (heure Madagascar). Période : ' + (rows[0].period_label || 'jour / 7 jours / mois / semestre') + '.';
  }

  function initMap(rows) {
    var el = document.getElementById('gps-map');
    if (!el || !window.L) return;
    var points = rows.filter(function (r) { return r.latitude != null && r.longitude != null && isFinite(r.latitude) && isFinite(r.longitude); });
    if (!map) {
      map = L.map('gps-map', { scrollWheelZoom: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
    }
    markers.forEach(function (m) { map.removeLayer(m); });
    markers = [];
    points.forEach(function (r) {
      var lat = Number(r.latitude), lon = Number(r.longitude);
      var popup = '<strong>' + esc(r.device_name) + '</strong><br>' +
        'Plaque : ' + esc(r.plate_number || '—') + '<br>' +
        'Aujourd’hui : ' + fmtKm(r.km_today) + '<br>' +
        '7 jours : ' + fmtKm(r.km_week) + '<br>' +
        'Ce mois : ' + fmtKm(r.km_month) + '<br>' +
        'Semestre : ' + fmtKm(r.km_semester);
      var m = L.marker([lat, lon]).addTo(map).bindPopup(popup);
      markers.push(m);
    });
    if (points.length === 1) {
      map.setView([Number(points[0].latitude), Number(points[0].longitude)], 13);
    } else if (points.length > 1) {
      var bounds = L.latLngBounds(points.map(function (r) { return [Number(r.latitude), Number(r.longitude)]; }));
      map.fitBounds(bounds.pad(0.15));
    } else {
      map.setView([-18.9, 47.5], 7);
    }
    setTimeout(function () { map.invalidateSize(); }, 250);
  }

  function load() {
    var body = document.getElementById('gps-vehicles-body');
    if (!body) return Promise.resolve();
    if (!window.rentCarSupabase) { renderTable([]); return Promise.resolve(); }
    return window.rentCarSupabase
      .from('gps_vehicle_snapshots')
      .select('dagps_user_id,device_name,plate_number,imei,latitude,longitude,speed_kmh,km_today,km_week,km_month,km_semester,period_label,captured_at')
      .order('captured_at', { ascending: false })
      .limit(100)
      .then(function (res) {
        if (res.error) throw res.error;
        var rows = res.data || [];
        // keep only latest per device
        var seen = {}, uniq = [];
        rows.forEach(function (r) {
          var k = r.dagps_user_id || r.device_name;
          if (!seen[k]) { seen[k] = true; uniq.push(r); }
        });
        uniq.sort(function (a, b) { return String(a.device_name).localeCompare(String(b.device_name)); });
        latest = uniq;
        renderTable(uniq);
        initMap(uniq);
        loaded = true;
      })
      .catch(function (err) {
        renderTable([]);
        var meta = document.getElementById('gps-vehicles-meta');
        if (meta) meta.textContent = 'Données GPS indisponibles pour ce compte admin. Détail technique : ' + (err && err.message ? err.message : 'erreur inconnue');
      });
  }

  function maybeLoad() {
    var sec = document.getElementById('vehicles');
    if (!sec || !sec.classList.contains('active')) return;
    load();
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('gps-refresh-btn');
    if (btn) btn.addEventListener('click', function () { load(); });
    // reload each time vehicles tab becomes active (admin uses .active on sections)
    var observer = new MutationObserver(function () { maybeLoad(); });
    var sec = document.getElementById('vehicles');
    if (sec) observer.observe(sec, { attributes: true, attributeFilter: ['class'] });
    // also hook nav clicks as fallback
    document.querySelectorAll('[data-tab="vehicles"]').forEach(function (b) {
      b.addEventListener('click', function () { setTimeout(load, 50); });
    });
    if (sec && sec.classList.contains('active')) load();
  });

  window.rentCarGpsDashboard = { load: load, getLatest: function () { return latest; } };
})();
