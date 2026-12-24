/* biblical-atlas · the landing page until the data are there: seconds on a slow phone. A link does what a link does: the
   address changes to where it leads at once, in one history entry after the landing page's own (#portada=1), and the
   application opens that address when it starts, as it opens a shared link. So Back, Forward and a reload work by themselves,
   and nothing is kept to do again later. A search does the same with #q=… (portada.js). The notice «Abriendo el mapa…» and
   the busy control only say what the address is. «Aa» and the moon act at once. */
'use strict';
if (document.documentElement.classList.contains('be-con-portada')) {
  const atCover = () => !location.hash || location.hash === '#' || /[#&]portada=1(&|$)/.test(location.hash);
  // The entry of the landing page, numbered and named as BE.historia does (js/visit-history.js), or the one it already has.
  // The name goes in the list of the tab too: after an early tap, that is where the button reads «Atrás: la portada».
  const mine = !history.state?.visit && { visit: Date.now().toString(36), step: 0, name: 'la portada' };
  history.replaceState(mine || history.state, '', /portada=1/.test(location.hash) ? location.href : '#portada=1');
  if (mine) {
    try {
      const key = 'biblical-atlas:visitas', visits = JSON.parse(sessionStorage.getItem(key) || '[]');
      sessionStorage.setItem(key, JSON.stringify([...visits, [mine.visit, [mine.name]]]));
    } catch { /* no storage: «la vista anterior» */ }
  }
  const $ = (q) => document.querySelector(q);
  const DEFAULT_VIEW = '#t=50.3000';   // «Ver en el mapa» with an empty box, as in portada.js

  const paint = () => {
    const note = $('#portada-aviso'), to = atCover() ? null : location.hash;
    const failed = note.querySelector('[data-atlas-reload]');   // js/fresh.js: it stays until a load works
    $('#vista-portada [aria-busy]')?.removeAttribute('aria-busy');
    if (failed) return;
    note.textContent = to ? window.BE?.t?.('start.opening', 'Abriendo el mapa…') ?? 'Abriendo el mapa…' : '';
    if (to) (to.startsWith('#q=') || to === DEFAULT_VIEW ? $('[data-p="ir"]') : [...document.querySelectorAll('#vista-portada a')].find((a) => a.hash === to))?.setAttribute('aria-busy', 'true');
  };
  let leaving = false, next = null, weeks = 0;
  /** The address asked for, in the entry after the landing page's: a second one takes the place of the first. */
  const open = (href) => {
    if (leaving) { next = href; return; }
    if (atCover()) {
      if (window.BE?.historia) BE.historia.empujar();
      else history.pushState({ visit: history.state.visit, step: history.state.step + 1, name: null }, '');
    }
    history.replaceState(history.state, '', href);
    paint();
  };
  /** Back to the landing page: something is typed, or Escape. */
  const leave = () => { if (!atCover() && !leaving) { leaving = true; history.back(); } };
  const SETTINGS = { letra: 'letra-grande', reunion: 'reunion' };
  const listeners = {
    click(e) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.('#vista-portada a[href^="#"]'), b = e.target.closest?.('#vista-portada button');
      if (a) { e.preventDefault(); open(a.hash); }
      if (!window.BE?.week) weeks += +(b?.dataset.weekStep || 0);
      const name = !window.BE?.portada && SETTINGS[b?.dataset.p];
      if (!name) return;
      const on = document.documentElement.classList.toggle(`be-${name}`);
      b.setAttribute('aria-pressed', on);
      try { localStorage.setItem(`biblical-atlas:pref:${name}`, on ? '1' : '0'); } catch { /* no storage */ }
    },
    submit(e) {
      e.preventDefault();
      const q = $('#portada-q').value.trim();
      open(q ? `#q=${encodeURIComponent(q)}` : DEFAULT_VIEW);
    },
    input: leave,
    keydown(e) { if (e.key === 'Escape' && !atCover()) { e.preventDefault(); e.stopPropagation(); leave(); } },
    popstate() {
      leaving = false;
      const href = next;
      next = null;
      if (href) setTimeout(() => open(href)); else paint();   // after BE.historia has read this entry
    },
  };
  for (const [type, f] of Object.entries(listeners)) window.addEventListener(type, f, true);
  window.atlasEarly = {
    open, paint,
    /** The weeks the arrows asked for before js/week.js could answer. */
    weeks: () => weeks,
    /** The data are there: portada.js answers from here on. Gives the control that was pressed (its data-p). */
    stop() {
      for (const [type, f] of Object.entries(listeners)) window.removeEventListener(type, f, true);
      const pressed = $('#vista-portada [aria-busy]')?.dataset.p;
      $('#vista-portada [aria-busy]')?.removeAttribute('aria-busy');
      $('#portada-aviso').textContent = '';
      return pressed;
    },
  };
}
