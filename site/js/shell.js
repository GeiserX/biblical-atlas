/* biblical-atlas · shell helpers:
   - One-line notice while offline saying that the modern map and jw.org links are not available.
   - Shared «Compartir o imprimir» menu: BE.shareMenu(button, { link, quote, print, present }).
     Each option is a function (or { action, label }; link: true uses the view-link share/copy). Only options passed are
     rendered. Works with keyboard (arrows, Home/End, Escape as top thing), touch (44 px) and screen readers.
   - «Compartir» in the Estudio menu, opening BE.shareMenu with «Copiar enlace». */
'use strict';
(() => {
  const t = (key, es, vars) => (window.BE?.t ? window.BE.t(key, es, vars) : es);

  // -------------------------------------------------------------------------
  // Offline one-line notice (in-flow foot bar with ×, online return, jw.org guard)
  // -------------------------------------------------------------------------
  const OFFLINE_ID = 'estado-sin-conexion';
  const NOTICE_ID = 'be-shell-notice';
  const ONLINE_HIDE_MS = 4000;
  let wasOffline = navigator.onLine === false;
  let offlineDismissed = false;
  let onlineTimer = 0;
  let noticeTimer = 0;

  /** High-layer status notice rendered on document.body so phone reading panels never cover it. */
  function shellNotice(message, ms = 4000) {
    clearTimeout(noticeTimer);
    noticeTimer = 0;
    let box = document.getElementById(NOTICE_ID);
    if (!box) {
      box = document.createElement('div');
      box.id = NOTICE_ID;
      box.className = 'be-shell-notice';
      box.setAttribute('role', 'status');
      document.body.appendChild(box);
    }
    box.textContent = message;
    box.hidden = false;
    noticeTimer = setTimeout(() => {
      noticeTimer = 0;
      const cur = document.getElementById(NOTICE_ID);
      if (cur) cur.hidden = true;
    }, ms);
  }

  function renderOfflineBar(message, online) {
    let box = document.getElementById(OFFLINE_ID);
    if (!box) {
      box = document.createElement('div');
      box.id = OFFLINE_ID;
      box.setAttribute('role', 'status');
      const span = document.createElement('span');
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'be-btn be-btn--sm be-btn--ghost be-btn--icon';
      close.dataset.offlineClose = '';
      const closeLabel = t('shell.closeNotice', 'Cerrar aviso');
      close.setAttribute('aria-label', closeLabel);
      close.title = closeLabel;
      close.textContent = '×';
      close.addEventListener('click', () => {
        clearTimeout(onlineTimer);
        onlineTimer = 0;
        if (navigator.onLine === false) offlineDismissed = true;
        box.remove();
      });
      box.append(span, close);
      document.body.appendChild(box);
    }
    box.className = online ? 'estado-sin-conexion estado-sin-conexion--online' : 'estado-sin-conexion';
    box.querySelector('span').textContent = message;
  }

  function paintOffline() {
    const existing = document.getElementById(OFFLINE_ID);
    if (navigator.onLine === false) {
      clearTimeout(onlineTimer);
      onlineTimer = 0;
      wasOffline = true;
      if (offlineDismissed) {
        if (existing) existing.remove();
        return;
      }
      renderOfflineBar(t('shell.offlineNotice', 'Sin conexión: lo guardado funciona'), false);
      return;
    }
    offlineDismissed = false;
    if (wasOffline) {
      wasOffline = false;
      clearTimeout(onlineTimer);
      renderOfflineBar(t('shell.onlineNotice', 'Ha vuelto la conexión'), true);
      onlineTimer = setTimeout(() => {
        onlineTimer = 0;
        document.getElementById(OFFLINE_ID)?.remove();
      }, ONLINE_HIDE_MS);
    } else if (!onlineTimer && existing) {
      existing.remove();
    }
  }

  window.addEventListener('offline', paintOffline);
  window.addEventListener('online', paintOffline);

  // Links to jw.org need a connection: say so before the browser opens an error page.
  document.addEventListener('click', (e) => {
    if (navigator.onLine !== false) return;
    const a = e.target.closest?.('a[href]');
    if (!a || !/^https:\/\/(?:www\.|wol\.)?jw\.org\b/i.test(a.href)) return;
    e.preventDefault();
    shellNotice(t('shell.jwOffline', 'Sin conexión: los enlaces a jw.org necesitan internet.'));
  });

  // -------------------------------------------------------------------------
  // Shared menu: «Compartir o imprimir» — BE.shareMenu(button, options)
  // -------------------------------------------------------------------------
  const SHARE_MENU_ID = 'be-share-menu';
  const SHARE_ITEMS = [
    ['link', 'share.copyLink', 'Copiar enlace'],
    ['share', 'share.native', 'Compartir…'],
    ['quote', 'share.copyQuote', 'Copiar cita'],
    ['print', 'share.printSheet', 'Imprimir una hoja'],
    ['present', 'share.present', 'Presentar'],
  ];
  let shareAnchor = null;
  let sharePrevControls = null;
  let shareActions = new Map();

  async function copyLink() {
    const BE = window.BE;
    BE?.escribirHash?.();   // now, not in 250 ms: the link must carry this view
    const url = BE?.direccionPublica?.() ?? location.href;
    try {
      await navigator.clipboard.writeText(url);
      shellNotice(t('shell.linkCopied', 'Enlace copiado: abre este tema, esta fecha y esta escala.'));
    } catch {
      shellNotice(t('shell.copyAddressFallback', 'Copia la dirección de la barra del navegador: guarda la fecha, la selección y el mapa.'));
    }
  }

  async function nativeShare() {
    const BE = window.BE;
    BE?.escribirHash?.();   // share() needs the click still fresh
    const url = BE?.direccionPublica?.() ?? location.href;
    const title = document.title || 'biblical-atlas';
    if (typeof navigator.share !== 'function') return;
    try {
      await navigator.share({ title, url });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      shellNotice(t('shell.shareFailed', 'No se pudo compartir: prueba con «Copiar enlace».'));
    }
  }

  function ensureShareMenuEl() {
    let menu = document.getElementById(SHARE_MENU_ID);
    if (menu) return menu;
    menu = document.createElement('div');
    menu.id = SHARE_MENU_ID;
    menu.className = 'be-results be-share-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', t('share.menuLabel', 'Compartir o imprimir'));
    menu.hidden = true;
    menu.addEventListener('click', (e) => {
      const item = e.target.closest('[data-share-action]');
      if (!item) return;
      const fn = shareActions.get(item.dataset.shareAction);
      closeShareMenu(true);
      fn?.();
    });
    menu.addEventListener('keydown', (e) => {
      const items = [...menu.querySelectorAll('[role="menuitem"]')];
      if (!items.length) return;
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        items[(i + step + items.length) % items.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        items[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        items[items.length - 1].focus();
      } else if (e.key === 'Tab') {
        closeShareMenu(false);
      }
    });
    document.body.appendChild(menu);
    return menu;
  }

  function closeShareMenu(restoreFocus = false) {
    const menu = document.getElementById(SHARE_MENU_ID);
    const anchor = shareAnchor;
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    shareActions.clear();
    shareAnchor = null;
    const prevControls = sharePrevControls;
    sharePrevControls = null;
    if (anchor) {
      anchor.setAttribute('aria-expanded', 'false');
      if (prevControls !== null) anchor.setAttribute('aria-controls', prevControls);
      else anchor.removeAttribute('aria-controls');
      if (restoreFocus && anchor.isConnected) anchor.focus();
    }
  }

  function positionShareMenu(menu, button) {
    const r = button.getBoundingClientRect();
    const mw = menu.offsetWidth || 220;
    const mh = menu.offsetHeight || 44;
    const pad = 8;
    let left = r.right - mw;
    if (left < pad) left = r.left;
    left = Math.max(pad, Math.min(window.innerWidth - mw - pad, left));
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - pad && r.top - mh - 6 >= pad) {
      top = r.top - mh - 6;
    }
    top = Math.max(pad, Math.min(window.innerHeight - mh - pad, top));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function openShareMenu(button, options = {}) {
    if (!button || !options || typeof options !== 'object') return;
    const menu = ensureShareMenuEl();
    if (!menu.hidden && shareAnchor === button) {
      closeShareMenu(true);
      return;
    }
    if (!menu.hidden) closeShareMenu(false);

    shareActions.clear();
    const frag = document.createDocumentFragment();
    for (const [key, i18nKey, fallback] of SHARE_ITEMS) {
      const spec = options[key];
      if (!spec) continue;
      if (key === 'share' && typeof navigator.share !== 'function') continue;
      let fn = null;
      let label = t(i18nKey, fallback);
      if (spec === true && key === 'link') fn = copyLink;
      else if (spec === true && key === 'share') fn = nativeShare;
      else if (typeof spec === 'function') fn = spec;
      else if (typeof spec === 'object' && typeof spec.action === 'function') {
        fn = spec.action;
        if (spec.label) label = spec.label;
      }
      if (!fn) continue;
      shareActions.set(key, fn);
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.dataset.shareAction = key;
      item.textContent = label;
      frag.appendChild(item);
    }
    if (!shareActions.size) return;

    menu.innerHTML = '';
    menu.appendChild(frag);
    menu.setAttribute('aria-label', shareActions.has('print') ? t('share.menuLabel', 'Compartir o imprimir') : t('shell.shareView', 'Compartir'));
    sharePrevControls = button.getAttribute('aria-controls');
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-controls', SHARE_MENU_ID);
    button.setAttribute('aria-expanded', 'true');
    shareAnchor = button;
    menu.hidden = false;
    positionShareMenu(menu, button);
    menu.querySelector('[role="menuitem"]')?.focus();
  }
  openShareMenu.close = closeShareMenu;

  // Capture-phase Escape: closes the share menu as the top thing, without clearing the card underneath.
  document.addEventListener('keydown', (e) => {
    const menu = document.getElementById(SHARE_MENU_ID);
    if (e.key === 'Escape' && menu && !menu.hidden) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      closeShareMenu(true);
    }
  }, true);

  document.addEventListener('click', (e) => {
    const menu = document.getElementById(SHARE_MENU_ID);
    if (!menu || menu.hidden) return;
    if (menu.contains(e.target) || (shareAnchor && shareAnchor.contains(e.target))) return;
    closeShareMenu(false);
  });

  window.addEventListener('resize', () => closeShareMenu(false));

  if (window.BE) window.BE.shareMenu = openShareMenu;

  // -------------------------------------------------------------------------
  // Estudio menu: «Compartir»
  // -------------------------------------------------------------------------
  function ensureShareMenuItem(menuEl) {
    if (!menuEl || menuEl.querySelector('[data-menu="compartir"]') || !menuEl.children.length) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.dataset.menu = 'compartir';
    btn.textContent = t('shell.shareView', 'Compartir');
    const langHeading = [...menuEl.querySelectorAll('.menu-titulo')].find((el) => el.nextElementSibling?.hasAttribute('data-idioma'));
    if (langHeading) menuEl.insertBefore(btn, langHeading);
    else menuEl.appendChild(btn);
  }

  let wired = false;
  function wireEstudioMenu() {
    if (window.BE) window.BE.shareMenu = openShareMenu;
    const menuEl = document.getElementById('estudio-menu');
    if (!menuEl || wired) return;
    wired = true;
    ensureShareMenuItem(menuEl);
    const obs = new MutationObserver(() => ensureShareMenuItem(menuEl));
    obs.observe(menuEl, { childList: true });
    const btnEl = document.getElementById('estudio-boton');
    btnEl?.addEventListener('click', () => {
      const m = document.getElementById(SHARE_MENU_ID);
      if (m && !m.hidden && shareAnchor === btnEl) closeShareMenu(false);
    }, true);
    menuEl.addEventListener('click', (e) => {
      if (!e.target.closest?.('[data-menu="compartir"]')) return;
      e.stopPropagation();
      const anchor = document.getElementById('estudio-boton') || e.target;
      openShareMenu(anchor, {
        link: copyLink,
        share: typeof navigator.share === 'function' ? nativeShare : null,
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    paintOffline();
    wireEstudioMenu();
  });
  // recorridos.js creates #estudio-menu inside BE.inicios (after data loads), so wire it there too.
  window.BE?.inicios?.push(wireEstudioMenu);
})();
