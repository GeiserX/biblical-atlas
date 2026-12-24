/* biblical-atlas · before first paint: meeting mode, large text, returning visitor, a reader without Spanish (the line in
   English of the landing page), landing page visibility and, on a phone, whether the time line is one line at the bottom (js/linea.js, css/linea.css).
   Loaded synchronously in <head> so the page never flashes light or shows an empty map before the landing page. */
'use strict';
(() => {
  const r = document.documentElement;
  let open = /[#&]linea=grande(&|$)/.test(location.hash);
  try {
    if (localStorage.getItem('biblical-atlas:pref:reunion') === '1') r.classList.add('be-reunion');
    if (localStorage.getItem('biblical-atlas:pref:letra-grande') === '1') r.classList.add('be-letra-grande');
    if (localStorage.getItem('biblical-atlas:ultima')) r.classList.add('be-vuelve');
    if (localStorage.getItem('biblical-atlas:pref:linea-abierta') === '1') open = true;
  } catch { /* no storage */ }
  if (navigator.languages?.length && !navigator.languages.some((l) => /^es\b/i.test(l))) r.classList.add('be-no-spanish');
  if (!open) r.classList.add('be-linea-plegada');
  // Without a hash, or with #portada=1, the site opens on the landing page (portada.js). With a hash, on that view.
  if (!location.hash || location.hash === '#' || /[#&]portada=1(&|$)/.test(location.hash)) r.classList.add('be-con-portada');
})();
