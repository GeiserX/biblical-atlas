/* biblical-atlas · lo guardado con el prefijo anterior se junta con el nuevo. Script clásico, cargado después de
   fundir-claves.js y antes que cualquier otro que lea el almacenamiento (index.html): cuando notes.js, linea.js o la
   cabecera miran sus claves, ya están juntadas.
   Junta con fundirClaves: nunca borra una clave antigua ni pisa una nueva; las notas se juntan por ficha y los
   marcadores y los capítulos leídos se unen. La marca «biblical-atlas:migrado» guarda una huella (longitud y resumen)
   de cada clave antigua ya juntada: una clave antigua sin cambios no se vuelve a juntar, así que no vuelve lo que la
   persona quitó a propósito, y una que cambió después (una pestaña abierta con la versión anterior, una copia que no
   cupo) se junta en la carga siguiente. De las notas guarda además la huella de cada una («notes:each»): si cambia una,
   se junta esa y no vuelve otra que aquí se borró. Las notas de una versión del sitio que esta no conoce no se tocan:
   las antiguas se apartan enteras. Si una escritura falla (sin sitio), su marca no cambia y la carga siguiente lo
   reintenta; juntar dos veces lo mismo no escribe nada. Un almacenamiento bloqueado no para la página. */
'use strict';
/** Una clave libre para apartar una copia, con la fecha de ahora: la de otra copia del mismo instante no se pisa. La usa
    también notes.js. */
function claveLibre(almacen, prefijo, ms) {
  let k = prefijo + new Date(ms).toISOString();
  while (almacen.getItem(k) !== null) k = prefijo + new Date(++ms).toISOString();
  return k;
}
window.claveLibre = claveLibre;
function migrarClaves(almacen, fundir, ahora) {
  const ANTES = 'biblical-earth:';
  const AHORA = 'biblical-atlas:';
  const MARCA = AHORA + 'migrado';
  const APARTE = 'notes:unreadable:';
  // Huella de un valor: longitud y FNV-1a de 32 bits. Basta para ver que una clave cambió.
  const huella = (s) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return `${s.length}:${(h >>> 0).toString(36)}`;
  };
  const parse = (s) => { try { return JSON.parse(s); } catch { return undefined; } };
  const esNotas = (o) => !!o && typeof o === 'object' && !!o.notes && typeof o.notes === 'object' && !Array.isArray(o.notes);
  // Lo que esta versión sabe leer y escribir (notes.js, VERSION y FORMATS); lo demás no se mezcla.
  const legible = (o) => esNotas(o) && o.version === 1 && (o.format === 'biblical-atlas-notes' || o.format === 'biblical-earth-notes');   // nombre-fijo
  const tiene = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const parseObj = (s) => {
    const o = parse(s);
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  };
  try {
    if (typeof fundir !== 'function') return 0;
    // Primero se recogen las claves y luego se escribe: escribir cambia el orden de key(i).
    const claves = [];
    for (let i = 0; i < almacen.length; i++) claves.push(almacen.key(i));
    const viejas = {};
    const actual = {};
    for (const k of claves) {
      if (typeof k !== 'string') continue;
      const v = almacen.getItem(k);
      if (v === null) continue;
      if (k.startsWith(ANTES)) viejas[k.slice(ANTES.length)] = v;
      else if (k.startsWith(AHORA)) actual[k.slice(AHORA.length)] = v;
    }
    const vistas = parseObj(actual.migrado);
    const huellas = {};
    const cambiadas = {};
    for (const [sufijo, v] of Object.entries(viejas)) {
      huellas[sufijo] = huella(v);
      if (sufijo !== 'notes' && vistas[sufijo] !== huellas[sufijo]) cambiadas[sufijo] = v;
    }
    const cadaUna = vistas['notes:each'];
    const conocidas = cadaUna && typeof cadaUna === 'object' && !Array.isArray(cadaUna) ? cadaUna : null;
    const hayNotasViejas = tiene(viejas, 'notes') && (vistas.notes !== huellas.notes || !conocidas);
    if (!Object.keys(cambiadas).length && !hayNotasViejas) return 0;

    let escritas = 0;
    let fallos = 0;
    for (const [sufijo, v] of Object.entries(fundir(actual, cambiadas, ahora))) {
      try { almacen.setItem(AHORA + sufijo, v); escritas++; } catch { fallos++; }
    }

    let notasOk = true;
    let cada = conocidas;
    if (hayNotasViejas) {
      const rawOld = viejas.notes;
      const apartarUnaVez = (raw) => {
        const ya = Object.keys(actual).some((k) => k.startsWith(APARTE) && actual[k] === raw);
        if (ya) return true;
        const k = claveLibre(almacen, AHORA + APARTE, Date.parse(ahora || '') || Date.now());
        try {
          almacen.setItem(k, raw);
          if (almacen.getItem(k) !== raw) return false;
          actual[k.slice(AHORA.length)] = raw;
          escritas++;
          return true;
        } catch { return false; }
      };
      const escribirNotas = (payload) => {
        try {
          // Otra pestaña las guardó después de leerlas aquí: no se pisan, y la carga siguiente junta con las suyas.
          if (almacen.getItem(AHORA + 'notes') !== (actual.notes ?? null)) return false;
          almacen.setItem(AHORA + 'notes', payload);
          if (almacen.getItem(AHORA + 'notes') !== payload) return false;
          actual.notes = payload;
          escritas++;
          return true;
        } catch { return false; }
      };

      const v = parse(rawOld);
      const l = actual.notes != null ? parse(actual.notes) : null;
      const huellasDe = (o) => Object.fromEntries(Object.entries(o.notes).map(([k, n]) => [k, huella(JSON.stringify(n))]));
      if (vistas.notes === huellas.notes) {
        // Esta copia exacta ya se juntó, con una versión que no apuntaba cada nota: lo que falte aquí se borró y lo
        // distinto se editó.
        cada = legible(v) ? huellasDe(v) : {};
      } else if (!legible(v) || (actual.notes != null && !legible(l))) {
        notasOk = apartarUnaVez(rawOld);
        cada = conocidas || {};
      } else {
        const nuevas = huellasDe(v);
        const baseNotes = l ? { ...l.notes } : {};
        const clashing = {};
        let changed = false;
        let filtered = false;
        for (const [k, n] of Object.entries(v.notes)) {
          // Ya se juntó tal cual: si aquí falta, se borró; si es distinta, se editó.
          if (conocidas && tiene(conocidas, k) && conocidas[k] === nuevas[k]) { filtered = true; continue; }
          const oldAt = Date.parse(n?.updated || n?.created || '');
          // Una nota borrada deja la fecha de su borrado en su sitio (notes.js, remove).
          const borrada = tiene(baseNotes, k) && typeof baseNotes[k]?.text !== 'string' && Date.parse(baseNotes[k]?.deleted || '');
          if (!tiene(baseNotes, k) || borrada) {
            if (borrada && !(oldAt > borrada)) {
              // Si es otra versión que la que se juntó, aquí no se vio al borrar: ni vuelve ni se pierde.
              if (conocidas && tiene(conocidas, k)) clashing[k] = n;
              filtered = true;
              continue;
            }
            baseNotes[k] = n;
            changed = true;
          } else if (baseNotes[k]?.text !== n?.text) {
            clashing[k] = n;   // la nota de aquí no cambia: la otra versión se aparta para descargarla
          }
        }
        if (changed) notasOk = escribirNotas(!l && !filtered ? rawOld : JSON.stringify({ ...(l || v), notes: baseNotes }));
        if (notasOk && Object.keys(clashing).length) {
          notasOk = apartarUnaVez(JSON.stringify({ format: v.format, version: v.version, notes: clashing }));
        }
        cada = { ...conocidas, ...nuevas };
      }
    }

    // Las notas llevan su propia marca: si otra clave no cupo, las ya juntadas no se vuelven a juntar.
    const { notes: huellaNotas, ...otras } = huellas;
    const marcaFinal = { ...vistas, ...(fallos || !notasOk ? {} : otras) };
    if (notasOk && huellaNotas) { marcaFinal.notes = huellaNotas; marcaFinal['notes:each'] = cada; }
    // Otra pestaña la cambió después de leerla aquí: vale la suya, y de esta solo se añade lo que allí falta.
    const deOtra = almacen.getItem(MARCA);
    if (deOtra !== (actual.migrado ?? null)) {
      const suya = parseObj(deOtra);
      const cadaSuya = suya['notes:each'];
      if (cadaSuya || marcaFinal['notes:each']) marcaFinal['notes:each'] = { ...marcaFinal['notes:each'], ...cadaSuya };
      for (const [k, v] of Object.entries(suya)) if (k !== 'notes:each') marcaFinal[k] = v;
    }
    const marca = JSON.stringify(marcaFinal);
    if (marca !== '{}' && marca !== deOtra) almacen.setItem(MARCA, marca);
    return escritas;
  } catch { return 0; }
}
try { migrarClaves(window.localStorage, window.fundirClaves); } catch { /* sin almacenamiento */ }
