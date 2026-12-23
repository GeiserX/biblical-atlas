/* biblical-atlas · the first script of the page: what to do when the site does not come whole. A deploy can fall between two
   downloads of one visit: the page a browser kept names an app.<fingerprint> file that is no longer there, or the core and
   the detail of the data are of two versions (js/data-chunks.js). window.atlasRefresh() loads the page again, once in ten
   minutes and per tab, so it can never loop; it answers false when it already did. The address keeps the view, and
   what was being typed waits in this tab (atlasTyped). If it still fails, window.atlasFail() says so with a button. */
'use strict';
{
  const KEY = 'biblical-atlas:refreshed', TYPED = 'biblical-atlas:typed', EVERY_MS = 600000;
  const reload = () => {
    if (window.__be) BE.escribirHash();   // the view of now, not the one of a quarter of a second ago
    try {
      const typed = ['portada-q', 'q'].map((id) => document.getElementById(id)).filter((x) => x?.value);
      // The landing page keeps its text when it closes: the box in use counts, then the one in view.
      const box = typed.find((x) => x === document.activeElement) || typed.find((x) => x.getClientRects().length);
      if (box) sessionStorage.setItem(TYPED, JSON.stringify([box.id, box.value, box === document.activeElement]));
    } catch { /* no storage */ }
    location.reload();
  };
  /** base.js, when it starts: puts back what was being typed before the reload. Gives its box, or nothing. */
  window.atlasTyped = () => {
    try {
      const [id, text, focused] = JSON.parse(sessionStorage.getItem(TYPED)) || [];
      sessionStorage.removeItem(TYPED);
      const box = id && document.getElementById(id);
      if (!box || box.value) return undefined;
      box.value = text;
      if (focused) box.focus({ preventScroll: true });
      return box;
    } catch { return undefined; }
  };
  window.atlasRefresh = () => {
    try {
      if (Date.now() - sessionStorage.getItem(KEY) < EVERY_MS) return false;
      sessionStorage.setItem(KEY, Date.now());
    } catch { return false; }   // nowhere to count: better a message than a loop
    reload();
    return true;
  };
  /** On the landing page or in the card; without the styles (`bare`), on top of everything. */
  window.atlasFail = (bare = false) => {
    if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', () => window.atlasFail(bare), { once: true }); return; }
    const t = window.BE?.t || ((key, es) => es);
    let box = document.getElementById(document.documentElement.classList.contains('be-con-portada') ? 'portada-aviso' : 'panel-cuerpo');
    if (bare) {
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0 0 auto;z-index:99;padding:12px;background:#fff;color:#1b1b1b;font:16px sans-serif;border-bottom:2px solid';
      document.body.prepend(box);
    }
    box.innerHTML = `<p role="status">${t('start.failed', 'No se ha podido abrir el mapa.')}</p>`
      + `<button type="button" class="be-btn" data-atlas-reload>${t('start.retry', 'Volver a intentarlo')}</button>`;
    window.atlasEarly?.paint();
  };
  addEventListener('error', (e) => {
    const [, kind] = /\/app\.[0-9a-f]+\.(css|js)$/.exec(e.target?.src || e.target?.href || '') || [];
    if (kind && !window.atlasRefresh()) window.atlasFail(kind === 'css');
  }, true);
  /** Without a connection the page stays: loading it again could leave the browser's own error in its place. */
  document.addEventListener('click', (e) => {
    const button = e.target.closest?.('[data-atlas-reload]');
    if (!button) return;
    if (navigator.onLine !== false) { reload(); return; }
    let note = button.parentElement.querySelector('[data-atlas-offline]');
    if (!note) {
      note = document.createElement('span');
      note.dataset.atlasOffline = '';
      note.setAttribute('role', 'status');
      button.after(' ', note);
    }
    note.textContent = (window.BE?.t || ((key, es) => es))('start.stillOffline', 'Sigue sin conexión.');
  });
}
