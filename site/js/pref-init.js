/* biblical-atlas · before first paint: meeting mode, large text, returning visitor and landing page visibility.
   Loaded synchronously in <head> so the page never flashes light or shows an empty map before the landing page. */
'use strict';
(() => {
  const r = document.documentElement;
  try {
    if (localStorage.getItem('biblical-atlas:pref:reunion') === '1') r.classList.add('be-reunion');
    if (localStorage.getItem('biblical-atlas:pref:letra-grande') === '1') r.classList.add('be-letra-grande');
    if (localStorage.getItem('biblical-atlas:ultima')) r.classList.add('be-vuelve');
  } catch { /* no storage */ }
  // Without a hash, or with #portada=1, the site opens on the landing page (portada.js). With a hash, on that view.
  if (!location.hash || location.hash === '#' || /[#&]portada=1(&|$)/.test(location.hash)) r.classList.add('be-con-portada');
})();
