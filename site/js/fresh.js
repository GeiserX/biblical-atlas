/* biblical-atlas · the first script of the page. A deploy can fall between two downloads of one visit: the page a browser
   kept names an app.<fingerprint> file that is no longer there, or the core and the detail of the data are of two versions
   (js/data-chunks.js). window.atlasRefresh() loads the page again, once in ten minutes and per tab, so it can never
   loop; it answers false when it already did. The address keeps the view. */
'use strict';
{
  const KEY = 'biblical-atlas:refreshed', EVERY_MS = 600000;
  window.atlasRefresh = () => {
    try {
      if (Date.now() - sessionStorage.getItem(KEY) < EVERY_MS) return false;
      sessionStorage.setItem(KEY, Date.now());
    } catch { return false; }   // nowhere to count: better a message than a loop
    location.reload();
    return true;
  };
  // Without the application nothing else can speak: the landing page or the card says it, with a way to try again.
  const say = () => {
    const cover = document.documentElement.classList.contains('be-con-portada');
    document.getElementById(cover ? 'portada-aviso' : 'panel-cuerpo').innerHTML = '<p role="status">No se ha podido abrir el mapa.</p>'
      + '<button type="button" class="be-btn" data-atlas-reload>Volver a intentarlo</button>';
  };
  addEventListener('error', (e) => {
    const file = e.target?.src || e.target?.href || '';
    if (!/\/(css|js)\/app\.[0-9a-f]+\.(css|js)$/.test(file) || window.atlasRefresh() || !file.endsWith('.js')) return;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', say); else say();
  }, true);
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-atlas-reload]')) location.reload(); });
}
