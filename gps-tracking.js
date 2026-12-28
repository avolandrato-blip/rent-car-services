(() => {
  const DAGPS_URL = 'http://dagps.net/user/index.aspx';
  const frame = document.getElementById('gps-dagps-frame');
  const section = document.getElementById('gps-tracking');
  if (!frame || !section) return;

  // L'aperçu DAGPS n'est chargé qu'à la première ouverture de l'onglet :
  // l'admin reste rapide tant que le suivi GPS n'est pas consulté.
  let loaded = false;
  const loadFrame = () => {
    if (loaded) return;
    loaded = true;
    if (!frame.getAttribute('src')) frame.setAttribute('src', DAGPS_URL);
  };

  const observer = new MutationObserver(() => {
    if (section.classList.contains('active')) loadFrame();
  });
  observer.observe(section, { attributes: true, attributeFilter: ['class'] });
  if (section.classList.contains('active')) loadFrame();

  document.getElementById('gps-reload')?.addEventListener('click', () => {
    loaded = true;
    frame.removeAttribute('src');
    // Petit délai pour forcer le navigateur à recharger réellement la page.
    setTimeout(() => frame.setAttribute('src', DAGPS_URL), 60);
  });
})();
