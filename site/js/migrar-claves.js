/* biblical-atlas · lo guardado con el prefijo anterior se junta con el nuevo. Script clásico, cargado después de
   fundir-claves.js y antes que cualquier otro que lea el almacenamiento (index.html): cuando notes.js, linea.js o la
   cabecera miran sus claves, ya están juntadas.
   Junta con fundirClaves: nunca borra una clave antigua ni pisa una nueva; las notas se juntan por ficha y los
   marcadores y los capítulos leídos se unen. La marca «biblical-atlas:migrado» guarda una huella (longitud y resumen)
   de cada clave antigua ya juntada: una clave antigua sin cambios no se vuelve a juntar, así que no vuelve lo que la
   persona quitó a propósito, y una que cambió después (una pestaña abierta con la versión anterior, una copia que no
   cupo) se junta en la carga siguiente. Si una escritura falla (sin sitio), la marca no cambia y la carga siguiente lo
   reintenta; juntar dos veces lo mismo no escribe nada. Un almacenamiento bloqueado no para la página. */
'use strict';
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
    let vistas;
    try { vistas = JSON.parse(actual.migrado ?? '{}'); } catch { vistas = {}; }
    if (!vistas || typeof vistas !== 'object' || Array.isArray(vistas)) vistas = {};
    const huellas = {};
    const cambiadas = {};
    for (const [sufijo, v] of Object.entries(viejas)) {
      huellas[sufijo] = huella(v);
      if (sufijo !== 'notes' && vistas[sufijo] !== huellas[sufijo]) cambiadas[sufijo] = v;
    }
    const hayNotasViejas = Object.prototype.hasOwnProperty.call(viejas, 'notes');
    if (!Object.keys(cambiadas).length && !hayNotasViejas) return 0;

    let escritas = 0;
    let fallos = 0;
    for (const [sufijo, v] of Object.entries(fundir(actual, cambiadas, ahora))) {
      try { almacen.setItem(AHORA + sufijo, v); escritas++; } catch { fallos++; }
    }

    if (hayNotasViejas) {
      const rawOld = viejas.notes;
      const fp = huellas.notes;
      const ts = ahora || new Date().toISOString();
      const apartarUnaVez = (raw) => {
        const ya = Object.keys(actual).some((k) => k.startsWith(APARTE) && actual[k] === raw);
        if (ya) return true;
        const k = AHORA + APARTE + ts;
        try {
          almacen.setItem(k, raw);
          if (almacen.getItem(k) !== raw) return false;
          actual[APARTE + ts] = raw;
          escritas++;
          return true;
        } catch { return false; }
      };
      const escribirNotas = (payload) => {
        try {
          almacen.setItem(AHORA + 'notes', payload);
          if (almacen.getItem(AHORA + 'notes') !== payload) return false;
          actual.notes = payload;
          escritas++;
          return true;
        } catch { return false; }
      };

      let notasOk = true;
      if (vistas.notes === fp) {
        // Esta copia exacta ya se migró antes: lo que falte en la clave nueva se borró y lo distinto se editó.
        notasOk = true;
      } else {
        const v = parse(rawOld);
        const l = actual.notes != null ? parse(actual.notes) : null;
        if (!esNotas(v)) {
          notasOk = apartarUnaVez(rawOld);
        } else if (actual.notes != null && !esNotas(l)) {
          notasOk = apartarUnaVez(rawOld);
        } else {
          const deleted = parseObj(actual['notes:deleted']);
          const baseNotes = l ? { ...l.notes } : {};
          let changed = false;
          let clash = false;
          let filtered = false;
          for (const [k, n] of Object.entries(v.notes)) {
            const delAt = Date.parse(deleted[k] || '');
            const oldAt = Date.parse(n?.updated || n?.created || '');
            if (!Object.prototype.hasOwnProperty.call(baseNotes, k)) {
              if (!Number.isNaN(delAt) && (Number.isNaN(oldAt) || delAt >= oldAt)) {
                filtered = true;
                continue;
              }
              baseNotes[k] = n;
              changed = true;
            } else if (baseNotes[k]?.text !== n?.text) {
              const newAt = Date.parse(baseNotes[k]?.updated || baseNotes[k]?.created || '');
              if (!Number.isNaN(oldAt) && !Number.isNaN(newAt) && oldAt > newAt) {
                baseNotes[k] = {
                  ...baseNotes[k],
                  text: `${baseNotes[k].text}\n\n[Versión de otra pestaña]\n${n.text}`,
                  updated: n.updated,
                };
                changed = true;
              } else {
                clash = true;
              }
            }
          }
          if (changed) {
            const payload = !l && !filtered ? rawOld : JSON.stringify({ ...(l || v), notes: baseNotes });
            if (!escribirNotas(payload)) notasOk = false;
          }
          if (notasOk && clash && !apartarUnaVez(rawOld)) notasOk = false;
        }
      }
      if (notasOk) {
        try { almacen.removeItem(ANTES + 'notes'); } catch { /* si no se puede borrar, la marca evita repetir */ }
      } else {
        fallos++;
      }
    }

    if (!fallos) {
      const marcaFinal = { ...vistas, ...huellas };
      almacen.setItem(MARCA, JSON.stringify(marcaFinal));
    }
    return escritas;
  } catch { return 0; }
}
try { migrarClaves(window.localStorage, window.fundirClaves); } catch { /* sin almacenamiento */ }
try {
  window.addEventListener?.('storage', (e) => {
    if (e?.key === 'biblical-earth:notes') migrarClaves(window.localStorage, window.fundirClaves);
  });
} catch { /* sin eventos */ }
