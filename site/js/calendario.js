/* biblical-atlas · página «El calendario»: la explicación y la tabla de los meses salen de los datos (calendario.explicacion
   y calendario.meses), que van en el núcleo, y los títulos y enlaces de sus fuentes, del detalle. Los carga
   js/data-chunks.js, como en index.html: pide los dos a la vez, pinta con el núcleo en cuanto llega y otra vez con las
   fuentes cuando llega el detalle. Sin conexión basta el núcleo, que el service worker guarda al instalarse; si el
   detalle no llega, la lista de fuentes lo dice. Script clásico, sin módulos: la página también abre desde file://,
   donde carga data.js. */
'use strict';
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const safeHref = (url) => (typeof url === 'string' && /^https:\/\//i.test(url) ? url : null);
  const fmtAnio = (y) => (y > 0 ? `${y} e.c.` : `${1 - y} a.e.c.`);
  const EXTERNO = 'target="_blank" rel="noopener"';

  // Letra grande: js/tema.js pone la clase antes del primer pintado; aquí solo el botón que la alterna.
  const CLAVE_LETRA = 'biblical-atlas:pref:letra-grande';
  const letraBtn = document.getElementById('letra-boton');
  if (letraBtn) {
    const raiz = document.documentElement;
    const pintarLetra = () => {
      const on = raiz.classList.contains('be-letra-grande');
      letraBtn.setAttribute('aria-pressed', String(on));
      letraBtn.title = on ? 'Letra normal' : 'Letra grande';
    };
    letraBtn.addEventListener('click', () => {
      const on = !raiz.classList.contains('be-letra-grande');
      raiz.classList.toggle('be-letra-grande', on);
      try { localStorage.setItem(CLAVE_LETRA, on ? '1' : '0'); } catch { /* sin almacenamiento */ }
    });
    new MutationObserver(pintarLetra).observe(raiz, { attributes: true, attributeFilter: ['class'] });   // también la cambia js/tema.js, de vuelta con Atrás
    pintarLetra();
  }

  // «Volver al mapa» vuelve a la vista desde la que se llegó (#desde=…) y con los mismos datos de prueba (?datos=…). Con
  // volver=atras, si el mapa está justo detrás, vuelve como el Atrás del navegador (js/volver.js).
  const desde = new URLSearchParams(location.hash.slice(1)).get('desde');
  window.BEVolver?.iniciar(new URLSearchParams(location.hash.slice(1)).get('volver') === 'atras');
  document.querySelectorAll('[data-volver]').forEach((a) => { a.href = `index.html${location.search}${desde ? `#${desde}` : ''}`; });
  // «Acerca de» recibe la vista en ?desde=…: su # es la sección.
  document.querySelectorAll('[data-acerca]').forEach((a) => {
    const q = new URLSearchParams(location.search);
    if (desde) q.set('desde', desde);
    a.href = `acerca.html${String(q) ? `?${q}` : ''}`;
  });

  // Los hechos de calendario.explicacion, por temas. Un id que no esté aquí va al primer tema.
  const TEMAS = [
    ['el-mes-y-el-ano', 'El mes y el año', ['mes-lunar', 'mes-anadido', 'ciclo-de-19-anos', 'anio-sagrado', 'anio-civil', 'antes-del-exodo', 'nombres-por-epoca', 'dia-hebreo', 'en-tiempos-de-jesus']],
    ['nuestros-meses', 'Nuestros meses', ['equivalencias', 'calendario-juliano', 'calendario-gregoriano']],
    ['otras-naciones', 'Otras naciones de la Biblia', ['egipto', 'babilonia']],
  ];

  /** Pinta la página con `D`. `fuentes` dice cómo están las fuentes: 'listas' (llegó el detalle), null (aún no) o el
      error con que falló. Sin el detalle, el núcleo trae cada fuente sin su enlace: no se enlaza ninguna. */
  function pintar(D, fuentes) {
    const cal = D.calendario || {};
    const F = D.fuentes || {};
    const usadas = new Set();
    const nombreFuente = (f) => (/^Perspicacia/.test(f.obra || '') ? `Perspicacia «${f.titulo}»` : f.titulo);
    const enlaces = (ids) => (ids || []).filter((id) => safeHref(F[id]?.url)).map((id) => {
      usadas.add(id);
      return `<a href="${esc(safeHref(F[id].url))}" ${EXTERNO}>${esc(nombreFuente(F[id]))}</a>`;
    }).join(' · ');

    const hechos = cal.explicacion || [];
    const temas = TEMAS.map(([id, titulo, ids]) => ({ id, titulo, hechos: ids.map((x) => hechos.find((h) => h.id === x)).filter(Boolean) }));
    for (const h of hechos) if (!TEMAS.some(([, , ids]) => ids.includes(h.id))) temas[0].hechos.push(h);
    const hecho = (h) => `<article class="cal-hecho" id="${esc(h.id)}">
      <h3>${esc(h.titulo)}${h.estado === 'pendiente' ? ' <span class="be-tier be-tier--unverified">Sin verificar</span>' : ''}</h3>
      <p>${esc(h.texto)}</p>
      <p class="cal-fuentes">${enlaces(h.fuentes)}</p>
      ${h.razon ? `<details class="cal-por-que"><summary>Por qué lo decimos</summary><p>${esc(h.razon)}</p></details>` : ''}
    </article>`;

    // La tabla de los meses: año sagrado desde Nisán (Éx 12:2) y civil desde Tisri, siete meses después.
    const meses = [...(cal.meses || [])].sort((a, b) => a.orden - b.orden);
    const civil = (o) => (o > 12 ? '<span class="cal-nada" title="Veadar no tiene número en el año civil">·</span>' : String(o >= 7 ? o - 6 : o + 6));
    const epoca = (n) => (n.hasta != null && n.desde == null ? `hasta c. ${fmtAnio(n.hasta)}` : n.desde != null && n.hasta == null ? `desde c. ${fmtAnio(n.desde)}` : n.desde != null ? `c. ${fmtAnio(n.desde)} - ${fmtAnio(n.hasta)}` : '');
    const fila = (m) => {
      const nombres = (m.nombres && m.nombres.length ? m.nombres : [{ nombre: m.nombre }]);
      const ids = [...new Set([...(m.fuentes || []), ...nombres.flatMap((n) => n.fuentes || []), ...(m.fiestas || []).flatMap((f) => f.fuentes || [])])];
      const fiestas = (m.fiestas || []).map((f) => `<li><b>${f.desde}${f.hasta != null && f.hasta !== f.desde ? `-${f.hasta}` : ''}</b> ${esc(f.nombre)}${f.instituida != null ? ` <span class="cal-epoca" title="${esc(f.razon || '')}">desde ${f.estado === 'pendiente' ? 'c. ' : ''}${esc(fmtAnio(f.instituida))}</span>` : ''}</li>`).join('');
      return `<tr role="row" id="mes-${esc(m.id)}"${m.id === 'veadar' ? ' class="cal-anadido"' : ''}>
      <td role="cell" class="cal-num" data-t="Año sagrado">${m.orden > 12 ? '13' : m.orden}</td>
      <td role="cell" class="cal-num" data-t="Año civil">${civil(m.orden)}</td>
      <td role="cell" class="cal-nombres" data-t="Mes">${nombres.map((n) => `<div class="cal-nombre"><b>${esc(n.nombre)}</b>${epoca(n) ? ` <span class="cal-epoca">${esc(epoca(n))}</span>` : ''}${n.nota ? `<small>${esc(n.nota)}</small>` : ''}</div>`).join('')}${m.nota ? `<small>${esc(m.nota)}</small>` : ''}</td>
      <td role="cell" data-t="Más o menos">${esc(m.equivale || '')}</td>
      <td role="cell" data-t="Fiestas">${fiestas ? `<ul class="cal-fiestas">${fiestas}</ul>` : '<span class="cal-nada">·</span>'}</td>
      <td role="cell" data-t="Tiempo y campo">${m.clima ? `<div>${esc(m.clima)}</div>` : ''}${m.campo ? `<div class="cal-campo">${esc(m.campo)}</div>` : ''}</td>
      <td role="cell" class="cal-fuentes" data-t="Fuentes">${enlaces(ids)}</td>
    </tr>`;
    };

    const secciones = [
      ...temas.filter((t) => t.hechos.length).map((t) => ({ id: t.id, titulo: t.titulo, html: `<div class="cal-hechos">${t.hechos.map(hecho).join('')}</div>` })),
      { id: 'los-meses', titulo: 'Los meses, uno a uno', html: `
      <p>En el orden del año sagrado, que empezaba en Nisán. El año civil empezaba en Tisri, el séptimo mes del sagrado: en el civil, Tisri es el 1 y Nisán el 7. Veadar solo existía en los años que llevaban un mes de más.</p>
      <div class="cal-tabla-marco"><table class="cal-tabla" role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader" title="Año sagrado, desde Nisán">Sagrado</th><th scope="col" role="columnheader" title="Año civil, desde Tisri">Civil</th><th scope="col" role="columnheader">Mes y sus nombres</th><th scope="col" role="columnheader">Más o menos</th><th scope="col" role="columnheader">Fiestas</th><th scope="col" role="columnheader">Tiempo y campo</th><th scope="col" role="columnheader">Fuentes</th></tr></thead>
        <tbody role="rowgroup">${meses.map(fila).join('')}</tbody>
      </table></div>` },
      { id: 'en-la-linea', titulo: 'Cómo los pone la línea de tiempo', html: `
      <p>Nadie sabe hoy en qué día exacto empezó cada mes de la Biblia. La línea de tiempo los pone con un cálculo nuestro, y por eso sus fechas de mes y de día llevan «c.».</p>
      <ul class="cal-reglas">
        <li>Cada mes empieza con una luna nueva media, una cada 29 días, 12 horas y 44 minutos, lo que dura de media una lunación según Perspicacia «Calendario».</li>
        <li>Nisán empieza con la luna nueva más cercana al equinoccio de primavera, hacia el 21 de marzo, como explica Perspicacia «Nisán», párr. 3. Si hasta el Nisán siguiente caben trece lunas, ese año lleva Veadar.</li>
        <li>El día hebreo empieza a las seis de la tarde, hacia la puesta del sol (Perspicacia «Día»). En la escala de días, la franja sombreada son las horas entre la puesta del sol y nuestra medianoche: ya son el día hebreo siguiente.</li>
        <li>Los nombres siguen la época. Hasta el regreso del exilio, en 537 a.e.c., la línea usa Abib, Ziv, Etanim y Bul. Los meses que la Biblia de entonces nombra solo por su número llevan su nombre posterior en cursiva.</li>
        <li>Cuando un mes no cabe, la línea escribe su inicial. Al tocarlo, o al tocar un nombre en cursiva, un aviso da el nombre entero y su época.</li>
        <li>Nuestros meses son el calendario gregoriano aplicado hacia atrás, sin años bisiestos. Solo sirven para orientarse.</li>
        <li>Cada fiesta sale solo desde el año en que se instituyó: la Pascua desde la salida de Egipto, la Dedicación desde 165 a.e.c. La tabla de arriba da ese año con sus fuentes.</li>
      </ul>
      <p>El selector «Meses» de la línea elige qué se ve: los dos calendarios, solo el nuestro o solo el hebreo.</p>` },
    ];
    const lista = [...usadas].map((id) => F[id]).sort((a, b) => nombreFuente(a).localeCompare(nombreFuente(b), 'es'));
    const aviso = fuentes === 'listas' ? ''
      : fuentes ? '<p class="be-muted" role="status">No se pudieron cargar los enlaces a las fuentes. <button type="button" class="be-btn be-btn--sm" data-cal-reintentar-fuentes>Volver a intentarlo</button></p>'
        : '<p class="be-muted" role="status" aria-busy="true">Cargando las fuentes…</p>';
    secciones.push({ id: 'fuentes', titulo: 'Fuentes', html: `<p>Cada dato de esta página enlaza a una de estas publicaciones. Pulsa una para leerla entera.</p>${aviso}
    <ul class="cal-lista-fuentes">${lista.map((f) => {
      const href = safeHref(f.url);
      return href ? `<li><a href="${esc(href)}" ${EXTERNO}>${esc(f.titulo)}</a><span>${esc(f.obra)}</span></li>` : `<li><span>${esc(f.titulo)}</span><span>${esc(f.obra)}</span></li>`;
    }).join('')}</ul>` });

    document.getElementById('indice').innerHTML = secciones.map((s) => `<li><a href="#${s.id}">${esc(s.titulo)}</a></li>`).join('');
    const abiertos = [...document.querySelectorAll('.cal-hecho:has(> .cal-por-que[open])')].map((x) => x.id);
    document.getElementById('contenido').innerHTML = secciones.map((s) => `<section id="${s.id}"><h2>${esc(s.titulo)}</h2>${s.html}</section>`).join('');
    for (const id of abiertos) document.getElementById(id).querySelector('.cal-por-que').open = true;   // lo que se estaba leyendo sigue abierto
    document.querySelector('[data-cal-reintentar-fuentes]')?.addEventListener('click', () => {
      // Un despliegue cayó entre las dos descargas (js/data-chunks.js): solo sirve pedir también el núcleo.
      if (/versión nueva/.test(fuentes.message)) { location.reload(); return; }
      pintar(D, null);
      chunks.load().then(() => pintar(D, 'listas'), (err) => pintar(D, err));
    });
    // Con la página ya pintada, un ancla de la dirección (#mes-nisan, #dia-hebreo) lleva a su sitio. Al repintar con las
    // fuentes, el texto de encima crece: vuelve a llevar, salvo que quien lee ya se haya movido.
    if (scrollY === llevado) {
      const ancla = location.hash.slice(1);
      const mes = new URLSearchParams(ancla).get('mes');
      if (mes) document.getElementById(`mes-${mes}`)?.scrollIntoView();
      else if (ancla && !ancla.includes('=')) document.getElementById(ancla)?.scrollIntoView();
      llevado = scrollY;
    }
  }
  let llevado = scrollY;

  // Los datos, como en index.html (?datos=_local/…, file:// y una carpeta sin núcleo incluidos). load() pide el detalle a
  // la vez que el núcleo; desde file:// o sin núcleo, los datos ya vienen enteros y load() no espera a nada.
  const { chunks } = window.BE;
  const detalle = chunks.load();
  chunks.loadCore().then((D) => {
    let llego = false;
    detalle.then(() => pintar(D, 'listas'), (err) => pintar(D, err)).finally(() => { llego = true; });
    // Si el detalle ya está (file://, sin núcleo), una tarea después ya se ha pintado con él: nada que pintar dos veces.
    setTimeout(() => { if (!llego) pintar(D, null); });
  }, () => {
    const local = location.protocol === 'file:' ? ' Mira site/README.md para abrir el sitio en local.' : '';
    const box = document.getElementById('contenido');
    box.innerHTML = `<section role="alert"><h2>No se pudieron cargar los datos</h2><p>No se ha podido abrir el calendario. Comprueba tu conexión e inténtalo de nuevo.${local}</p><p><button type="button" class="be-btn" data-cal-reintentar>Volver a intentarlo</button></p></section>`;
    box.querySelector('[data-cal-reintentar]')?.addEventListener('click', () => location.reload());
  });
})();
