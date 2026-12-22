/* biblical-atlas · shell helpers:
   - One-line notice while offline saying that the modern map and jw.org links are not available.
   - «Compartir esta vista» in the Estudio menu (phones hide the top-bar share button), using navigator.share and
     falling back to copying the URL. */
'use strict';
(() => {
  const t = (key, es, vars) => (window.BE?.t ? window.BE.t(key, es, vars) : es);

  // -------------------------------------------------------------------------
  // Offline one-line notice
  // -------------------------------------------------------------------------
  function paintOffline() {
    const id = 'estado-sin-conexion';
    const existing = document.getElementById(id);
    if (navigator.onLine !== false) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    const box = document.createElement('div');
    box.id = id;
    box.className = 'nueva-version';
    box.setAttribute('role', 'status');
    const span = document.createElement('span');
    span.textContent = t('shell.offlineNotice', 'Sin conexión: el mapa actual y los enlaces a jw.org no están disponibles.');
    box.appendChild(span);
    document.body.appendChild(box);
  }

  window.addEventListener('offline', paintOffline);
  window.addEventListener('online', paintOffline);

  // -------------------------------------------------------------------------
  // Estudio menu: «Compartir esta vista»
  // -------------------------------------------------------------------------
  async function shareView() {
    const BE = window.BE;
    document.getElementById('estudio-boton')?.focus();   // the menu that had the focus is closed now
    BE?.escribirHash?.();   // now, not in 250 ms: the link must carry this view, and share() needs the click still fresh
    const url = BE?.direccionPublica?.() ?? location.href;
    const title = document.title || 'biblical-atlas';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      BE?.avisar?.(t('shell.linkCopied', 'Enlace copiado: abre esta misma vista.'));
    } catch {
      BE?.avisar?.(t('shell.copyAddressFallback', 'Copia la dirección de la barra del navegador: guarda la fecha, la selección y el mapa.'));
    }
  }

  function ensureShareMenuItem(menuEl) {
    if (!menuEl || menuEl.querySelector('[data-menu="compartir"]') || !menuEl.children.length) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.dataset.menu = 'compartir';
    btn.textContent = t('shell.shareView', 'Compartir esta vista');
    const langHeading = [...menuEl.querySelectorAll('.menu-titulo')].find((el) => el.nextElementSibling?.hasAttribute('data-idioma'));
    if (langHeading) menuEl.insertBefore(btn, langHeading);
    else menuEl.appendChild(btn);
  }

  let wired = false;
  function wireEstudioMenu() {
    const menuEl = document.getElementById('estudio-menu');
    if (!menuEl || wired) return;
    wired = true;
    ensureShareMenuItem(menuEl);
    const obs = new MutationObserver(() => ensureShareMenuItem(menuEl));
    obs.observe(menuEl, { childList: true });
    menuEl.addEventListener('click', (e) => {
      if (e.target.closest?.('[data-menu="compartir"]')) shareView();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    paintOffline();
    wireEstudioMenu();
  });
  // recorridos.js creates #estudio-menu inside BE.inicios (after data loads), so wire it there too.
  window.BE?.inicios?.push(wireEstudioMenu);
})();
