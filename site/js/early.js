/* biblical-atlas · the landing page before the application (js/portada.js) is there: seconds on a slow phone. It writes the
   landing page's own history entry, so Back returns to it, and keeps the last thing asked for (a link, a button, the
   search) and says at once that it was heard. portada.js takes it with window.atlasEarly() and does it again, as if it
   were pressed then. What is typed stays in its box; typing drops what was asked before. */
'use strict';
if (document.documentElement.classList.contains('be-con-portada')) {
  if (!location.hash || location.hash === '#') history.replaceState(history.state, '', '#portada=1');
  let last = null, busy = null;
  const hear = (el, action, opens = true) => {
    busy?.removeAttribute('aria-busy');
    busy = el;
    last = action;
    el?.setAttribute('aria-busy', 'true');
    document.getElementById('portada-aviso').textContent = el && opens ? 'Abriendo el mapa…' : '';
  };
  const listeners = {
    click(e) {
      const el = e.target.closest?.('#vista-portada :is(a[href^="#"], button:not([type="submit"], [data-atlas-reload]))');
      if (!el || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      hear(el, () => el.click(), el.localName === 'a');
    },
    submit(e) {
      e.preventDefault();
      hear(e.submitter || e.target.querySelector('[type="submit"]'), () => e.target.requestSubmit());
    },
    input() { hear(null, null); },
  };
  for (const [type, f] of Object.entries(listeners)) document.addEventListener(type, f, true);
  /** The last thing asked for, or null. From here on portada.js answers. */
  window.atlasEarly = () => {
    for (const [type, f] of Object.entries(listeners)) document.removeEventListener(type, f, true);
    const action = last;
    hear(null, null);
    return action;
  };
}
