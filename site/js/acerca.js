/* biblical-atlas · «Acerca de»: keeps the return link to the view (?desde=…, ?datos=…, ?volver=atras)
   and displays the deployed data date from data.core.json (already precached for offline use). */
'use strict';
(() => {
  const q = new URLSearchParams(location.search);
  const desde = q.get('desde');
  window.BEVolver?.iniciar(q.get('volver') === 'atras');
  q.delete('desde');
  q.delete('volver');
  const datos = String(q) ? `?${q}` : '';
  document.querySelectorAll('[data-volver]').forEach((a) => { a.href = `index.html${datos}${desde ? `#${desde}` : ''}`; });
  document.querySelectorAll('[data-calendario]').forEach((a) => { a.href = `calendario.html${datos}${desde ? `#desde=${encodeURIComponent(desde)}` : ''}`; });

  const verEl = document.getElementById('acerca-version');
  if (!verEl) return;
  const showDate = (iso) => {
    if (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      // «23 dic. 2026», como el pie del mapa.
      const [y, m, d] = iso.split('-');
      verEl.textContent = `Datos del ${+d} ${'ene. feb. mar. abr. may. jun. jul. ago. sept. oct. nov. dic.'.split(' ')[m - 1]} ${y}`;
    }
  };
  if (location.protocol === 'file:') {
    // The local copy cannot fetch: the date is in data.js, as for the map.
    const s = document.createElement('script');
    s.src = 'data.js';
    s.onload = () => showDate(window.BIBLICAL_ATLAS_DATA?.generado);
    document.head.append(s);
    return;
  }
  fetch('data.core.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => { if (d?.generado) showDate(d.generado); })
    .catch(() => { /* offline without core cache */ });
})();
