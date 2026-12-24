/* biblical-atlas · el modo reunión en «Acerca de» y en el calendario: la misma clase en <html> (be-reunion), la misma
   preferencia guardada y la misma luna que en el mapa (index.html y base.js, ponerPreferencia). Va en <head> sin defer:
   pone la clase antes del primer pintado, así la página no sale clara un instante. Script clásico: estas páginas abren
   también desde file://. Los colores de los dos temas están en kit/tokens.css. La letra grande (be-letra-grande) se pone
   igual; su botón, que solo tiene el calendario, está en js/calendario.js. */
'use strict';
(() => {
  const CLAVE = 'biblical-atlas:pref:reunion', CLAVE_LETRA = 'biblical-atlas:pref:letra-grande', raiz = document.documentElement;
  try {
    if (localStorage.getItem(CLAVE) === '1') raiz.classList.add('be-reunion');
    if (localStorage.getItem(CLAVE_LETRA) === '1') raiz.classList.add('be-letra-grande');
  } catch { /* sin almacenamiento */ }
  // De vuelta con Atrás, el navegador puede dar la página tal como se dejó, y en la otra se cambió la elección. Lo que no
  // está guardado se queda como está.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    for (const [clave, clase] of [[CLAVE, 'be-reunion'], [CLAVE_LETRA, 'be-letra-grande']]) {
      let v = null;
      try { v = localStorage.getItem(clave); } catch { /* sin almacenamiento */ }
      if (v !== null) raiz.classList.toggle(clase, v === '1');
    }
  });
  addEventListener('DOMContentLoaded', () => {
    const b = document.getElementById('reunion-boton');
    if (!b) return;
    const pintar = () => {
      const on = raiz.classList.contains('be-reunion');
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? 'Salir del modo reunión: vuelve el fondo claro' : 'Modo reunión: fondo oscuro, brillo bajo y sin animaciones';
    };
    b.addEventListener('click', () => {
      const on = !raiz.classList.contains('be-reunion');
      raiz.classList.toggle('be-reunion', on);
      try { localStorage.setItem(CLAVE, on ? '1' : '0'); } catch { /* sin almacenamiento */ }
    });
    new MutationObserver(pintar).observe(raiz, { attributes: true, attributeFilter: ['class'] });
    pintar();
  });
})();
