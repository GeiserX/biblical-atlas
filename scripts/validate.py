#!/usr/bin/env python3
"""Valida data/: esquema, fechas, identificadores, fuentes, razones, relaciones, sucesos y cobertura.

Uso:  python3 scripts/validate.py [--data DIR] [--links] [--strict] [--budget FICHERO]

--data DIR valida otra copia de los datos (por ejemplo, HEAD más los ficheros de un carril, en /tmp).
--links descarga cada URL una sola vez (GET, 0,5 s entre peticiones) y falla si alguna no da 200.
--strict hace que los avisos también fallen.
--budget FICHERO lee otro presupuesto de avisos (por defecto scripts/avisos-presupuesto.txt).

Un error sale con código 1. Un aviso (AVISO [código]) se escribe y sale con 0, salvo con --strict o cuando los avisos
de un código pasan de su presupuesto: entonces sale con 1 y escribe los avisos de ese código. Los códigos de
aviso y cuándo pasan a ser errores están en docs/investigacion/modelo.md, sección 13; el esquema, en ese mismo
documento y en docs/investigacion/README.md. El vocabulario de las relaciones es data/vocabulary.yaml.
"""
import argparse
import collections
import datetime
import math
import re
import string
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bible_coverage  # noqa: E402
import build  # noqa: E402
import formas  # noqa: E402
import languages  # noqa: E402
import video_lists  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
MAP = RAIZ / "scripts" / "migration" / "map.yaml"
TYPES = ["places", "people", "journeys", "letters", "events", "periods", "finds", "tours"]
OBRA_TNM = "La Biblia. Traducción del Nuevo Mundo (edición de estudio)"
CAPITULO = re.compile(r"^([a-z0-9]+(?:-[a-z0-9]+)*)-(\d+)$")

ID = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
DIA = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MAX_PALABRAS = 40
PRECISIONES = {"day", "month", "season", "year", "range"}
TIPOS_FECHA = {"anchored", "narrative", "derived"}
ESTACIONES = {"spring", "summer", "autumn", "winter"}
ESTADOS = {"verified", "pending"}
TIPOS_LUGAR = {"city", "region", "island", "province", "port", "cape", "mountain", "river", "sea", "lake", "desert",
               "valley", "plain", "country", "kingdom", "spring", "well"}
PRECISION_LUGAR = {"point", "zone", "uncertain"}
GEOMETRIAS = {"point", "zone", "strip"}
ESTADOS_CANDIDATO = {"certain", "favored_level_1", "tradition", "alternative", "level_2_only", "rejected_level_1"}
TIPOS_ENLACE = {"perspicacia", "bible", "video", "external"}
TIPOS_PERIODO = {"emperor", "governor", "power", "king", "era", "high_priest"}
CAMPOS_TEXTO = {"summary", "reason", "note", "change", "text", "explanation", "disambiguation", "unknown",
                "weather", "harvest", "kept_at", "caption", "inverse_caption", "group",
                "coord_note", "context_origin", "context_destination", "title", "question", "answer"}
RE_CUENTA_NUESTRA = re.compile(
    r"\b(?:cuenta nuestra|c[áa]lculo nuestro|calculado por nosotros|c[áa]lculo propio)\b",
    re.I,
)
RE_URL_TEXTO = re.compile(r"https?://\S+")
RE_SUCESO_ANCLA = re.compile(r"\bSuceso ancla:\s*([a-z0-9-]+)")
# Nombres de campo del esquema: quien lee la ficha no los conoce. Una palabra con guion bajo nunca es español; «roles» sí lo es,
# y solo es el campo en «en roles.», «campo roles», «sin roles:» o «roles va vacío».
RE_NOMBRE_DE_CAMPO = re.compile(
    r"(?<![\w/.:-])(\w*[^\W_]_\w+|\w+\.(?:py|yaml|json)|date\.\w+"
    r"|present|inferred|people|reason|places|mentions|companions|accompanies|after|kin|tie|ancestor|names|sources|certainty|possible"
    r"|(?<=en )roles(?=[.,;:)]|$)|(?<=campo )roles|(?<=sin )roles(?=[.,;:)]|$)|roles(?=:| (?:va |queda |está )?vacío))(?![\w-])", re.I
)
RE_CODIGO_AB = re.compile(r"\b([AB]\d+(?:-[A-Z])?)\b")
RE_CODIGO_ESTUDIO = re.compile(r"\b([Ee]studio\s+\d+)\b")
RE_COMUNIDAD = re.compile(
    r"\b(?:testigos\s+de\s+jehov[áa]|jehovah['’]s\s+witnesses|watch\s*tower|watchtower)\b",
    re.I,
)
IDENTIFICACIONES = {"certain", "uncertain"}
# Un año con su era: «537 a.e.c.», «c. 49-52 e.c.», «33 E.C.», «31 a.e.c.-14 e.c.».
RE_ANIO = re.compile(r"(?<!\d)(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?\s*(a\.\s*e\.\s*c\.|e\.\s*c\.)", re.I)

REQUERIDOS = {
    "places": ["id", "name", "names", "type", "lat", "lon", "precision", "coord_source", "coord_url",
               "summary", "reason", "sources", "links", "checked_on", "status"],
    "people": ["id", "name", "names", "summary", "reason", "sources", "links", "checked_on", "status"],
    "journeys": ["id", "name", "person", "reference", "date", "companions", "summary", "reason", "sources",
                 "checked_on", "status", "stops"],
    "letters": ["id", "book", "writer", "reference", "written_in", "date", "recipients", "context_origin",
                "context_destination", "reason", "sources", "links", "checked_on", "status"],
    "events": ["id", "title", "date", "places", "people", "passages", "summary", "reason", "sources",
               "checked_on", "status"],
    "periods": ["id", "name", "type", "date", "summary", "reason", "sources", "checked_on", "status"],
    "finds": ["id", "name", "found_at", "relates_to", "object_date", "summary", "reason", "sources",
              "checked_on", "status"],
    "tours": ["id", "title", "stops", "sources", "reason", "checked_on", "status"],
}
REQ_PARADA = ["order", "place", "reference", "date", "note", "reason", "sources", "checked_on", "status"]
# Claves opcionales de una parada. Una que no esté aquí ni en REQ_PARADA es una errata: `branches_form` dejaría en
# silencio un destino en paralelo como una etapa más de la línea.
OPCIONALES_PARADA = {"branches_from", "pass_by", "unknown_area"}
# Valores cerrados de `repeats` en un viaje: el texto dice que el viaje se hacía cada año (1Sa 1:3, Lu 2:41).
REPITE = {"yearly"}
# Un área desconocida (`unknown_area` de una parada sin `place`): las palabras de la fuente y, si la fuente lo da, el
# rumbo, uno de los ocho de la rosa. Las palabras son pocas (siete como mucho) porque son las de la fuente: así nunca
# llegan a la racha de ocho palabras copiadas.
RUMBOS = {"north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"}
CAMPOS_AREA = {"words", "direction", "guesses"}
# Una zona que conjeturamos para un área desconocida (`guesses`): una forma con su nombre, que nunca es lo que dice el
# texto. Su estado es siempre `conjecture`.
ESTADOS_CONJETURA = {"conjecture"}
MAX_PALABRAS_NOMBRE_ZONA = 6
# Cuán fuerte es una zona conjeturada: «probable» (lo que la fuente propone) o «posible» (lo que solo recoge o no
# descarta). Sin `strength`, probable.
FUERZAS_CONJETURA = {"probable", "possible"}
MAX_PALABRAS_AREA = 7
REQ_PARADA_RECORRIDO = ["sel", "t", "text", "passages"]
REQ_FUENTE = ["title", "work", "url", "level", "published", "checked_on"]
ESTRUCTURA_LIBRO = {"slug", "num", "name", "abbr", "forms", "spoken", "chapters"}
# Estructura opcional: el último versículo de cada capítulo y los que la TNM no incluye. No son hechos: sin fuentes.
ESTRUCTURA_LIBRO_OPCIONAL = {"verses", "omitted"}
HECHOS_LIBRO = {"writer", "place", "date", "covers"}
ESTRUCTURA_MES = {"id", "order", "name", "other_names", "names"}
CAMPOS_NOMBRE_MES = {"name", "from", "to", "note", "sources", "reason", "checked_on", "status"}
CAMPOS_EXPLICACION = {"id", "title", "text", "sources", "reason", "checked_on", "status", "history"}
SECCIONES_CALENDARIO = {"months", "explanation"}
CAMPOS_FIESTA = {"name", "from", "to", "instituted_in", "sources", "reason", "status", "checked_on"}
CAMPOS_PAPEL = {"role", "date", "place"}
# Una parte de un lugar (`parts`): un sitio con nombre dentro de él o junto a él. No lleva época, ni nombre de hoy, ni
# punto propio: si tiene ficha, `place` la enlaza.
CAMPOS_PARTE = {"name", "note", "near", "place"}

# Avisos (modelo.md, sección 13). Escriben y salen con 0 mientras cada código quede dentro de su presupuesto
# (avisos-presupuesto.txt); con --strict, fallan.
WARNING_CODES = ("wrong_owner", "pair_twice", "outside_pending", "unlisted_caption", "kin_without_word",
                 "bare_company", "no_office", "no_certainty", "same_as_owner", "no_reference", "title_type",
                 "type_without_role", "shared_point")
# «De aviso a error»: cuando main llega a 0 avisos de un código, el código se añade aquí, en un cambio revisado, y ya
# no vuelve atrás. Un código de esta lista sale como error y no puede estar en el presupuesto: cada código lo manda
# una sola lista.
PROMOTED = frozenset({"outside_pending", "no_office", "no_certainty", "same_as_owner", "title_type"})
# Un campo que su tipo pide y que falta: estos dos pasan por warn() con su código, que ya está en PROMOTED (decisiones
# O1 y O2 hechas); cualquier otro es un error.
MISSING_WARNS = {("succeeds", "office"): "no_office", ("same_as", "certainty"): "no_certainty"}
RE_TITULO_PAPEL = re.compile(r"^(Nace|Nacimiento|Muere|Muerte)\b")
# Cuántos avisos de cada código admite main. Un código que no sale en el fichero admite 0. Se baja editando el número.
PRESUPUESTO = Path(__file__).resolve().parent / "avisos-presupuesto.txt"


# ---------------------------------------------------------------- carga

def _text(v):
    """YAML convierte 2026-09-27 sin comillas en date; lo devolvemos como texto."""
    if isinstance(v, (datetime.date, datetime.datetime)):
        return v.isoformat()[:10]
    if isinstance(v, dict):
        return {k: _text(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_text(x) for x in v]
    return v


def _read(ruta):
    return _text(yaml.safe_load(ruta.read_text(encoding="utf-8")))


def merge_sources(data_dir, errores):
    """Junta data/sources/*.yaml. Un id repetido con la misma url y el mismo title se funde (gana el checked_on más
    reciente); con datos distintos es un error que nombra los dos ficheros."""
    fuentes, origen = {}, {}
    for ruta in sorted((data_dir / "sources").glob("*.yaml")):
        rel = f"data/sources/{ruta.name}"
        contenido = _read(ruta) or {}
        if not isinstance(contenido, dict):
            errores.append(f"{rel}: debe ser un mapa id: {{title, work, url, ...}}")
            continue
        for fid, f in contenido.items():
            if f is not None and not isinstance(f, dict):
                errores.append(f"{rel}: la fuente '{fid}' debe ser un mapa {{title, work, url, ...}}, no {f!r}")
                continue
            f = dict(f or {})
            if fid not in fuentes:
                fuentes[fid], origen[fid] = f, rel
                continue
            previa, choque = fuentes[fid], []
            for k in ("url", "title"):
                if previa.get(k) != f.get(k):
                    choque.append(k)
            for k in set(previa) | set(f):
                a, b = previa.get(k), f.get(k)
                if k in ("url", "title", "checked_on") or a == b or a is None or b is None:
                    continue
                choque.append(k)
            if choque:
                errores.append(f"{origen[fid]} y {rel}: la fuente '{fid}' está en los dos con datos distintos "
                               f"({', '.join(sorted(set(choque)))}); unifícala o usa otro id")
                continue
            for k, b in f.items():
                a = previa.get(k)
                if a is None or (k == "checked_on" and b is not None and str(b) > str(a)):
                    previa[k] = b
            origen[fid] = f"{origen[fid]}, {rel}"
    return fuentes, origen


def sources_of(obj):
    """Todas las fuentes que cita un objeto, con la ruta donde están: listas `sources` y la `source` del historial."""
    out = []

    def rec(x, camino):
        if isinstance(x, dict):
            for k, v in x.items():
                if k == "sources" and isinstance(v, list):
                    out.extend((camino + ".sources", f) for f in v)
                elif k == "source" and isinstance(v, str):
                    out.append((camino + ".source", v))
                else:
                    rec(v, f"{camino}.{k}")
        elif isinstance(x, list):
            for i, v in enumerate(x):
                rec(v, f"{camino}[{i}]")

    rec(obj, "")
    return out


def chapter_of(fid, books):
    """('rut-1') -> (libro, 1) si el id tiene forma <slug>-<cap> y el slug es un libro; si no, None."""
    m = CAPITULO.match(str(fid))
    if not m:
        return None
    libro = next((l for l in books if l.get("slug") == m.group(1)), None)
    return (libro, int(m.group(2))) if libro else None


def load(data_dir):
    """Lee data/ en el esquema de docs/investigacion/modelo.md. Devuelve un dict con sources, books, calendar,
    vocabulary, coverage y una lista de fichas por cada carpeta de TYPES (cada una con _fichero y _nombre_fichero).
    Los errores de carga van a _errores. Sin data/vocabulary.yaml en DIR, toma el del repositorio."""
    data_dir = Path(data_dir)
    errores = []
    fuentes, origen = merge_sources(data_dir, errores)
    books = ((_read(data_dir / "books.yaml") or {}).get("books") or []) if (data_dir / "books.yaml").exists() else []
    calendar = (_read(data_dir / "calendar.yaml") or {}) if (data_dir / "calendar.yaml").exists() else {}
    weekly = (_read(data_dir / "weekly-reading.yaml") or {}) if (data_dir / "weekly-reading.yaml").exists() else {}
    voc_path = data_dir / "vocabulary.yaml"
    if not voc_path.exists():
        voc_path = RAIZ / "data" / "vocabulary.yaml"
    vocabulary = (_read(voc_path) or {}) if voc_path.exists() else {}
    if not vocabulary:
        errores.append("data/vocabulary.yaml: no existe o está vacío; sin él no se pueden validar las relaciones")
    datos = {"sources": fuentes, "books": books, "calendar": calendar, "weekly_reading": weekly, "vocabulary": vocabulary,
             "_errores": errores, "_origen_fuentes": origen, "_vocabulario_propio": voc_path.parent == data_dir}
    for tipo in TYPES:
        datos[tipo] = []
        for ruta in sorted((data_dir / tipo).glob("*.yaml")):
            obj = _read(ruta)
            if not isinstance(obj, dict):
                errores.append(f"data/{tipo}/{ruta.name}: el fichero no es un mapa YAML")
                continue
            obj["_fichero"] = f"data/{tipo}/{ruta.name}"
            obj["_nombre_fichero"] = ruta.stem
            datos[tipo].append(obj)
    datos["coverage"] = bible_coverage.cargar(data_dir, errores)
    datos["languages"] = (_read(data_dir / "languages.yaml") or {}) if (data_dir / "languages.yaml").exists() else {}

    # Capítulos de la Biblia como fuentes implícitas: <slug>-<cap> que nadie ha escrito se crea desde books.yaml.
    citadas = [fid for t in TYPES for o in datos[t] for _, fid in sources_of(clean(o))]
    citadas += [fid for l in books for _, fid in sources_of(l)]
    citadas += [fid for m in calendar.get("months") or [] for _, fid in sources_of(m)]
    citadas += [fid for e in calendar.get("explanation") or [] for _, fid in sources_of(e)]
    for fid in citadas:
        if fid in fuentes:
            continue
        cap = chapter_of(fid, books)
        if cap and 1 <= cap[1] <= int(cap[0].get("chapters") or 0):
            libro, n = cap
            fuentes[fid] = {"title": f"{libro['name']} {n}", "work": OBRA_TNM,
                            "url": bible_coverage.url_capitulo(libro, n), "level": 1, "published": None,
                            "checked_on": None, "_implicit": True}
            origen[fid] = "data/books.yaml (capítulo implícito)"
    return datos


def clean(o):
    return {k: v for k, v in o.items() if not k.startswith("_")}


def validar_repite(viaje, donde, err):
    """`repeats` es opcional en un viaje y, si está, es uno de REPITE. Lo sostienen las fuentes y la razón del viaje."""
    if "repeats" in viaje and (not isinstance(viaje["repeats"], str) or viaje["repeats"] not in REPITE):
        err(f"{donde}: repeats debe ser uno de {sorted(REPITE)}, no {viaje['repeats']!r}")


def validar_conjetura(z, donde, err, puntos):
    """Una zona que conjeturamos para un área desconocida: una forma (circle y ellipse con center, porque no hay punto)
    con `name`, su fuente, su razón y `status: conjecture`. No dice que el texto la nombre."""
    if not isinstance(z, dict):
        err(f"{donde}: debe ser un objeto: una forma con name, sources, reason, checked_on y status: conjecture")
        return
    nombre = z.get("name")
    if not isinstance(nombre, str) or not nombre.strip() or len(nombre.split()) > MAX_PALABRAS_NOMBRE_ZONA:
        err(f"{donde}: name, el nombre corto de la zona («Babilonia»), de 1 a {MAX_PALABRAS_NOMBRE_ZONA} palabras")
    if z.get("type") in ("circle", "ellipse") and not isinstance(z.get("center"), dict):
        err(f"{donde}: un {z.get('type')} conjeturado necesita center: no hay punto que lo sitúe")
        return
    # Quien hace la afirmación de la zona: el sitio escribe «según …» con esta fuente, nunca con el orden de la lista.
    quien = z.get("according_to")
    if not isinstance(quien, str) or quien not in (z.get("sources") if isinstance(z.get("sources"), list) else []):
        err(f"{donde}: according_to es la fuente que propone esta zona y tiene que ser una de sus sources")
    fuerza = z.get("strength", "probable")
    if not isinstance(fuerza, str) or fuerza not in FUERZAS_CONJETURA:
        err(f"{donde}: strength debe ser uno de {sorted(FUERZAS_CONJETURA)}, no {fuerza!r}")
    c = z.get("center") if isinstance(z.get("center"), dict) else {}
    validar_forma(z, donde, err, c.get("lat"), c.get("lon"), puntos, estados=ESTADOS_CONJETURA,
                  extra={"name", "according_to", "strength"})


def validar_areas(viaje, donde, err, puntos=None):
    """Una parada lleva `place` (id de lugar) o, si el texto dice que se viene de un sitio o se va a uno que no sitúa,
    `place: null` y `unknown_area: {words, direction}`, nunca las dos cosas. Solo la primera y la última parada pueden
    ser un área desconocida, y al menos una parada tiene lugar (README de la investigación, «Viajes»). Un área puede
    llevar `guesses`, las zonas que conjeturamos para ella (validar_conjetura)."""
    puntos = puntos or {}
    paradas = [p for p in viaje.get("stops") or [] if isinstance(p, dict)]
    for i, p in enumerate(paradas):
        pd = f"{donde} stop {p.get('order', i)}"
        area = p.get("unknown_area")
        if "unknown_area" not in p:
            if p.get("place") is None:
                err(f"{pd}: sin place; una parada que el texto no sitúa lleva place: null y unknown_area")
            continue
        if p.get("place") is not None:
            err(f"{pd}: place y unknown_area a la vez; un área desconocida lleva place: null")
        if not isinstance(area, dict):
            err(f"{pd}: unknown_area debe ser un objeto {{words, direction}}")
            continue
        if set(area) - CAMPOS_AREA:
            err(f"{pd}: unknown_area lleva solo words, direction y guesses, no {sorted(set(area) - CAMPOS_AREA)}")
        palabras = area.get("words")
        if not isinstance(palabras, str) or not palabras.strip():
            err(f"{pd}: unknown_area.words: las palabras con que la fuente nombra el sitio («Oriente», «su país»)")
        elif len(palabras.split()) > MAX_PALABRAS_AREA:
            err(f"{pd}: unknown_area.words tiene {len(palabras.split())} palabras; como mucho {MAX_PALABRAS_AREA}")
        if "direction" in area and (not isinstance(area["direction"], str) or area["direction"] not in RUMBOS):
            err(f"{pd}: unknown_area.direction debe ser uno de {sorted(RUMBOS)}, no {area['direction']!r}")
        if 0 < i < len(paradas) - 1:
            err(f"{pd}: un área desconocida solo puede ser la primera o la última parada")
        if i == 0 and len(paradas) > 1 and p.get("order") != 0:
            err(f"{pd}: un área de origen lleva order: 0, para que las paradas con lugar sigan siendo 1, 2, 3...")
        if "guesses" in area:
            zonas = area["guesses"]
            if not isinstance(zonas, list) or not zonas:
                err(f"{pd}: unknown_area.guesses es una lista de zonas, la preferida primero")
                continue
            for j, z in enumerate(zonas):
                validar_conjetura(z, f"{pd} unknown_area.guesses[{j}]", err, puntos)
    if paradas and all("unknown_area" in p for p in paradas):
        err(f"{donde}: todas las paradas son áreas desconocidas; un viaje necesita al menos un lugar")


def validar_nombres(o, tipo, donde, err):
    """Los `names` de un lugar o una persona. `modern: true` marca el nombre que jw.org da hoy al lugar (README de la
    investigación, «Identificadores»): solo en un lugar, uno como mucho, sin época y distinto del nombre principal."""
    modernos = []
    for i, n in enumerate(o.get("names") or []):
        if not n.get("name"):
            err(f"{donde}: names[{i}] sin 'name'")
        for k in ("from", "to"):
            if k in n and not isinstance(n[k], int):
                err(f"{donde}: names[{i}].{k} debe ser un año entero")
        if "modern" not in n:
            continue
        if n["modern"] is not True:
            err(f"{donde}: names[{i}].modern solo puede ser true, no {n['modern']!r}")
        if tipo != "places":
            err(f"{donde}: names[{i}].modern solo vale en un lugar")
            continue
        modernos.append(i)
        if "from" in n or "to" in n:
            err(f"{donde}: names[{i}] lleva modern y una época; el nombre de hoy no lleva from ni to")
        if n.get("name") == o.get("name"):
            err(f"{donde}: names[{i}].modern marca '{n.get('name')}', que es el nombre principal del lugar")
    if len(modernos) > 1:
        err(f"{donde}: {len(modernos)} nombres llevan modern (names{modernos}); un lugar lleva uno como mucho")
    if not o.get("names"):
        err(f"{donde}: 'names' vacío")


CON_OTROS_NOMBRES = ("events", "periods", "tours", "places", "people")


def validar_otros_nombres(o, tipo, donde, err):
    """Los `other_names` de una ficha: las maneras en que la gente la llama («salida de Egipto»), que usa la búsqueda
    (modelo.md). Los de un mes siguen su propia regla en validar_nombres_mes."""
    if "other_names" not in o:
        return
    if tipo not in CON_OTROS_NOMBRES:
        err(f"{donde}: other_names no vale en {tipo}")
        return
    nombres = o["other_names"]
    if not isinstance(nombres, list) or not nombres:
        err(f"{donde}: other_names debe ser una lista con al menos un nombre")
        return
    principal = str(o.get("title") or o.get("name") or "").strip().casefold()
    vistos = set()
    for i, n in enumerate(nombres):
        if not isinstance(n, str) or not n.strip():
            err(f"{donde}: other_names[{i}] debe ser un texto que no esté vacío")
            continue
        clave = n.strip().casefold()
        if clave == principal:
            err(f"{donde}: other_names[{i}] repite '{n}', que es el nombre principal")
        elif clave in vistos:
            err(f"{donde}: other_names[{i}] repite '{n}'")
        vistos.add(clave)


def validar_partes(o, donde, err, lugares, alias=None):
    """Los `parts` de un lugar: sitios con nombre dentro de él o junto a él (una puerta, una torre, un estanque), que no
    son otro nombre del lugar entero (README de la investigación, «Identificadores»). Van justo después de `names`; cada
    una lleva name y note, y si hace falta near: true (está junto al lugar, no dentro) y place (su ficha propia).
    `lugares` es {id: name} de todos los lugares y `alias`, {id: nombres de su names}: una parte con place se llama
    como esa ficha o como uno de sus names, porque la búsqueda la encuentra por ellos y no da fila propia a la parte."""
    if "parts" not in o:
        return
    ps = o["parts"]
    if not isinstance(ps, list) or not ps:
        err(f"{donde}: parts debe ser una lista no vacía de partes con name y note")
        return
    claves = list(o)
    pos = claves.index("parts")
    if pos == 0 or claves[pos - 1] != "names":
        err(f"{donde}: parts va justo después de names")
    propios = {o.get("name")} | {n.get("name") for n in o.get("names") or [] if isinstance(n, dict)}
    vistos = {}
    for i, p in enumerate(ps):
        pd = f"{donde}: parts[{i}]"
        if not isinstance(p, dict):
            err(f"{pd} debe ser un objeto con name y note")
            continue
        sobran = set(p) - CAMPOS_PARTE - set(languages.LANGUAGES)
        if sobran:
            err(f"{pd} lleva {sorted(sobran)}; una parte solo lleva name, note, near y place, sin from, to ni modern")
        nombre = p.get("name")
        if not isinstance(nombre, str) or not nombre.strip():
            err(f"{pd} sin 'name'")
            nombre = None
        if not isinstance(p.get("note"), str) or not p["note"].strip():
            err(f"{pd} sin 'note'")
        if "near" in p and p["near"] is not True:
            err(f"{pd}.near solo puede ser true, no {p['near']!r}")
        destino = p.get("place")
        if "place" in p:
            if destino == o.get("id"):
                err(f"{pd}.place es el propio lugar; place enlaza la ficha de otro lugar")
            elif not isinstance(destino, str) or destino not in lugares:
                err(f"{pd}.place '{destino}' no existe en data/places/")
            elif nombre and nombre != lugares[destino] and nombre not in (alias or {}).get(destino, ()):
                err(f"{pd} '{nombre}' enlaza {destino}, que no se llama así; la búsqueda no la encontraría. Usa su name "
                    f"o uno de sus names, o añade ese nombre a sus names")
        if nombre is None:
            continue
        if nombre in propios:
            err(f"{pd} '{nombre}' ya es un nombre del lugar (name o names); un nombre del lugar entero va en names, "
                f"no en parts")
        if "place" not in p:
            otro = next((lid for lid, n in lugares.items() if n == nombre and lid != o.get("id")), None)
            if otro:
                err(f"{pd} '{nombre}' se llama como el lugar {otro}; enlázalo con place: {otro} o, si es otro sitio, "
                    f"dale un nombre distinto")
        if nombre in vistos:
            err(f"{pd} repite el nombre '{nombre}' de parts[{vistos[nombre]}]")
        else:
            vistos[nombre] = i


# ---------------------------------------------------------------- el esquema antiguo

def old_schema(data_dir):
    """Una clave del esquema antiguo en cualquier fichero de data/, o una carpeta o un fichero con su nombre antiguo:
    es lo que delata una migración a medias. Los nombres salen de scripts/migration/map.yaml. No mira dentro de los
    mapas de ids (las fuentes, los capítulos, los papeles de un suceso...), cuyas claves son contenido."""
    data_dir = Path(data_dir)
    if not MAP.exists():
        return [f"{MAP.relative_to(RAIZ)}: no existe; sin él no se puede comprobar que no quede el esquema antiguo"]
    m = yaml.safe_load(MAP.read_text(encoding="utf-8"))
    nuevas = (set(m["keys"].values()) | {n for ns in m["relation_keys"].values() for n in ns}
              | {k for ks in m["new_keys"].values() for k in ks})
    antiguas = ({k: v for k, v in m["keys"].items() if k != v}
                | {k: " o ".join(v) for k, v in m["relation_keys"].items()})
    antiguas = {k: v for k, v in antiguas.items() if k not in nuevas}
    raices = {o[5:]: n[5:] for o, n in m["directories"].items() if o.startswith("data/")}
    raices.update({Path(o).stem: Path(n).stem for o, n in m["files"].items()
                   if o.startswith("data/") and o.endswith(".yaml") and o.count("/") == 1})
    errores = []
    for viejo, nuevo in sorted({**{o: n for o, n in m["directories"].items() if o.startswith("data/")},
                                **{o: n for o, n in m["files"].items() if o.startswith("data/")}}.items()):
        rel = viejo[5:]
        if viejo != nuevo and (data_dir / rel).exists():
            errores.append(f"data/{rel}: nombre del esquema antiguo; ahora es {nuevo}")

    def new_path(ruta):
        partes = []
        for i, p in enumerate(ruta.split(".")):
            lista = p.endswith("[]")
            p = p[:-2] if lista else p
            p = raices.get(p, p) if i == 0 else m["keys"].get(p, p)
            partes.append(p + ("[]" if lista else ""))
        return ".".join(partes)

    mapas_de_ids = {new_path(r) for r in m["id_maps"]} | {"events.roles"}

    def mirar(x, ruta, fichero):
        if isinstance(x, dict):
            de_ids = ruta in mapas_de_ids
            for k, v in x.items():
                if not de_ids and k in antiguas:
                    errores.append(f"{fichero}: clave '{k}' del esquema antiguo en {ruta or 'la raíz'}; "
                                   f"ahora es '{antiguas[k]}'")
                mirar(v, f"{ruta}.<id>" if de_ids else (f"{ruta}.{k}" if ruta else str(k)), fichero)
        elif isinstance(x, list):
            for v in x:
                mirar(v, f"{ruta}[]", fichero)

    for ruta in sorted(data_dir.rglob("*.yaml")):
        rel = ruta.relative_to(data_dir)
        if rel.parts[0].startswith("_") or rel.as_posix() == "vocabulary.yaml":
            continue                         # propuestas en su formato 1 y el vocabulario, que no es una ficha
        try:
            obj = yaml.safe_load(ruta.read_text(encoding="utf-8"))
        except yaml.YAMLError:
            continue                         # lo dice la carga
        raiz = rel.parts[0] if len(rel.parts) > 1 else rel.stem
        mirar(obj, raiz, f"data/{rel.as_posix()}")
    return errores


# ---------------------------------------------------------------- piezas comunes

def _entero(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _es_dia_valido(v):
    s = str(v)
    if not DIA.match(s):
        return False
    try:
        datetime.date.fromisoformat(s)
        return True
    except ValueError:
        return False


def _numero(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _astronomico(n, era):
    return 1 - n if era.lower().replace(" ", "").startswith("a.") else n


RE_DIA = re.compile(r"\b\d{1,2}\s+de\s+(?!\d)[a-záéíóúñü]+", re.I)


def _un_solo_anio(texto):
    """True si el texto nombra un único año con era y ningún otro número salvo días («14 de nisán»)."""
    ms = list(RE_ANIO.finditer(texto))
    if len(ms) != 1 or ms[0].group(2):
        return False
    return len(re.findall(r"\d+", RE_DIA.sub("", texto))) == 1


def validar_fecha(f, donde, err, meses=(), estado=None):
    if not isinstance(f, dict):
        err(f"{donde}: date debe ser un objeto")
        return
    for k in ("from", "to", "precision", "approx", "type", "chronology", "text"):
        if k not in f:
            err(f"{donde}: date sin '{k}'")
    d, h = f.get("from"), f.get("to")
    for k, v in (("from", d), ("to", h)):
        if v is not None and not _entero(v):
            err(f"{donde}: date.{k} debe ser un entero (año astronómico) o null, no {v!r}")
    if _entero(d) and _entero(h) and d > h:
        err(f"{donde}: date.from ({d}) es posterior a date.to ({h})")
    for k, v in (("from", d), ("to", h)):
        if _entero(v) and not -4100 <= v <= 2100:
            err(f"{donde}: date.{k} = {v} fuera de rango")
    if f.get("precision") not in PRECISIONES:
        err(f"{donde}: date.precision '{f.get('precision')}' no es una de {sorted(PRECISIONES)}")
    if not isinstance(f.get("approx"), bool):
        err(f"{donde}: date.approx debe ser true o false")
    if f.get("type") not in TIPOS_FECHA:
        err(f"{donde}: date.type debe ser anchored, narrative o derived")
    if f.get("type") == "derived":
        if not str(f.get("note") or "").strip():
            err(f"{donde}: fecha derivada sin 'note' con la cuenta que la sostiene")
        if estado != "pending":
            err(f"{donde}: una fecha derivada es un cálculo nuestro; el hecho tiene que ir con status: pending")
    nota_fecha = str(f.get("note") or "")
    if estado == "verified" and RE_CUENTA_NUESTRA.search(nota_fecha):
        err(f"{donde}: date.note indica un cálculo nuestro; no puede ir con status: verified (usa type: derived y status: pending)")
    if f.get("chronology") not in ("tnm", "secular"):
        err(f"{donde}: date.chronology debe ser tnm o secular")
    texto = str(f.get("text") or "").strip()
    if not texto:
        err(f"{donde}: date.text vacío")
    # Comprobación año/texto: cada año con era del texto (incluidos ambos extremos de tramos mixtos)
    # no puede ser 0 y tiene que coincidir con from o to (537 a.e.c. = −536).
    for m in RE_ANIO.finditer(texto):
        for n in (m.group(1), m.group(2)):
            if n is None:
                continue
            ni = int(n)
            if ni == 0:
                err(f"{donde}: date.text dice «{m.group(0)}», pero no existe el año 0 (del 1 a.e.c. se pasa al 1 e.c.)")
                continue
            if _entero(d) or _entero(h):
                a = _astronomico(ni, m.group(3))
                if a not in (d, h):
                    err(f"{donde}: date.text dice «{m.group(0)}», que en años astronómicos es {a}, "
                        f"pero from/to son {d}/{h} (1 a.e.c. = 0, 537 a.e.c. = -536)")
    # Un texto de un solo año («c. 56 e.c.», «14 de nisán de 33 e.c.») exige from == to, o approx: true.
    if _entero(d) and _entero(h) and d != h and f.get("approx") is not True and _un_solo_anio(texto):
        err(f"{donde}: date.text «{texto}» da un solo año, pero from/to son {d}/{h}; "
            f"pon from == to, approx: true o el tramo en el texto")
    det = f.get("detail")
    if det is not None and _entero(d) and _entero(h) and d != h:
        err(f"{donde}: date.detail solo vale en una fecha de un año (from == to); en un tramo {d}/{h} el sitio "
            f"leería el mes en el primer año. Pon el mes en la reason")
    if det is not None:
        if not isinstance(det, dict) or not det:
            err(f"{donde}: date.detail debe ser un objeto como {{month: nisan, day: 14}} o {{season: autumn}}")
        else:
            for k in det:
                if k not in ("month", "day", "to_day", "season"):
                    err(f"{donde}: date.detail.{k} no se conoce (month, day, to_day, season)")
            if "month" in det and det["month"] not in meses:
                err(f"{donde}: date.detail.month '{det['month']}' no está en data/calendar.yaml")
            if "day" in det and (not _entero(det["day"]) or not 1 <= det["day"] <= 30 or "month" not in det):
                err(f"{donde}: date.detail.day debe ser un entero de 1 a 30 y llevar month")
            if "to_day" in det and not (_entero(det["to_day"]) and _entero(det.get("day")) and det["day"] < det["to_day"] <= 30):
                err(f"{donde}: date.detail.to_day es el último día de varios seguidos: un entero mayor que day y hasta 30")
            if "season" in det and det["season"] not in ESTACIONES:
                err(f"{donde}: date.detail.season '{det['season']}' no es una de {sorted(ESTACIONES)}")


def validar_comun(o, donde, err, fuentes):
    fs = o.get("sources")
    if not isinstance(fs, list) or not fs:
        err(f"{donde}: 'sources' vacío")
    if not str(o.get("reason") or "").strip():
        err(f"{donde}: 'reason' vacía")
    if "status" in o and o["status"] not in ESTADOS:
        err(f"{donde}: status '{o['status']}' no es verified ni pending")
    if "checked_on" in o and not _es_dia_valido(o["checked_on"]):
        err(f"{donde}: checked_on '{o['checked_on']}' no es una fecha válida AAAA-MM-DD")
    for i, e in enumerate(o.get("links") or []):
        if e.get("type") not in TIPOS_ENLACE:
            err(f"{donde}: links[{i}].type '{e.get('type')}' no válido")
        if not str(e.get("url", "")).startswith("https://") or not e.get("title"):
            err(f"{donde}: links[{i}] necesita title y url https")
    for i, h in enumerate(o.get("history") or []):
        for k in ("date", "change", "source"):
            if not h.get(k):
                err(f"{donde}: history[{i}] sin '{k}'")
        if h.get("date") and not _es_dia_valido(h["date"]):
            err(f"{donde}: history[{i}].date '{h['date']}' no es una fecha válida AAAA-MM-DD")


def validar_hecho(o, donde, err, estados=ESTADOS, estado_obligatorio=True):
    """Un hecho anidado dentro de una ficha (relación, parada, candidato, nombre o fiesta de un mes): sources,
    reason y checked_on siempre; status donde el esquema lo pide (modelo.md, sección 4)."""
    if not isinstance(o.get("sources"), list) or not o.get("sources"):
        err(f"{donde}: 'sources' vacío")
    if not str(o.get("reason") or "").strip():
        err(f"{donde}: 'reason' vacía")
    if "checked_on" not in o:
        err(f"{donde}: falta 'checked_on', el día en que se leyó la fuente de este hecho")
    elif not _es_dia_valido(o["checked_on"]):
        err(f"{donde}: checked_on '{o['checked_on']}' no es una fecha válida AAAA-MM-DD")
    if estado_obligatorio or "status" in o:
        if o.get("status") not in estados:
            err(f"{donde}: status '{o.get('status')}' no es uno de {sorted(estados)}")


def _sin_tildes(s):
    return "".join(c for c in unicodedata.normalize("NFD", str(s).lower()) if unicodedata.category(c) != "Mn")


def ids_de_codigo(datos):
    """Todos los ids conocidos de entidades y fuentes: build.py los expande al publicar y validate.py rechaza los desconocidos."""
    todos = {o["id"] for t in TYPES for o in datos.get(t) or [] if isinstance(o.get("id"), str)}
    todos |= set((datos.get("sources") or {}).keys())
    return todos


def validar_texto_visible(x, camino, err, ids_conocidos):
    """Acepta ids de entidad y códigos de publicación conocidos (build.py los expande); rechaza los desconocidos."""
    if isinstance(x, dict):
        for k, v in x.items():
            if k in ("en", "id", "sel", "place", "person", "sources", "coord_source", "coord_url", "url"):
                continue
            if k == "links" and isinstance(v, list):
                for i, enlace in enumerate(v):
                    if isinstance(enlace, dict) and isinstance(enlace.get("title"), str):
                        titulo_de_enlace(enlace["title"], f"{camino}.links[{i}].title", err, ids_conocidos)
            if k in CAMPOS_TEXTO and isinstance(v, str):
                referencias_conocidas(v, f"{camino}.{k}", err, ids_conocidos)
            elif k == "not_claimed" and isinstance(v, list):
                for i, s in enumerate(v):
                    if isinstance(s, str):
                        referencias_conocidas(s, f"{camino}.{k}[{i}]", err, ids_conocidos)
            else:
                validar_texto_visible(v, f"{camino}.{k}", err, ids_conocidos)
    elif isinstance(x, list):
        for i, v in enumerate(x):
            validar_texto_visible(v, f"{camino}[{i}]", err, ids_conocidos)


def referencias_conocidas(texto, camino, err, ids_conocidos):
    limpio = RE_URL_TEXTO.sub("", texto)
    # Las notas de la cobertura no se publican: son el cuaderno de lectura y nombran los campos a propósito.
    for tok in () if camino.startswith("data/coverage/") else dict.fromkeys(RE_NOMBRE_DE_CAMPO.findall(limpio)):
        err(f"{camino}: enseña el nombre del campo «{tok}»; dilo en español corriente")
    malos = [m.group(1) for m in RE_SUCESO_ANCLA.finditer(limpio) if m.group(1).rstrip("-") not in ids_conocidos]
    malos += [m.group(2) for m in build._RE_FECHA_SUCESO.finditer(limpio) if m.group(2).rstrip("-") not in ids_conocidos]
    malos += [m.group(1) for m in build._RE_BARE_ID.finditer(limpio) if build.unknown_id(m.group(1), ids_conocidos)]
    for tok in dict.fromkeys(malos):
        err(f"{camino}: id desconocido «{tok}»")
    for rx in (RE_CODIGO_AB, RE_CODIGO_ESTUDIO):
        for m in rx.finditer(limpio):
            codigo = re.sub(r"\s+", " ", m.group(1))
            if codigo.lower() not in build.PUBLICATION_CODES and codigo not in build.PUBLICATION_CODES:
                err(f"{camino}: código de publicación desconocido «{m.group(1)}»")


def titulo_de_enlace(texto, camino, err, ids_conocidos):
    """El sitio enseña el título de un enlace tal cual: build.py no lo expande, así que no puede llevar códigos ni ids."""
    codigos = [m.group(1) for rx in (RE_CODIGO_AB, RE_CODIGO_ESTUDIO, build._RE_SIGLA_LIBRO) for m in rx.finditer(texto)]
    codigos += [m.group(1) for m in build._RE_BARE_ID.finditer(texto) if m.group(1) in ids_conocidos]
    for c in dict.fromkeys(codigos):
        err(f"{camino}: el título del enlace lleva el código «{c}»; escribe el nombre entero")


def validar_sin_comunidad(x, camino, err):
    """Ningún texto público nombra a la comunidad religiosa, salvo el título oficial de un vídeo en su enlace."""
    if isinstance(x, dict):
        for k, v in x.items():
            if k in ("url", "coord_url", "id", "sel"):
                continue
            if k == "title" and x.get("type") == "video":
                continue
            validar_sin_comunidad(v, f"{camino}.{k}", err)
    elif isinstance(x, list):
        for i, v in enumerate(x):
            validar_sin_comunidad(v, f"{camino}[{i}]", err)
    elif isinstance(x, str):
        m = RE_COMUNIDAD.search(x)
        if m:
            err(f"{camino}: nombra a la comunidad («{m.group(0)}»); solo jw.org puede nombrarse como fuente")


def textos_largos(x, camino, err):
    """Heurística «no copiar de jw.org»: ningún resumen, razón o nota pasa de MAX_PALABRAS palabras."""
    if isinstance(x, dict):
        for k, v in x.items():
            if k in CAMPOS_TEXTO and isinstance(v, str) and len(v.split()) > MAX_PALABRAS:
                err(f"{camino}.{k}: {len(v.split())} palabras (máximo {MAX_PALABRAS}); ¿texto copiado? Resúmelo con palabras propias")
            elif k == "not_claimed" and isinstance(v, list):
                for i, s in enumerate(v):
                    if not isinstance(s, str) or not s.strip():
                        err(f"{camino}.not_claimed[{i}]: debe ser una frase")
                    elif len(s.split()) > MAX_PALABRAS:
                        err(f"{camino}.not_claimed[{i}]: {len(s.split())} palabras (máximo {MAX_PALABRAS})")
            else:
                textos_largos(v, f"{camino}.{k}", err)
    elif isinstance(x, list):
        for i, v in enumerate(x):
            textos_largos(v, f"{camino}[{i}]", err)


def pablo_en_su_sitio(datos):
    """Una carta o un suceso de Pablo fechado dentro de sus viajes tiene que coincidir con una parada en uno de sus
    lugares. Si no, el mapa dibujaría la carta en un sitio mientras pone a Pablo en otro. Es el caso aparte de Pablo
    que el sitio aún tiene; se quita con él (modelo.md, sección 9)."""
    paradas = []
    for v in datos["journeys"]:
        if v.get("person") != "pablo":
            continue
        for p in v.get("stops") or []:
            f = p.get("date") or {}
            if isinstance(f.get("from"), int) and isinstance(f.get("to"), int):
                paradas.append((p.get("place"), f["from"], f["to"]))
    if not paradas:
        return []
    ini, fin = min(p[1] for p in paradas), max(p[2] for p in paradas)
    casos = [(c["_fichero"], c.get("written_in") or [], c.get("date") or {})
             for c in datos["letters"] if c.get("writer", "pablo") == "pablo"]
    casos += [(e["_fichero"], e.get("places") or [], e.get("date") or {})
              for e in datos["events"] if "pablo" in (e.get("people") or [])]
    errores = []
    for donde, lugares, f in casos:
        d, h = f.get("from"), f.get("to")
        if not isinstance(d, int) or not isinstance(h, int) or d < ini or h > fin:
            continue                      # fuera de los viajes no sabemos dónde estaba: nada que comparar
        if not any(lugar in lugares and pd <= h and d <= ph for lugar, pd, ph in paradas):
            errores.append(f"{donde}: {f.get('text')} cae dentro de los viajes, pero ninguna parada de Pablo en "
                           f"{', '.join(lugares)} coincide con esas fechas")
    return errores


def _modelo_meses():
    """Las constantes del cálculo de meses hebreos, leídas de site/js/trayectorias.js para no tenerlas dos veces."""
    js = (RAIZ / "site" / "js" / "trayectorias.js").read_text(encoding="utf-8")
    dia = 1 / 365.2425
    c = {}
    for nombre in ("MES_LUNAR", "LUNA_0", "EQUINOCCIO"):
        m = re.search(rf"^const {nombre} = ([\d\s.+*/()DIA-]+);", js, re.M)
        if not m:
            return None
        c[nombre] = eval(m.group(1), {"__builtins__": {}}, {"DIA": dia})  # solo cifras, operadores y DIA
    c["DIA"] = dia
    return c


def inicio_mes(c, y, orden, siguiente=False):
    """(meses del año hebreo, comienzo del mes `orden`) para una fecha del año y de nuestro calendario, como inicioMes.
    Sin ese mes en el año (veadar en un año de doce), (None, comienzo del nisán siguiente). Con siguiente=True, el
    comienzo es el del mes que sigue a `orden` en el mismo año hebreo: el límite donde acaba `orden`."""
    dia, ml, l0, eq = c["DIA"], c["MES_LUNAR"], c["LUNA_0"], c["EQUINOCCIO"]

    def redondo(x):
        return math.floor(x + 0.5)  # Math.round de JavaScript

    def luna(anio):
        return l0 + redondo((anio + eq - l0) / ml) * ml

    def puesta(t):
        yy = math.floor(t)
        return yy + (math.ceil((t - yy) / dia - 0.75) + 0.75) * dia

    a = y - 1 if orden >= 11 else y
    n = redondo((luna(a + 1) - luna(a)) / ml)
    if orden > n:
        return None, puesta(luna(a + 1))
    return n, puesta(luna(a) + (orden if siguiente else orden - 1) * ml)


def meses_en_su_anio(datos):
    """Una fecha con detail.month tiene que empezar dentro de su año: «3 de sebat de 520 a.e.c.» no puede caer en
    diciembre de 521 a.e.c. Y un «veadar» solo vale en un año que, según el cálculo, lleva Veadar. Es el cálculo de
    inicioMes y anioHebreo de site/js/trayectorias.js, con sus constantes: si cambia allí, cambia aquí."""
    c = _modelo_meses()
    if c is None:
        return ["site/js/trayectorias.js: no encuentro MES_LUNAR, LUNA_0 o EQUINOCCIO para comprobar los meses"]
    dia = c["DIA"]
    ordenes = {m.get("id"): m.get("order") for m in datos["calendar"].get("months") or []}

    def inicio(y, orden, siguiente=False):
        return inicio_mes(c, y, orden, siguiente)

    def redondo(x):
        return math.floor(x + 0.5)

    errores = []

    def mirar(x, donde):
        if isinstance(x, list):
            for v in x:
                mirar(v, donde)
            return
        if not isinstance(x, dict):
            return
        det = x.get("detail")
        if isinstance(det, dict) and det.get("month") in ordenes and _entero(ordenes[det["month"]]):
            d, h = x.get("from"), x.get("to")
            y0 = d if _entero(d) else h
            y1 = (h if _entero(h) else d)
            if _entero(y0) and _entero(y1):
                n, a = inicio(y0, ordenes[det["month"]])
                if n is None:
                    errores.append(f"{donde}: «{x.get('text')}» pone {det['month']}, pero según el cálculo de la "
                                   f"línea ese año hebreo no lleva ese mes; la fecha caería en nisán")
                t = a + (det["day"] - 1) * dia if _entero(det.get("day")) else a
                if n is not None and _entero(det.get("day")):
                    _, fin = inicio(y0, ordenes[det["month"]], True)
                    ultimo = det["to_day"] if _entero(det.get("to_day")) else det["day"]
                    if a + (ultimo - 1) * dia >= fin:
                        errores.append(f"{donde}: «{x.get('text')}» pone el día {ultimo} de {det['month']}, pero "
                                       f"ese año el mes tiene {redondo((fin - a) / dia)} días: la fecha caería en el "
                                       f"mes siguiente")
                if not y0 <= t < y1 + 1:
                    errores.append(f"{donde}: «{x.get('text')}» ({det['month']} {det.get('day', '')}) empieza en "
                                   f"{t:.3f}, fuera de su tramo [{y0}, {y1 + 1}): el día cae en otro año")
        for k, v in x.items():
            if k != "detail":
                mirar(v, donde)

    for tipo in TYPES:
        for o in datos[tipo]:
            mirar(clean(o), o["_fichero"])
    return errores


def validar_fuentes(datos, err):
    origen = datos.get("_origen_fuentes") or {}
    for fid, f in datos["sources"].items():
        donde = origen.get(fid, "data/sources/")
        if not ID.match(str(fid)):
            err(f"{donde}: id '{fid}' no es un slug ASCII en minúsculas")
        for k in REQ_FUENTE:
            if k not in (f or {}):
                err(f"{donde}: {fid} sin '{k}'")
        if (f or {}).get("level") not in (1, 2):
            err(f"{donde}: {fid}.level debe ser 1 o 2")
        if not str((f or {}).get("url", "")).startswith("https://"):
            err(f"{donde}: {fid}.url debe ser https")
        if (f or {}).get("checked_on") and not _es_dia_valido(f["checked_on"]):
            err(f"{donde}: {fid}.checked_on '{f['checked_on']}' no es una fecha válida AAAA-MM-DD")
        textos_largos(f or {}, f"{donde} ({fid})", err)
        validar_sin_comunidad(f or {}, f"{donde} ({fid})", err)


def validar_libros(datos, err, meses):
    libros = datos["books"]
    if len(libros) != 66:
        err(f"data/books.yaml: tiene {len(libros)} libros; deben ser 66")
    slugs, nums, formas = set(), set(), {}
    comunes = {"sources", "reason", "checked_on", "status", "history", "note"}
    for i, l in enumerate(libros):
        donde = f"data/books.yaml ({l.get('slug', i)})"
        for k in ESTRUCTURA_LIBRO:
            if k not in l:
                err(f"{donde}: falta '{k}'")
        if not ID.match(str(l.get("slug"))):
            err(f"{donde}: slug '{l.get('slug')}' no es un slug ASCII en minúsculas")
        if l.get("slug") in slugs:
            err(f"{donde}: slug repetido")
        slugs.add(l.get("slug"))
        if not _entero(l.get("num")) or not 1 <= l["num"] <= 66 or l["num"] in nums:
            err(f"{donde}: num debe ser un entero de 1 a 66 sin repetir")
        nums.add(l.get("num"))
        if not _entero(l.get("chapters")) or l["chapters"] < 1:
            err(f"{donde}: chapters debe ser un entero positivo")
        for fm in l.get("forms") or []:
            if fm in formas:
                err(f"{donde}: la forma de búsqueda '{fm}' ya es de {formas[fm]}")
            formas[fm] = l.get("slug")
        bible_coverage.validar_libro(l, donde, err)
        extra = set(l) - ESTRUCTURA_LIBRO - ESTRUCTURA_LIBRO_OPCIONAL - set(languages.LANGUAGES)
        if extra - HECHOS_LIBRO - comunes:
            err(f"{donde}: campos desconocidos {sorted(extra - HECHOS_LIBRO - comunes)}")
        if extra:
            validar_comun(l, donde, err, datos["sources"])
            for k in ("checked_on", "status"):
                if k not in l:
                    err(f"{donde}: un hecho del libro necesita '{k}'")
            for k in ("date", "covers"):
                if k in l:
                    validar_fecha(l[k], f"{donde} {k}", err, meses, l.get("status"))
            textos_largos(l, donde, err)


def validar_calendario(datos, err):
    meses = datos["calendar"].get("months") or []
    ids = set()
    for i, m in enumerate(meses):
        donde = f"data/calendar.yaml ({m.get('id', i)})"
        if not ID.match(str(m.get("id"))):
            err(f"{donde}: id '{m.get('id')}' no es un slug ASCII en minúsculas")
        if m.get("id") in ids:
            err(f"{donde}: id repetido")
        ids.add(m.get("id"))
        if not m.get("name") or not _entero(m.get("order")):
            err(f"{donde}: necesita name y order")
        if set(m) - ESTRUCTURA_MES:
            validar_comun(m, donde, err, datos["sources"])
            for k in ("checked_on", "status"):
                if k not in m:
                    err(f"{donde}: un hecho del mes necesita '{k}'")
        textos_largos(m, donde, err)
        validar_nombres_mes(m, donde, err)
        validar_fiestas(m, donde, err)
    validar_explicacion(datos["calendar"], err)
    otras = set(datos["calendar"]) - SECCIONES_CALENDARIO
    if otras:
        err(f"data/calendar.yaml: secciones desconocidas {sorted(otras)} (se esperan {sorted(SECCIONES_CALENDARIO)})")
    return ids


def validar_nombres_mes(m, donde, err):
    """Los nombres de un mes por época: como los de un lugar, cada uno con su nota, sus fuentes, su razón y su
    checked_on. Es un hecho anidado; status es opcional y, si falta, vale el del mes."""
    if "names" not in m:
        return
    ns = m["names"]
    if not isinstance(ns, list) or not ns:
        err(f"{donde}: 'names' debe ser una lista no vacía")
        return
    vistos = set()
    for i, n in enumerate(ns):
        nd = f"{donde} names[{i}]"
        if not isinstance(n, dict):
            err(f"{nd}: debe ser un objeto {{name, from, to, note, sources, reason, checked_on}}")
            continue
        if set(n) - CAMPOS_NOMBRE_MES - set(languages.LANGUAGES):
            err(f"{nd}: campos desconocidos {sorted(set(n) - CAMPOS_NOMBRE_MES - set(languages.LANGUAGES))}")
        if not isinstance(n.get("name"), str) or not n["name"].strip():
            err(f"{nd}: sin 'name'")
        elif n["name"] in vistos:
            err(f"{nd}: el nombre '{n['name']}' está repetido")
        vistos.add(n.get("name"))
        if not isinstance(n.get("note"), str) or not n["note"].strip():
            err(f"{nd}: 'note' vacía")
        validar_hecho(n, nd, err, estado_obligatorio=False)
        for k in ("from", "to"):
            if k in n and not _entero(n[k]):
                err(f"{nd}.{k} debe ser un año astronómico entero")
        if _entero(n.get("from")) and _entero(n.get("to")) and n["from"] > n["to"]:
            err(f"{nd}: from ({n['from']}) es posterior a to ({n['to']})")
    # Dos épocas distintas solo comparten el año frontera (Abib hasta -536, Nisán desde -536). En ese año gana el nombre
    # que empieza (el de from), sea cual sea el orden de la lista: así lo hace nombreMes en site/js/trayectorias.js.
    # Dos nombres con la misma época exacta son formas del mismo nombre (Hesván y Marhesván): la línea usa el primero.
    epocas = [(n["name"], n.get("from"), n.get("to")) for n in ns
              if isinstance(n, dict) and isinstance(n.get("name"), str)
              and all(k not in n or _entero(n[k]) for k in ("from", "to"))]
    for i, (a, ad, ah) in enumerate(epocas):
        for b, bd, bh in epocas[i + 1:]:
            if (ad, ah) == (bd, bh):
                continue
            ini = max(x for x in (ad, bd, float("-inf")) if x is not None)
            fin = min(x for x in (ah, bh, float("inf")) if x is not None)
            if fin - ini > 0:
                err(f"{donde}: las épocas de '{a}' y '{b}' se solapan más de un año (de {ini} a {fin}); "
                    f"solo pueden compartir el año frontera")
    # El mismo nombre vive en dos sitios: other_names (lo usa la fecha escrita) y names. Tienen que coincidir.
    if m.get("name") not in vistos:
        err(f"{donde}: el nombre principal '{m.get('name')}' no está en 'names'")
    otros = set(m.get("other_names") or [])
    for o in sorted(otros - vistos):
        err(f"{donde}: '{o}' está en other_names pero no en names")
    for o in sorted(vistos - otros - {m.get("name")}):
        err(f"{donde}: '{o}' está en names pero no en other_names, y la fecha escrita («14 abib 1513 a.e.c.») "
            f"no lo entendería")


def validar_fiestas(m, donde, err):
    """Las fiestas de un mes: sus días y el año desde el que se celebran, con fuentes, razón y checked_on. Sin
    'instituted_in', la línea de tiempo pondría la Pascua antes del éxodo o la Dedicación en tiempos de Nehemías."""
    fs = m.get("festivals")
    if fs is None:
        return
    if not isinstance(fs, list) or not fs:
        err(f"{donde}: 'festivals' debe ser una lista no vacía")
        return
    for i, f in enumerate(fs):
        fd = f"{donde} festivals[{i}]"
        if not isinstance(f, dict):
            err(f"{fd}: debe ser un objeto {{name, from, to, instituted_in, sources, reason, checked_on}}")
            continue
        if set(f) - CAMPOS_FIESTA - set(languages.LANGUAGES):
            err(f"{fd}: campos desconocidos {sorted(set(f) - CAMPOS_FIESTA - set(languages.LANGUAGES))}")
        if not isinstance(f.get("name"), str) or not f["name"].strip():
            err(f"{fd}: sin 'name'")
        for k in ("from", "to"):
            if not _entero(f.get(k)) or not 1 <= f[k] <= 30:
                err(f"{fd}.{k} debe ser un día del mes, de 1 a 30")
        if _entero(f.get("from")) and _entero(f.get("to")) and f["from"] > f["to"]:
            err(f"{fd}: el día {f['from']} es posterior al {f['to']}")
        if not _entero(f.get("instituted_in")):
            err(f"{fd}.instituted_in debe ser el año astronómico desde el que se celebra")
        validar_hecho(f, fd, err, estado_obligatorio=False)


def validar_explicacion(cal, err):
    """Los hechos de la página «El calendario»: cada uno con id, título, texto y los cuatro campos de siempre."""
    if "explanation" not in cal:
        return
    lista = cal["explanation"]
    if not isinstance(lista, list) or not lista:
        err("data/calendar.yaml: 'explanation' debe ser una lista no vacía")
        return
    ids = set()
    for i, e in enumerate(lista):
        donde = f"data/calendar.yaml (explanation {e.get('id', i) if isinstance(e, dict) else i})"
        if not isinstance(e, dict):
            err(f"{donde}: debe ser un objeto")
            continue
        if set(e) - CAMPOS_EXPLICACION - set(languages.LANGUAGES):
            err(f"{donde}: campos desconocidos {sorted(set(e) - CAMPOS_EXPLICACION - set(languages.LANGUAGES))}")
        if not ID.match(str(e.get("id"))):
            err(f"{donde}: id '{e.get('id')}' no es un slug ASCII en minúsculas")
        elif e["id"] in ids:
            err(f"{donde}: id repetido")
        ids.add(e.get("id"))
        for k in ("title", "text"):
            if not isinstance(e.get(k), str) or not e[k].strip():
                err(f"{donde}: '{k}' vacío")
        for k in ("checked_on", "status"):
            if k not in e:
                err(f"{donde}: falta '{k}'")
        validar_comun(e, donde, err, None)
        textos_largos(e, donde, err)


CAMPOS_FORMA = {"type", "center", "note", "sources", "reason", "checked_on", "status"}
PARAMETROS_FORMA = {"circle": {"radius_km"}, "ellipse": {"radii_km", "bearing"}, "box": {"bounds"},
                    "polygon": {"vertices"}}


WEEKLY_READING = "data/weekly-reading.yaml"
SCHEDULE_FIELDS = {"sources", "reason", "checked_on", "status", "weeks"}
NO_READING = {"memorial"}   # por qué una semana no tiene lectura
WEEKS_LEFT_DAYS = 60


def _monday(week):
    """El lunes de una semana de la lista, o None si no es un lunes escrito AAAA-MM-DD."""
    try:
        d = datetime.date.fromisoformat(str(week.get("monday")))
    except (AttributeError, ValueError):
        return None
    return d if d.weekday() == 0 else None


def _weeks(datos):
    return [w for s in (datos.get("weekly_reading") or {}).get("schedules") or [] for w in s.get("weeks") or []]


def check_weekly_reading(datos, err):
    """La lectura de cada semana: lunes seguidos, libros y capítulos que existen, cada semana sigue donde acabó la
    anterior (tras el último capítulo de un libro viene el primero del siguiente) y la lista llega a fin de año."""
    for s in (datos.get("weekly_reading") or {}).get("schedules") or []:
        validar_comun(s, WEEKLY_READING, err, datos["sources"])
        for k in sorted(SCHEDULE_FIELDS - set(s)):
            err(f"{WEEKLY_READING}: falta '{k}'")
        for k in sorted(set(s) - SCHEDULE_FIELDS):
            err(f"{WEEKLY_READING}: campo desconocido '{k}'")
        if "weeks" in s and not (isinstance(s["weeks"], list) and s["weeks"]):
            err(f"{WEEKLY_READING}: weeks es una lista con una semana o más")
        textos_largos(s, WEEKLY_READING, err)
    books = {b.get("slug"): b for b in datos["books"]}
    before = expected = None   # el lunes anterior; (num del libro, capítulo) donde debe empezar la lectura siguiente
    for w in _weeks(datos):
        donde = f"{WEEKLY_READING} ({w.get('monday') if isinstance(w, dict) else w})"
        monday = _monday(w)
        if monday is None:
            err(f"{donde}: monday debe ser un lunes, AAAA-MM-DD")
            return
        if before and monday != before + datetime.timedelta(days=7):
            err(f"{donde}: debe ser el lunes siguiente al {before}")
        before = monday
        if "no_reading" in w:
            if set(w) != {"monday", "no_reading"} or w["no_reading"] not in NO_READING:
                err(f"{donde}: una semana sin lectura lleva solo monday y no_reading, uno de {sorted(NO_READING)}")
            continue
        if set(w) != {"monday", "book", "first", "last"}:
            err(f"{donde}: una semana lleva monday, book, first y last, o monday y no_reading")
            continue
        book, first, last = books.get(w["book"]), w["first"], w["last"]
        if not book or not _entero(first) or not _entero(last) or not 1 <= first <= last <= book["chapters"]:
            err(f"{donde}: {w['book']} {first}-{last} no existe en data/books.yaml")
            expected = None
            continue
        if expected and (book["num"], first) != expected:
            err(f"{donde}: {w['book']} {first} no sigue a la lectura anterior")
        expected = (book["num"], last + 1) if last < book["chapters"] else (book["num"] % 66 + 1, 1)
    if before and (before + datetime.timedelta(days=7)).year == before.year:
        err(f"{WEEKLY_READING}: la última semana es la del {before} y la lista debe llegar a fin de año")


def weekly_reading_notice(datos, today):
    """El aviso de que la lista se acaba, o None. No es un error ni cuenta en el presupuesto: depende del día."""
    weeks = _weeks(datos)
    last = _monday(weeks[-1]) if weeks else None
    left = (last + datetime.timedelta(days=7) - today).days if last else 0
    if left >= WEEKS_LEFT_DAYS:
        return None
    return (f"{WEEKLY_READING}: quedan {max(0, left)} días de lista; añade el programa del año siguiente, "
            f"que está en wol.jw.org")


def _par(p):
    return isinstance(p, list) and len(p) == 2 and all(_numero(x) and math.isfinite(x) for x in p) \
        and -90 <= p[0] <= 90 and -180 <= p[1] <= 180


def _radio(x):
    """Un radio de forma: un número finito, mayor que 0 y no mayor que formas.MAX_RADIO_KM."""
    return _numero(x) and math.isfinite(x) and 0 < x <= formas.MAX_RADIO_KM


def validar_forma(f, donde, err, lat, lon, puntos, en_candidato=False, estados=ESTADOS, extra=frozenset()):
    """La forma de una zona (`shape`): un hecho con su fuente y su razón, de un vocabulario cerrado, que contiene el punto
    del lugar o del candidato. Devuelve el contorno, o None si la forma no se puede dibujar."""
    donde = f"{donde} shape"
    if not isinstance(f, dict):
        err(f"{donde}: debe ser un objeto")
        return None
    t = f.get("type")
    if t not in formas.TIPOS:
        err(f"{donde}: type '{t}' no es uno de {list(formas.TIPOS)}")
        return None
    if en_candidato and t == "circle":
        err(f"{donde}: un candidato ya es un círculo (geometry.radius_km); su forma es ellipse, box o polygon")
    validar_hecho(f, donde, err, estados=estados)
    if not str(f.get("note") or "").strip():
        err(f"{donde}: falta note, cómo se calculó el contorno con lo que dice la fuente")
    sobran = set(f) - CAMPOS_FORMA - PARAMETROS_FORMA[t] - set(extra)
    if sobran:
        err(f"{donde}: campos que no son de un {t}: {sorted(sobran)}")
    if "center" in f and (t not in ("circle", "ellipse") or not isinstance(f["center"], dict)
                          or not _par([f["center"].get("lat"), f["center"].get("lon")])):
        err(f"{donde}: center solo va en circle o ellipse, como {{lat, lon}} dentro de rango")
        return None
    bien = True
    if t == "circle" and not _radio(f.get("radius_km")):
        err(f"{donde}: un circle necesita radius_km mayor que 0 y no mayor que {formas.MAX_RADIO_KM}")
        bien = False
    if t == "ellipse":
        r = f.get("radii_km")
        if not (isinstance(r, list) and len(r) == 2 and all(_radio(x) for x in r) and r[0] >= r[1]):
            err(f"{donde}: una ellipse necesita radii_km: [a lo largo, de través], mayores que 0, no mayores que "
                f"{formas.MAX_RADIO_KM} y el primero el mayor")
            bien = False
        if not _numero(f.get("bearing")) or not 0 <= f["bearing"] < 180:
            err(f"{donde}: una ellipse necesita bearing, el rumbo del eje largo en grados, de 0 a menos de 180")
            bien = False
    if t == "box":
        c = f.get("bounds")
        if not (isinstance(c, dict) and set(c) == {"south", "west", "north", "east"}
                and _par([c["south"], c["west"]]) and _par([c["north"], c["east"]])
                and c["south"] < c["north"] and c["west"] < c["east"]):
            err(f"{donde}: un box necesita bounds: {{south, west, north, east}}, con south < north y west < east")
            bien = False
    if t == "polygon":
        vs = f.get("vertices")
        if not isinstance(vs, list) or not 3 <= len(vs) <= formas.MAX_VERTICES:
            err(f"{donde}: un polygon necesita de 3 a {formas.MAX_VERTICES} vertices")
            return None
        for i, v in enumerate(vs):
            if isinstance(v, str):
                if v not in puntos:
                    err(f"{donde}: vertices[{i}] '{v}' no es un lugar con punto exacto (precision: point); escribe [lat, lon]")
                    bien = False
            elif not _par(v):
                err(f"{donde}: vertices[{i}] debe ser [lat, lon] dentro de rango o el id de un lugar con precision: point")
                bien = False
        if bien and len({tuple(p) for p in formas.vertices(f, puntos)}) != len(vs):
            err(f"{donde}: dos vértices caen en el mismo punto")
            bien = False
    if not bien:
        return None
    ring = formas.anillo(f, lat, lon, puntos)
    if t == "polygon" and formas.se_cruza(ring):
        err(f"{donde}: el contorno se cruza o se toca consigo mismo; ordena los vértices alrededor de la zona")
    if lat is not None and not formas.dentro(ring, lat, lon):
        err(f"{donde}: el punto ({lat}, {lon}) queda fuera de la forma; la forma rodea el punto que la representa")
    return ring


def validar_lugar(o, donde, err, fuentes, puntos=None):
    puntos = puntos or {}
    if o.get("type") not in TIPOS_LUGAR:
        err(f"{donde}: type '{o.get('type')}' no es uno de {sorted(TIPOS_LUGAR)}")
    if o.get("precision") not in PRECISION_LUGAR:
        err(f"{donde}: precision '{o.get('precision')}' no válida")
    # El sitio la enlaza tal cual: otro esquema (javascript:, http:) no puede llegar a la ficha.
    if o.get("coord_url") is not None and not str(o["coord_url"]).startswith("https://"):
        err(f"{donde}: coord_url debe ser https")
    cands = o.get("candidates")
    lat, lon = o.get("lat"), o.get("lon")
    sin_punto = cands is not None and lat is None and lon is None
    if not sin_punto:
        if not _numero(lat) or not -90 <= lat <= 90:
            err(f"{donde}: lat fuera de rango" + ("" if cands is not None else " (solo con candidates puede ser null)"))
        if not _numero(lon) or not -180 <= lon <= 180:
            err(f"{donde}: lon fuera de rango" + ("" if cands is not None else " (solo con candidates puede ser null)"))
    if cands is not None:
        if not isinstance(cands, list):
            err(f"{donde}: candidates debe ser una lista")
            cands = []
        if o.get("precision") not in ("zone", "uncertain"):
            err(f"{donde}: con candidates, precision debe ser zone o uncertain")
        if not cands and o.get("status") != "pending":
            err(f"{donde}: candidates vacío solo vale con status: pending")
        for i, c in enumerate(cands):
            cd = f"{donde} candidates[{i}]"
            if not isinstance(c, dict):
                err(f"{cd}: debe ser un objeto")
                continue
            if not str(c.get("name") or "").strip():
                err(f"{cd}: sin name")
            validar_hecho(c, cd, err, estados=ESTADOS_CANDIDATO)
            g = c.get("geometry")
            if not isinstance(g, dict) or g.get("type") not in GEOMETRIAS:
                err(f"{cd}: geometry.type debe ser uno de {sorted(GEOMETRIAS)}")
                continue
            for p, nombre in ((g, "geometry"), (g.get("to"), "geometry.to")):
                if p is None and nombre == "geometry.to":
                    continue
                if not isinstance(p, dict) or not _numero(p.get("lat")) or not _numero(p.get("lon")) \
                        or not -90 <= p["lat"] <= 90 or not -180 <= p["lon"] <= 180:
                    err(f"{cd}: {nombre} necesita lat y lon dentro de rango")
            if g["type"] == "zone" and (not _numero(g.get("radius_km")) or g["radius_km"] <= 0):
                err(f"{cd}: una zona necesita radius_km mayor que 0")
            if g["type"] == "strip" and g.get("to") is None:
                err(f"{cd}: una franja necesita to: {{lat, lon}}")
            if "shape" in c:
                if g["type"] != "zone":
                    err(f"{cd}: shape solo va en un candidato de geometry.type zone")
                elif _numero(g.get("lat")) and _numero(g.get("lon")):
                    validar_forma(c["shape"], cd, err, g["lat"], g["lon"], puntos, en_candidato=True)
            cf = str(c.get("coord_source") or "")
            if cf == "calculation":
                if not str(c.get("note") or "").strip():
                    err(f"{cd}: coord_source calculation necesita note con la cuenta del punto")
            elif cf.startswith("openbible:") and cf[10:]:
                if not str(c.get("coord_url") or "").startswith(f"https://www.openbible.info/geo/ancient/{cf[10:]}/"):
                    err(f"{cd}: coord_url debe ser la ficha de OpenBible de {cf}")
            else:
                err(f"{cd}: coord_source debe ser openbible:<id> o calculation (de dónde sale el punto)")
    if "shape" in o:
        if cands is not None or o.get("precision") != "zone" or sin_punto:
            err(f"{donde}: shape solo va en un lugar con punto y precision: zone; en un lugar incierto va en su candidato")
        elif _numero(lat) and _numero(lon):
            validar_forma(o["shape"], donde, err, lat, lon, puntos)
    if not any(e.get("type") == "perspicacia" for e in o.get("links") or []) and o.get("status") != "pending":
        err(f"{donde}: sin enlace a Perspicacia debe llevar status: pending")


def companion_ids(v):
    """Ids de persona de `companions`, en las dos formas: un id (todo el viaje) o {person, from, to}."""
    return [c.get("person") if isinstance(c, dict) else c for c in v.get("companions") or []]


def anteriores(v):
    """{order: order de la parada de la que se llega a ella, o None en la primera}. Una parada con `branches_from` sale
    de la parada que nombra; las demás siguen a la anterior que no lleva `branches_from`. Sin la clave, cada parada
    sigue a la anterior, como siempre (README.md de la investigación, «Viajes»)."""
    out, tronco = {}, None
    paradas = [p for p in v.get("stops") or [] if isinstance(p, dict) and _entero(p.get("order"))]
    for p in sorted(paradas, key=lambda p: p["order"]):
        # Un branches_from que no es un entero sigue al tronco: validar_ramas ya da el error.
        if not _entero(p.get("branches_from")):
            out[p["order"]] = tronco
            tronco = p["order"]
        else:
            out[p["order"]] = p["branches_from"]
    return out


def camino_paradas(ant, a, b):
    """Paradas de la ruta de la parada a a la parada b, siguiendo hacia atrás desde b; None si a no está en ella. Sin
    destinos en paralelo son a, a+1, ..., b."""
    vistas, x = [], b
    while x is not None and x not in vistas:
        vistas.append(x)
        if x == a:
            return set(vistas)
        x = ant.get(x)
    return None


def validar_paso(p, donde, err):
    """`pass_by` en una parada: el texto o Perspicacia dicen que solo se pasa junto al lugar (Hch 27:7, Salmone)."""
    if "pass_by" in p and (p["pass_by"] is not True or p.get("unknown_area")):
        err(f"{donde}: pass_by solo puede ser true, en una parada con lugar; si se detienen allí, se quita la clave")


def validar_ramas(v, donde, err):
    """`branches_from` en una parada: un destino al que se llega en paralelo desde una parada anterior del mismo viaje
    (2Re 17:6: Halá, Habor junto al río Gozán y las ciudades de los medos). Solo en un viaje de grupo; nombra una parada anterior
    que no es a su vez un destino en paralelo, y de esa parada salen al menos dos caminos."""
    paradas = [p for p in v.get("stops") or [] if isinstance(p, dict)]
    ramas = [(p.get("order"), p["branches_from"]) for p in paradas if "branches_from" in p]
    if not ramas:
        return
    if v.get("person") is not None:
        err(f"{donde}: branches_from solo vale en un viaje de grupo: una persona no llega a dos sitios a la vez, "
            f"un grupo se reparte")
    ordenes = {p.get("order") for p in paradas if _entero(p.get("order"))}
    # Un área desconocida no tiene punto: ni el abanico sale de ella ni llega a ella. Ningún texto lo pide hoy.
    areas = {p.get("order") for p in paradas if "unknown_area" in p and _entero(p.get("order"))}
    de = {o: r for o, r in ramas if _entero(o)}
    validas = set()
    for o, r in ramas:
        pd = f"{donde} stop {o}"
        if not _entero(r) or r not in ordenes or not _entero(o) or r >= o:
            err(f"{pd}: branches_from es el order de una parada anterior del mismo viaje, no {r!r}")
        elif o in areas or r in areas:
            err(f"{pd}: un área desconocida no es salida ni destino en paralelo; el abanico va entre paradas con lugar")
        elif de.get(r) is not None:
            err(f"{pd}: branches_from {r} es a su vez un destino en paralelo; ningún texto sostiene hoy una cadena de "
                f"ramas")
        else:
            validas.add(r)
    ant = anteriores(v)
    salidas = {}
    for x in ant.values():
        if x is not None:
            salidas[x] = salidas.get(x, 0) + 1
    for r in sorted(validas):
        if salidas.get(r, 0) < 2:
            err(f"{donde} stop {r}: de ella sale un solo camino; branches_from se escribe cuando salen dos o más a la vez")
        # La parada que sigue a la salida sin branches_from también es un camino del abanico: tampoco puede ser un área.
        for x in sorted(o for o, a in ant.items() if a == r and o in areas and o not in de):
            err(f"{donde} stop {x}: sigue a la parada {r}, de la que sale un abanico, así que es uno de sus caminos; "
                f"un área desconocida no tiene punto al que llegue el trazo")


def validar_viaje(v, donde, err):
    """Quién viaja y quién acompaña (README.md, «Viajes»). Viaja una persona con ficha (`person`) o un grupo sin ficha
    (`group`, un texto, con `person: null`). Cada acompañante es un id, si va en todo el viaje, o {person, from, to}
    con la parada donde se une y la parada donde se separa. Una persona puede ir en dos tramos que no se tocan. En un
    viaje con destinos en paralelo (`branches_from`), el tramo es la ruta de from a to, que sigue una sola rama, y nadie
    va en todo el viaje: estaría en dos sitios a la vez. Por lo mismo, sus tramos van todos por una misma ruta, nunca uno
    en cada rama."""
    persona, grupo = v.get("person"), v.get("group")
    if grupo is not None and (not isinstance(grupo, str) or not grupo.strip()):
        err(f"{donde}: group debe ser un texto: quién viaja sin ficha de persona («el Arca del pacto»)")
    if persona is None and grupo is None:
        err(f"{donde}: falta quién viaja: person (id de persona) o group (texto, con person: null)")
    elif persona is not None and grupo is not None:
        err(f"{donde}: person y group a la vez; un viaje de grupo lleva person: null")
    comps = v.get("companions")
    if not isinstance(comps, list):
        err(f"{donde}: companions debe ser una lista ([] si nadie acompaña)")
        return
    n = max([p.get("order") for p in v.get("stops") or [] if isinstance(p, dict) and _entero(p.get("order"))] or [0])
    ant = anteriores(v)
    con_ramas = any(isinstance(p, dict) and "branches_from" in p for p in v.get("stops") or [])
    tramos = {}
    for i, c in enumerate(comps):
        if isinstance(c, str):
            pid, a, b = c, 1, n
            if con_ramas:
                err(f"{donde}: companions[{i}] ({pid}) iría en todos los destinos en paralelo a la vez; escribe "
                    f"{{person, from, to}} con la rama que sigue")
                continue
        elif isinstance(c, dict):
            pid, a, b = c.get("person"), c.get("from"), c.get("to")
            if set(c) - {"person", "from", "to"} or not isinstance(pid, str):
                err(f"{donde}: companions[{i}] lleva solo person, from y to")
                continue
            if not _entero(a) or not _entero(b) or not 1 <= a <= b <= n:
                err(f"{donde}: companions[{i}] ({pid}): from y to son paradas del viaje, 1 <= from <= to <= {n}")
                continue
            if camino_paradas(ant, a, b) is None:
                err(f"{donde}: companions[{i}] ({pid}): la parada {b} no está en la ruta que sale de la parada {a}; "
                    f"un tramo sigue una sola rama")
                continue
            # Todo el viaje son las paradas con orden 1 en adelante: un área de origen (order 0) no cuenta.
            if camino_paradas(ant, a, b) == {o for o in ant if o >= 1}:
                err(f"{donde}: companions[{i}] ({pid}) va en todo el viaje: se escribe solo su id")
        else:
            err(f"{donde}: companions[{i}] debe ser un id de persona o {{person, from, to}}")
            continue
        if pid == persona:
            err(f"{donde}: companions[{i}]: {pid} es quien viaja")
        # Dos tramos en ramas distintas no caben en una ruta: ese es el error, aunque compartan la salida. Si van por
        # la misma ruta, dos tramos pegados (1-2 y 3-4) son uno solo (1-4): tampoco se tocan. Con ramas, se tocan si
        # comparten una parada o si uno sale de la última del otro.
        mio = camino_paradas(ant, a, b) or set()
        for x, y in tramos.get(pid, []):
            otro = camino_paradas(ant, x, y) or set()
            if camino_paradas(ant, b, y) is None and camino_paradas(ant, y, b) is None:
                err(f"{donde}: companions[{i}]: {pid} ya va en las paradas {x} a {y}, en otra rama; no llega a dos "
                    f"destinos en paralelo")
            elif mio & otro or any(ant.get(s) in otro for s in mio) or any(ant.get(s) in mio for s in otro):
                err(f"{donde}: companions[{i}]: {pid} ya va en las paradas {x} a {y}; un tramo pegado se une a ese")
        tramos.setdefault(pid, []).append((a, b))


def validar_persona(o, donde, err):
    if "disambiguation" in o and not str(o.get("disambiguation") or "").strip():
        err(f"{donde}: disambiguation vacía")
    ncc = o.get("distinct_from")
    if ncc is not None and (not isinstance(ncc, list) or not all(ID.match(str(x)) for x in ncc)):
        err(f"{donde}: distinct_from debe ser una lista de ids de personas")
    if ncc and not str(o.get("disambiguation") or "").strip():
        err(f"{donde}: lleva distinct_from y le falta disambiguation, el texto que dice qué la separa de sus homónimos")
    na = o.get("not_claimed")
    if na is not None and not isinstance(na, list):
        err(f"{donde}: not_claimed debe ser una lista de frases")
    if "relations" in o and not isinstance(o["relations"], list):
        err(f"{donde}: relations debe ser una lista")


def validar_alternativas(o, donde, err, meses):
    alts = o.get("alternatives")
    if alts is None:
        return
    if not isinstance(alts, list):
        err(f"{donde}: alternatives debe ser una lista")
        return
    for i, a in enumerate(alts):
        ad = f"{donde} alternatives[{i}]"
        if not isinstance(a, dict):
            err(f"{ad}: debe ser un objeto {{date, sources, note}}")
            continue
        if not isinstance(a.get("sources"), list) or not a.get("sources"):
            err(f"{ad}: 'sources' vacío (solo con una fuente que jw.org haya usado)")
        if not str(a.get("note") or "").strip():
            err(f"{ad}: 'note' vacía")
        if "date" not in a:
            err(f"{ad}: sin date")
        else:
            validar_fecha(a["date"], ad, err, meses, o.get("status"))
            if (a.get("date") or {}).get("chronology") != "secular":
                err(f"{ad}: una alternativa lleva date.chronology: secular")


def validar_recorrido(o, donde, err):
    paradas = o.get("stops")
    if not isinstance(paradas, list) or not paradas:
        err(f"{donde}: stops vacío")
        return
    for i, p in enumerate(paradas):
        pd = f"{donde} stops[{i}]"
        if not isinstance(p, dict):
            err(f"{pd}: debe ser un objeto")
            continue
        for k in REQ_PARADA_RECORRIDO:
            if k not in p:
                err(f"{pd}: falta '{k}'")
        if "t" in p and (not _numero(p["t"]) or not -4100 <= p["t"] <= 2100):
            err(f"{pd}: t debe ser un año (número, astronómico) entre -4100 y 2100")
        if not str(p.get("text") or "").strip():
            err(f"{pd}: text vacío")
        if not isinstance(p.get("passages"), list):
            err(f"{pd}: passages debe ser una lista")
        if "unknown" in p and not str(p.get("unknown") or "").strip():
            err(f"{pd}: unknown vacío")
        q = p.get("question")
        if q is not None:
            if not isinstance(q, dict):
                err(f"{pd}: question debe ser un objeto {{text, options, answer, explanation}}")
                continue
            for k in ("text", "options", "answer", "explanation"):
                if not q.get(k):
                    err(f"{pd}: question sin '{k}'")
            ops = q.get("options")
            if not isinstance(ops, list) or len(ops) < 2:
                err(f"{pd}: question.options necesita al menos dos opciones")
            elif q.get("answer") not in ops:
                err(f"{pd}: question.answer tiene que ser una de las opciones")


def validar_hallazgo(o, donde, err, fuentes):
    if not isinstance(o.get("relates_to"), list):
        err(f"{donde}: relates_to debe ser una lista de selecciones tipo:id")
    if "identification" in o and o["identification"] not in IDENTIFICACIONES:
        err(f"{donde}: identification '{o['identification']}' no es una de {sorted(IDENTIFICACIONES)}")
    if "kept_at" in o and (not isinstance(o["kept_at"], str) or not o["kept_at"].strip()):
        err(f"{donde}: kept_at debe ser un texto")
    if "not_claimed" in o and not isinstance(o["not_claimed"], list):
        err(f"{donde}: not_claimed debe ser una lista de frases")
    niveles = {(fuentes.get(fid) or {}).get("level") for fid in o.get("sources") or []}
    if 2 in niveles and 1 not in niveles:
        err(f"{donde}: una fuente de nivel 2 solo vale junto a una de nivel 1 que la cite")


# ---------------------------------------------------------------- el vocabulario (modelo.md, sección 5)

PLACEHOLDERS = {"owner", "target", "office"}
OWNS_TYPE = {"self", "first_id", "by_word"}
OWNS_WORD = {"self", "target", "first_named"}
FAMILIES = {"parents", "spouses", "children", "siblings"}


def check_vocabulary(voc, err):
    """El vocabulario es coherente: cada tipo y cada palabra tienen sus dos verbos, cada inversa existe, es del mismo
    tipo y vuelve, dos cargos no comparten texto, y cada papel de un tipo de suceso existe."""
    donde = "data/vocabulary.yaml"
    types, words = voc.get("types") or {}, voc.get("words") or {}
    offices, certainty = voc.get("offices") or {}, voc.get("certainty") or {}
    event_types, event_roles = voc.get("event_types") or {}, voc.get("event_roles") or {}

    def check_verb(texto, que):
        if not isinstance(texto, str) or not texto.strip():
            err(f"{donde}: {que} sin texto")
            return
        try:
            campos = {c for _, c, _, _ in string.Formatter().parse(texto) if c is not None}
        except ValueError:
            err(f"{donde}: {que} «{texto}» tiene llaves mal cerradas")
            return
        if campos - PLACEHOLDERS:
            err(f"{donde}: {que} «{texto}» usa {sorted(campos - PLACEHOLDERS)}; solo valen {sorted(PLACEHOLDERS)}")

    for t, d in types.items():
        if not isinstance(d, dict):
            err(f"{donde}: types.{t} debe ser un mapa")
            continue
        if d.get("target") not in ("person", "place"):
            err(f"{donde}: types.{t}.target debe ser person o place")
        if d.get("word") not in ("none", "optional", "required"):
            err(f"{donde}: types.{t}.word debe ser none, optional o required")
        if d.get("key_field") not in ("word", "office"):
            err(f"{donde}: types.{t}.key_field debe ser word u office")
        if d.get("owns") not in OWNS_TYPE:
            err(f"{donde}: types.{t}.owns debe ser uno de {sorted(OWNS_TYPE)}")
        for r in d.get("requires") or []:
            if r not in ("office", "certainty"):
                err(f"{donde}: types.{t}.requires nombra '{r}', que no es office ni certainty")
        if d.get("key_field") == "office" and "office" not in (d.get("requires") or []):
            err(f"{donde}: types.{t} tiene el cargo en la clave, así que requires lleva office")
        if "office" in (d.get("requires") or []) and d.get("key_field") != "office":
            err(f"{donde}: types.{t} lleva office, así que su key_field es office: si no, dos cargos de una persona "
                f"chocan (Samuel, profeta y juez)")
        check_verb(d.get("verb"), f"types.{t}.verb")
        check_verb(d.get("inverse_verb"), f"types.{t}.inverse_verb")
    for w, d in words.items():
        if not isinstance(d, dict):
            err(f"{donde}: words.{w} debe ser un mapa")
            continue
        t = d.get("type")
        if t not in types:
            err(f"{donde}: words.{w}.type '{t}' no es un tipo")
        elif (types[t] or {}).get("word") == "none":
            err(f"{donde}: words.{w} es de {t}, que no lleva palabra")
        if not str(d.get("es") or "").strip():
            err(f"{donde}: words.{w} sin 'es'")
        if d.get("owns") not in OWNS_WORD:
            err(f"{donde}: words.{w}.owns debe ser uno de {sorted(OWNS_WORD)}")
        if "family" in d and d["family"] not in FAMILIES:
            err(f"{donde}: words.{w}.family debe ser uno de {sorted(FAMILIES)}")
        check_verb(d.get("verb"), f"words.{w}.verb")
        check_verb(d.get("inverse_verb"), f"words.{w}.inverse_verb")
        inversas = d.get("inverse")
        if not isinstance(inversas, list):
            err(f"{donde}: words.{w}.inverse debe ser una lista (vacía si no tiene)")
            continue
        for inv in inversas:
            if inv not in words:
                err(f"{donde}: words.{w}.inverse nombra '{inv}', que no es una palabra")
            elif (words[inv] or {}).get("type") != t:
                err(f"{donde}: words.{w}.inverse nombra '{inv}', que es de otro tipo")
            elif w not in ((words[inv] or {}).get("inverse") or []):
                err(f"{donde}: words.{w}.inverse nombra '{inv}', pero la inversa de '{inv}' no vuelve a '{w}'")
    vistos = set()
    for i, o in enumerate(voc.get("outside") or []):
        if not isinstance(o, dict) or o.get("type") not in types or not str(o.get("caption") or "").strip() \
                or not str(o.get("why") or "").strip():
            err(f"{donde}: outside[{i}] necesita type (un tipo), caption y why")
            continue
        if (o["type"], o["caption"]) in vistos:
            err(f"{donde}: outside[{i}]: «{o['caption']}» ya está en outside para {o['type']}")
        vistos.add((o["type"], o["caption"]))
    textos = collections.Counter(str((d or {}).get("es") or "") for d in offices.values())
    for o, d in offices.items():
        if not str((d or {}).get("es") or "").strip():
            err(f"{donde}: offices.{o} sin 'es'")
        elif textos[d["es"]] > 1:
            err(f"{donde}: offices.{o}: el texto «{d['es']}» es de más de un cargo")
    for c, d in certainty.items():
        check_verb((d or {}).get("verb"), f"certainty.{c}.verb")
    for e, d in event_types.items():
        if (d or {}).get("role") not in event_roles:
            err(f"{donde}: event_types.{e}.role '{(d or {}).get('role')}' no es un papel de event_roles")
    for r, d in event_roles.items():
        check_verb((d or {}).get("verb"), f"event_roles.{r}.verb")


# ---------------------------------------------------------------- relaciones (modelo.md, secciones 5, 6 y 10)

def _same_date(r, s):
    """False si las dos llevan fecha y es distinta: entonces son dos tramos y no un par doble."""
    a, b = r.get("date"), s.get("date")
    if isinstance(a, dict) and isinstance(b, dict):
        return (a.get("from"), a.get("to")) == (b.get("from"), b.get("to"))
    return True


def _is_pair(r, s, words):
    """r en X hacia Y y s en Y hacia X son el mismo par: palabras inversas entre sí, o el mismo tipo sin palabra."""
    if r.get("type") != s.get("type") or not _same_date(r, s):
        return False
    wr, ws = r.get("word"), s.get("word")
    if wr and ws:
        return ws in ((words.get(wr) or {}).get("inverse") or []) or wr in ((words.get(ws) or {}).get("inverse") or [])
    return not wr and not ws


def check_relations(datos, err, warn):
    """Cada relación de cada persona contra el vocabulario: tipo, destino, palabra o texto propio, cargo, certeza,
    los campos de todo hecho anidado y la clave; y, entre fichas, el par escrito dos veces y la ficha que manda."""
    voc = datos["vocabulary"]
    types, words = voc.get("types") or {}, voc.get("words") or {}
    offices, certainty = voc.get("offices") or {}, voc.get("certainty") or {}
    outside = {(o.get("type"), o.get("caption")): o for o in voc.get("outside") or [] if isinstance(o, dict)}
    usados = set()                               # (tipo, caption) que lleva alguna relación
    meses = {m.get("id") for m in datos["calendar"].get("months") or []}
    citadas = cited_relations(datos)
    buscador = bible_coverage.Citas(datos["books"])
    hacia = collections.defaultdict(list)        # (x, y) -> [(fichero, índice, relación)], solo destinos persona
    # (persona, cargo, lugar) -> periodo: el cargo que build.py deriva de cada periodo con person (modelo.md, sección 8).
    de_periodo = {(pe["person"], pe.get("office") or pe.get("type"), (pe.get("places") or [None])[0]): pe.get("id")
                  for pe in datos["periods"] if isinstance(pe, dict) and pe.get("person")}
    for o in datos["people"]:
        pid, donde = o.get("id"), o["_fichero"]
        rels = o.get("relations") or []
        if not isinstance(rels, list):
            continue
        for i, r in enumerate(rels):
            rd = f"{donde} relations[{i}]"
            if not isinstance(r, dict):
                err(f"{rd}: debe ser un objeto")
                continue
            t = r.get("type")
            tdef = types.get(t)
            if not isinstance(tdef, dict):
                err(f"{rd}: type '{t}' no es un tipo de data/vocabulary.yaml ({', '.join(types)})")
                validar_hecho(r, rd, err)
                continue
            # destino
            if tdef.get("target") == "person":
                if not r.get("person") or "place" in r:
                    err(f"{rd}: {t} lleva 'person' (y no 'place')")
                elif r["person"] == pid:
                    err(f"{rd}: una persona no se relaciona consigo misma")
                else:
                    hacia[(pid, r["person"])].append((donde, i, r))
            else:
                if "person" in r:
                    err(f"{rd}: {t} lleva 'place' (y no 'person')")
                if not r.get("place") and not tdef.get("target_optional"):
                    err(f"{rd}: {t} necesita 'place'")
            # palabra o texto propio
            w, cap = r.get("word"), r.get("caption")
            if "word" in r:
                if w not in words:
                    err(f"{rd}: word '{w}' no está en data/vocabulary.yaml")
                elif (words[w] or {}).get("type") != t:
                    err(f"{rd}: word '{w}' es de {(words[w] or {}).get('type')}, no de {t}")
                if "caption" in r:
                    err(f"{rd}: lleva word y caption a la vez; una relación dice una cosa o la otra")
            if "caption" in r and not str(cap or "").strip():
                err(f"{rd}: caption vacío")
            if "inverse_caption" in r and ("caption" not in r or not str(r["inverse_caption"] or "").strip()):
                err(f"{rd}: inverse_caption solo vale, no vacío, junto a un caption")
            if tdef.get("word") == "required" and not w and not cap:
                err(f"{rd}: una relación {t} lleva word (o caption mientras se decide su palabra)")
            if cap:
                fuera = outside.get((t, cap))
                usados.add((t, cap))
                if fuera is None:
                    warn("unlisted_caption", f"{rd}: el texto «{cap}» no es una palabra ni está en outside del "
                                             f"vocabulario; elige una palabra o añade el texto con su porqué")
                elif fuera.get("fix"):
                    warn("outside_pending", f"{rd}: «{cap}» espera la decisión {fuera['fix']} de modelo.md")
            if t == "kin" and not w and not cap:
                warn("kin_without_word", f"{rd}: kin sin word dice «pariente» sin grado (decisión K5)")
            if t == "accompanies" and not w and not cap and "date" not in r:
                warn("bare_company", f"{rd}: accompanies sin word, sin caption y sin date solo dice que estuvieron "
                                     f"juntos (decisión T2)")
            if w in words and (words[w] or {}).get("owns") == "target" and r.get("person"):
                r["_owns_target"] = True
            # cargo y certeza
            requiere = set(tdef.get("requires") or [])
            if "office" in r:
                if "office" not in requiere:
                    err(f"{rd}: office solo va en succeeds y holds_office, no en {t}")
                elif r["office"] not in offices:
                    err(f"{rd}: office '{r['office']}' no es un cargo de data/vocabulary.yaml")
            if t == "holds_office" and (pid, r.get("office"), r.get("place")) in de_periodo:
                err(f"{rd}: el periodo {de_periodo[(pid, r.get('office'), r.get('place'))]} ya da este cargo y "
                    f"build.py lo deriva de él; quita la relación (no se escribe a mano lo que dice un periodo)")
            if "certainty" in r:
                if "certainty" not in requiere:
                    err(f"{rd}: certainty solo va en same_as, no en {t}")
                elif r["certainty"] not in certainty:
                    err(f"{rd}: certainty '{r['certainty']}' no es una de {sorted(certainty)}")
            for campo in sorted(requiere - set(r)):
                codigo = MISSING_WARNS.get((t, campo))
                if codigo:
                    warn(codigo, f"{rd}: {t} sin {campo}")
                else:
                    err(f"{rd}: {t} lleva {campo}")
            if t == "same_as":
                if r.get("inferred") is not True:
                    err(f"{rd}: same_as lleva inferred: true (la identidad la deduce la publicación)")
                if r.get("person") and str(pid) > str(r["person"]):
                    warn("same_as_owner", f"{rd}: same_as va en la ficha cuyo id va primero, la de "
                                          f"{r['person']} (decisión O3)")
            # lo de todo hecho anidado
            if not isinstance(r.get("inferred"), bool):
                err(f"{rd}: inferred debe ser true o false")
            validar_hecho(r, rd, err)
            if "date" in r:
                validar_fecha(r["date"], rd, err, meses, r.get("status"))
            # referencia (sección 10)
            if id(r) not in citadas and not bible_coverage.citas(r, datos, bible_coverage.RELATION, buscador):
                warn("no_reference", f"{rd}: {bible_coverage.relation_key(pid, r, voc)} no cita ningún pasaje, no "
                                     f"tiene un capítulo entre sus sources y ningún tramo de la cobertura la cita; "
                                     f"su arista no se dibuja")
        keys_of_one_file(pid, donde, rels, voc, err)
    # Un texto de outside que no lleva ninguna relación sobra: se quita, y vuelve con su porqué si una lo pide. Solo
    # cuando el vocabulario es de la misma carpeta que las fichas: con --data y sin vocabulary.yaml faltan fichas.
    if datos.get("_vocabulario_propio"):
        for tipo, cap in outside:
            if cap and (tipo, cap) not in usados:
                err(f"data/vocabulary.yaml: outside «{cap}» ({tipo}) no lo lleva ninguna relación; quítalo")
    pairs(hacia, words, warn)
    parents_children(hacia, words, err)


def cited_relations(datos):
    """id() de cada relación que cita algún tramo de la cobertura, en entities o en mentions."""
    idx = bible_coverage._indices(datos)
    out = set()
    for obj in (datos.get("coverage") or {}).values():
        for cap in bible_coverage._capitulos(obj).values():
            for t in (cap or {}).get("spans") or [] if isinstance(cap, dict) else []:
                for campo in ("entities", "mentions"):
                    for ref in (t.get(campo) or []) if isinstance(t, dict) and isinstance(t.get(campo), list) else []:
                        if str(ref).startswith(f"{bible_coverage.RELATION}:"):
                            carpeta, found = bible_coverage.resolver(ref, datos, idx)
                            if carpeta == bible_coverage.RELATION:
                                out.update(id(r) for r in found)
    return out


def keys_of_one_file(pid, donde, rels, voc, err):
    """Dos relaciones de una ficha no comparten clave (type, destino, word u office, date.from). Varias con el mismo
    tipo, destino y palabra son tramos: cada una lleva su date.from. Lo mismo dos con caption, el mismo tipo y el
    mismo destino, porque el caption no entra en la clave."""
    grupos = collections.defaultdict(list)
    con_texto = collections.defaultdict(list)
    for i, r in enumerate(rels):
        if not isinstance(r, dict) or not r.get("type"):
            continue
        destino = bible_coverage.relation_target(r) or "-"
        grupos[(r["type"], destino, bible_coverage.relation_kf(r, voc))].append((i, r))
        if r.get("caption"):
            con_texto[(r["type"], destino)].append((i, r))
    ya = set()
    for (t, destino, kf), lista in grupos.items():
        if len(lista) < 2:
            continue
        indices = ", ".join(str(i) for i, _ in lista)
        ya.add(frozenset(i for i, _ in lista))
        if any(bible_coverage.relation_from(r) is None for _, r in lista):
            err(f"{donde}: relations[{indices}] son {len(lista)} relaciones {t} hacia {destino}"
                f"{' con ' + kf if kf else ''}; como tramos, cada una lleva date.from, o son la misma y se funden")
            continue
        for frm, n in collections.Counter(bible_coverage.relation_from(r) for _, r in lista).items():
            if n > 1:
                err(f"{donde}: relations[{indices}]: {n} relaciones con la misma clave "
                    f"{pid}/{t}/{destino}{'/' + kf if kf else ''}@{frm}")
    for (t, destino), lista in con_texto.items():
        if len(lista) < 2 or frozenset(i for i, _ in lista) in ya:
            continue
        if any(bible_coverage.relation_from(r) is None for _, r in lista):
            err(f"{donde}: relations[{', '.join(str(i) for i, _ in lista)}] son {len(lista)} relaciones {t} con "
                f"caption hacia {destino}; el caption no entra en la clave, así que cada una lleva date.from")


def pairs(hacia, words, warn):
    """pair_twice: el mismo par escrito en las dos fichas. wrong_owner: una palabra owns: target sin copia en la
    otra ficha, es decir, escrita solo en la ficha que no manda."""
    for (x, y), lista in sorted(hacia.items()):
        otras = hacia.get((y, x)) or []
        for donde, i, r in lista:
            pareja = [(d2, j, s) for d2, j, s in otras if _is_pair(r, s, words)]
            if r.pop("_owns_target", False) and not pareja:
                warn("wrong_owner", f"{donde} relations[{i}]: word {r.get('word')} va en la ficha de {y}, con su "
                                    f"inversa ({', '.join((words.get(r.get('word')) or {}).get('inverse') or [])}); "
                                    f"escrita aquí está en la ficha que no manda (decisiones K1 y K2)")
            if x < y:
                for d2, j, s in pareja:
                    warn("pair_twice", f"{donde} relations[{i}] y {d2} relations[{j}]: el mismo par {r.get('type')} "
                                       f"entre {x} y {y} está en las dos fichas; se queda una (decisiones K3 y K4)")


def parents_children(hacia, words, err):
    """Una relación kin escrita en X con persona Y y palabra W dice «Y es el W de X». Si X e Y se la dicen los dos
    con palabras de padres o de hijos, uno pone una de padre y el otro una de hijo."""
    def family_of(r):
        return (words.get(r.get("word")) or {}).get("family") if r.get("type") == "kin" else None

    for (x, y), lista in sorted(hacia.items()):
        if x > y:
            continue
        for donde, _, r in lista:
            fx = family_of(r)
            if fx not in ("parents", "children"):
                continue
            for d2, _, s in hacia.get((y, x)) or []:
                fy = family_of(s)
                if fy in ("parents", "children") and fx == fy:
                    err(f"{donde}: {x} llama a {y} «{r.get('word')}» y {d2} llama a {x} «{s.get('word')}»; una "
                        f"relación kin dice «person es el word de esta ficha», así que un lado lleva palabra de padre "
                        f"y el otro de hijo")


# ---------------------------------------------------------------- sucesos (modelo.md, sección 7)

RE_PASAJE = re.compile(r"^\s*((?:[123]\s?)?[^\d\s][^\d]*?)\.?\s+(\d[\d:,;\s–-]*)$")
# Un tramo entre comas y puntos y comas: «v», «c:v», «v-v», «c:v-v» o «c:v-c:v». Nada vacío ni de más.
RE_TRAMO = re.compile(r"^\s*(\d+)(?::(\d+))?(?:\s*-\s*(\d+)(?::(\d+))?)?\s*$")
_FORMAS_LIBRO = {}


def check_passages(o, donde, err, libros):
    """Cada pasaje de passages cae en un capítulo del libro y en un versículo de ese capítulo (verses de
    data/books.yaml): «Mal 3:19» es un error, porque Malaquías 3 tiene 18. Formas: «Rut 1:1-5», «1Sa 15:32, 33»,
    «Joe 1:1-3:21», «Mt 26:30, 36-56», «Abd 11-14» (libro de un capítulo) y «Sl 34» (capítulos enteros)."""
    clave = id(libros)
    if clave not in _FORMAS_LIBRO:
        _FORMAS_LIBRO.clear()
        _FORMAS_LIBRO[clave] = bible_coverage.Citas(libros).por_forma
    por_forma = _FORMAS_LIBRO[clave]
    for i, pasaje in enumerate(o.get("passages") or []):
        pd = f"{donde} passages[{i}] «{pasaje}»"
        m = RE_PASAJE.match(str(pasaje))
        libro = por_forma.get(bible_coverage._norm(m.group(1))) if m else None
        if not libro:
            err(f"{pd}: no se entiende como «<libro> <capítulo>:<versículos>» de data/books.yaml")
            continue
        items = [item for seg in m.group(2).replace("–", "-").split(";") for item in seg.split(",")]
        malos = [item.strip() for item in items if not RE_TRAMO.match(item)]
        if malos:
            err(f"{pd}: {', '.join(f'«{x}»' for x in malos)} no es un tramo «v», «c:v», «v-v», «c:v-v» ni «c:v-c:v» "
                f"(sin huecos entre comas y puntos y comas, ni dos puntos o guiones de más)")
            continue
        n, versos = int(libro.get("chapters") or 0), libro.get("verses")
        tramos = [RE_TRAMO.match(item).groups() for item in items]
        solo_caps = n > 1 and tramos[0][1] is None
        cap = 1 if n == 1 else None
        puntos = []
        for x1, y1, x2, y2 in tramos:
            for x, y in ((x1, y1), (x2, y2)):
                if x is None:
                    continue
                if y is not None:
                    cap = int(x)
                    puntos.append((cap, int(y)))
                elif solo_caps:
                    puntos.append((int(x), None))
                elif cap is not None:
                    puntos.append((cap, int(x)))
        for c, v in puntos:
            if not 1 <= c <= n:
                err(f"{pd}: {libro.get('name')} no tiene capítulo {c} (tiene {n})")
            elif v is not None and isinstance(versos, list) and len(versos) == n and not 1 <= v <= versos[c - 1]:
                err(f"{pd}: {libro.get('name')} {c} no tiene versículo {v} (tiene {versos[c - 1]})")


def check_event(o, donde, err, warn, datos, meses):
    check_passages(o, donde, err, datos["books"])
    voc = datos["vocabulary"]
    event_types, event_roles = voc.get("event_types") or {}, voc.get("event_roles") or {}
    places = {p.get("id") for p in datos["places"]}
    t = o.get("type")
    if "type" in o and t not in event_types:
        err(f"{donde}: type '{t}' no es un tipo de suceso ({', '.join(event_types)})")
    roles = o.get("roles")
    papeles = []
    if roles is not None:
        if not isinstance(roles, dict):
            err(f"{donde}: roles debe ser un mapa {{<id de persona>: <papel>}}")
            roles = {}
        for pid, v in roles.items():
            rd = f"{donde} roles.{pid}"
            if pid not in (o.get("people") or []):
                err(f"{rd}: '{pid}' tiene papel pero no está en people")
            if isinstance(v, dict):
                if set(v) - CAMPOS_PAPEL:
                    err(f"{rd}: campos desconocidos {sorted(set(v) - CAMPOS_PAPEL)}")
                papel = v.get("role")
                if "date" in v:
                    validar_fecha(v["date"], rd, err, meses, o.get("status"))
                if "place" in v and v["place"] not in places:
                    err(f"{rd}: place '{v['place']}' no existe en data/places/")
            else:
                papel = v
            if papel not in event_roles:
                err(f"{rd}: papel '{papel}' no es uno de {sorted(event_roles)}")
            papeles.append(papel)
    if t in event_types:
        if roles != {} and (event_types[t] or {}).get("role") not in papeles:
            warn("type_without_role", f"{donde}: type {t} sin nadie con el papel "
                                      f"{(event_types[t] or {}).get('role')}; si quien lo hace no tiene ficha, "
                                      f"roles: {{}} y dilo en la reason")
    elif "type" not in o and RE_TITULO_PAPEL.match(str(o.get("title") or "")):
        warn("title_type", f"{donde}: «{o.get('title')}» sin type: el sitio lee del título quién nace o muere "
                           f"(decisiones E1 a E3)")


# ---------------------------------------------------------------- integridad: cada id nombrado existe

SELECTION_TYPES = {"person": "people", "place": "places", "event": "events", "period": "periods",
                   "journey": "journeys", "letter": "letters", "find": "finds", "tour": "tours"}


def _strip_accents(s):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", str(s)) if unicodedata.category(c) != "Mn")


def selection_exists(datos, sel, ids):
    """¿Existe la selección «tipo:id»? tipo en inglés (person, place, event, period, journey, letter, find, tour,
    book, stop, passage). Parada: «journey/order». Pasaje: «<abbr sin tildes>-<cap>» (hch-16)."""
    tipo, _, oid = str(sel).partition(":")
    if not oid:
        return False
    if tipo in SELECTION_TYPES:
        return oid in ids[SELECTION_TYPES[tipo]]
    if tipo == "stop":
        viaje, _, orden = oid.partition("/")
        v = next((v for v in datos["journeys"] if v.get("id") == viaje), None)
        return bool(v) and any(str(p.get("order")) == orden for p in v.get("stops") or [])
    if tipo == "book":
        return any(l.get("slug") == oid for l in datos["books"])
    if tipo == "passage":
        m = re.match(r"^([1-3]?[a-z]+)-(\d+)$", oid)
        if not m:
            return False
        libro = next((l for l in datos["books"] if _strip_accents(l.get("abbr", "")).lower() == m.group(1)), None)
        return bool(libro) and 1 <= int(m.group(2)) <= int(libro.get("chapters") or 0)
    return False


def integrity(datos):
    """Cada id que nombra una ficha, una fuente o un tramo existe."""
    errores = list(datos.get("_errores") or [])
    fuentes = datos["sources"]
    ids = {t: {o.get("id") for o in datos[t]} for t in TYPES}

    def ref(fichero, que, valor, tipo):
        if valor not in ids[tipo]:
            errores.append(f"{fichero}: {que} '{valor}' no existe en data/{tipo}/")

    def check_source(fichero, camino, fid):
        if fid in fuentes:
            return
        cap = chapter_of(fid, datos["books"])
        if cap:
            errores.append(f"{fichero}: fuente '{fid}' ({camino.lstrip('.')}): {cap[0]['name']} no tiene "
                           f"capítulo {cap[1]} (tiene {cap[0].get('chapters')})")
        else:
            errores.append(f"{fichero}: fuente '{fid}' ({camino.lstrip('.')}) no existe en data/sources/")

    for l in datos["books"]:
        for camino, fid in sources_of(l):
            check_source(f"data/books.yaml ({l.get('slug')})", camino, fid)
    for m in datos["calendar"].get("months") or []:
        for camino, fid in sources_of(m):
            check_source(f"data/calendar.yaml ({m.get('id')})", camino, fid)
    for e in datos["calendar"].get("explanation") or []:
        for camino, fid in sources_of(e):
            check_source(f"data/calendar.yaml (explanation {e.get('id')})", camino, fid)
    for x in (datos.get("weekly_reading") or {}).get("schedules") or []:
        for camino, fid in sources_of(x):
            check_source(WEEKLY_READING, camino, fid)

    for tipo in TYPES:
        for o in datos[tipo]:
            f = o["_fichero"]
            for camino, fid in sources_of(clean(o)):
                check_source(f, camino, fid)
            for i, r in enumerate(o.get("relations") or [] if isinstance(o.get("relations"), list) else []):
                if not isinstance(r, dict):
                    continue
                if r.get("person") is not None:
                    ref(f, f"relations[{i}].person", r["person"], "people")
                if r.get("place") is not None:
                    ref(f, f"relations[{i}].place", r["place"], "places")
            for pid in o.get("distinct_from") or []:
                ref(f, "distinct_from", pid, "people")
            if tipo == "journeys":
                if o.get("person") is not None:
                    ref(f, "person", o.get("person"), "people")
                for p in companion_ids(o):
                    ref(f, "companions", p, "people")
                for p in o.get("stops") or []:
                    # Un área desconocida no tiene lugar: lo comprueba validar_areas.
                    if p.get("place") is not None or "unknown_area" not in p:
                        ref(f, f"stop {p.get('order')}: place", p.get("place"), "places")
            elif tipo == "letters":
                ref(f, "writer", o.get("writer"), "people")
                for lid in o.get("written_in") or []:
                    ref(f, "written_in", lid, "places")
                for lid in (o.get("recipients") or {}).get("places") or []:
                    ref(f, "recipients.places", lid, "places")
                for pid in (o.get("recipients") or {}).get("people") or []:
                    ref(f, "recipients.people", pid, "people")
                for pid in o.get("carriers") or []:
                    ref(f, "carriers", pid, "people")
                for pid in o.get("people") or []:
                    ref(f, "people", pid, "people")
            elif tipo == "events":
                for lid in o.get("places") or []:
                    ref(f, "place", lid, "places")
                for pid in o.get("people") or []:
                    ref(f, "person", pid, "people")
                orden = o.get("narrative_order")
                tras = orden.get("after") if isinstance(orden, dict) else None
                if isinstance(tras, str):
                    ref(f, "narrative_order.after", tras, "events")
                elif tras is not None:
                    errores.append(f"{f}: narrative_order.after debe ser el id de un suceso, no {type(tras).__name__}")
                for pid in o.get("present") or []:
                    if pid not in (o.get("people") or []):
                        errores.append(f"{f}: present nombra a '{pid}', que no está en people")
            elif tipo == "periods":
                for lid in o.get("places") or []:
                    ref(f, "place", lid, "places")
                if o.get("person") is not None:
                    ref(f, "person", o["person"], "people")
            elif tipo == "finds":
                ref(f, "found_at", o.get("found_at"), "places")
                for sel in o.get("relates_to") or []:
                    if not selection_exists(datos, sel, ids):
                        errores.append(f"{f}: relates_to '{sel}' no existe (formato tipo:id, p. ej. place:corinto)")
            elif tipo == "tours":
                for i, p in enumerate(o.get("stops") or []):
                    sel = (p or {}).get("sel")
                    if not selection_exists(datos, sel, ids):
                        errores.append(f"{f}: stops[{i}].sel '{sel}' no existe (formato tipo:id, p. ej. place:corinto)")
    errores.extend(bible_coverage.errores_referencias(datos))
    return errores


# ---------------------------------------------------------------- todo junto

def validar(datos):
    """Devuelve (errores, avisos); cada aviso es (código, texto)."""
    errores, avisos = [], []
    err = errores.append

    def warn(codigo, texto):
        if codigo in PROMOTED:
            errores.append(f"[{codigo}] {texto}")
        else:
            avisos.append((codigo, texto))

    fuentes = datos["sources"]
    check_vocabulary(datos["vocabulary"], err)
    validar_fuentes(datos, err)
    meses = validar_calendario(datos, err)
    validar_libros(datos, err, meses)
    offices = (datos["vocabulary"].get("offices") or {})
    puntos = formas.puntos_de_vertices(datos["places"])
    nombres_lugares = {o.get("id"): o.get("name") for o in datos["places"]}
    alias_lugares = {o.get("id"): {n.get("name") for n in o.get("names") or [] if isinstance(n, dict)} for o in datos["places"]}
    ids_codigo = ids_de_codigo(datos)

    for tipo in TYPES:
        vistos = set()
        for o in datos[tipo]:
            donde = o["_fichero"]
            limpio_ = clean(o)
            for k in REQUERIDOS[tipo]:
                if k not in limpio_:
                    err(f"{donde}: falta '{k}'")
            oid = o.get("id")
            if not ID.match(str(oid)):
                err(f"{donde}: id '{oid}' no es un slug ASCII en minúsculas")
            if oid != o["_nombre_fichero"]:
                err(f"{donde}: id '{oid}' no coincide con el nombre del fichero")
            if oid in vistos:
                err(f"{donde}: id '{oid}' repetido")
            vistos.add(oid)
            validar_comun(limpio_, donde, err, fuentes)
            validar_otros_nombres(limpio_, tipo, donde, err)
            for campo in ("date", "object_date"):
                if campo in limpio_:
                    validar_fecha(limpio_[campo], donde, err, meses, limpio_.get("status"))
            validar_alternativas(limpio_, donde, err, meses)
            orden = limpio_.get("narrative_order")
            if orden is not None and (not isinstance(orden, dict) or not ID.match(str(orden.get("series")))
                                      or not _entero(orden.get("order")) or orden["order"] < 0):
                err(f"{donde}: narrative_order debe ser {{series: <slug>, order: <entero>}}")
            if isinstance(orden, dict) and isinstance(orden.get("after"), str) and not ID.match(orden["after"]):
                err(f"{donde}: narrative_order.after debe ser el id de un suceso")
            textos_largos(limpio_, donde, err)
            validar_texto_visible(limpio_, donde, err, ids_codigo)
            validar_sin_comunidad(limpio_, donde, err)
            if tipo == "places":
                validar_lugar(limpio_, donde, err, fuentes, puntos)
                validar_partes(limpio_, donde, err, nombres_lugares, alias_lugares)
            elif "parts" in limpio_:
                err(f"{donde}: parts solo vale en un lugar")
            if tipo in ("places", "people"):
                validar_nombres(limpio_, tipo, donde, err)
            if tipo == "people":
                validar_persona(limpio_, donde, err)
            if tipo == "journeys":
                validar_viaje(limpio_, donde, err)
                validar_repite(limpio_, donde, err)
                validar_ramas(limpio_, donde, err)
                validar_areas(limpio_, donde, err, puntos)
                ordenes = []
                for i, p in enumerate(limpio_.get("stops") or []):
                    pd = f"{donde} stop {p.get('order', i)}"
                    for k in REQ_PARADA:
                        if k not in p:
                            err(f"{pd}: falta '{k}'")
                    sobran = set(p) - set(REQ_PARADA) - OPCIONALES_PARADA - set(languages.LANGUAGES)
                    if sobran:
                        err(f"{pd}: campos desconocidos {sorted(sobran)}; una parada lleva "
                            f"{', '.join(REQ_PARADA)} y, si hace falta, {', '.join(sorted(OPCIONALES_PARADA))}")
                    validar_paso(p, pd, err)
                    validar_comun(p, pd, err, fuentes)
                    validar_hecho(p, pd, err)
                    if "date" in p:
                        validar_fecha(p["date"], pd, err, meses, p.get("status"))
                    ordenes.append(p.get("order"))
                # Un área de origen va antes de la parada 1, con order 0: así los enlaces a las paradas no cambian.
                origen = bool(limpio_.get("stops")) and isinstance(limpio_["stops"][0], dict) and "unknown_area" in limpio_["stops"][0]
                if ordenes != list(range(0 if origen else 1, len(ordenes) + (0 if origen else 1))):
                    err(f"{donde}: las paradas deben numerarse 1, 2, 3... sin huecos (0 solo para un área de origen)")
            if tipo == "letters":
                for k in ("context_origin", "context_destination"):
                    c = limpio_.get(k) or {}
                    if not c.get("summary") or not c.get("sources"):
                        err(f"{donde}: {k} necesita summary y sources")
                if not (limpio_.get("recipients") or {}).get("text"):
                    err(f"{donde}: recipients.text vacío")
                if "carriers" in limpio_ and not isinstance(limpio_["carriers"], list):
                    err(f"{donde}: carriers debe ser una lista de ids de personas")
                if "people" in (limpio_.get("recipients") or {}) and not isinstance(limpio_["recipients"]["people"], list):
                    err(f"{donde}: recipients.people debe ser una lista de ids de personas")
            # present: [] es un suceso que no sitúa a nadie (en el camino, sin lugar nombrado).
            if tipo == "events":
                if "present" in limpio_ and not isinstance(limpio_["present"], list):
                    err(f"{donde}: present debe ser una lista de ids de personas ([] si el suceso no sitúa a nadie)")
                check_event(limpio_, donde, err, warn, datos, meses)
            if tipo == "periods":
                if "attested_from" in limpio_:
                    cd, fd = limpio_["attested_from"], limpio_.get("date") or {}
                    if limpio_.get("type") != "power" or fd.get("from") is not None:
                        err(f"{donde}: attested_from solo vale en una potencia sin date.from")
                    elif not _entero(cd) or (_entero(fd.get("to")) and cd > fd["to"]):
                        err(f"{donde}: attested_from debe ser un año astronómico entero anterior a date.to")
                if "events" in limpio_:
                    ids_ev = {e.get("id") for e in datos.get("events") or []}
                    sc = limpio_["events"]
                    if limpio_.get("type") != "power" or not isinstance(sc, list) or not sc:
                        err(f"{donde}: events solo vale en una potencia, como lista no vacía de ids de sucesos")
                    else:
                        for e in sc:
                            if e not in ids_ev:
                                err(f"{donde}: events cita '{e}', que no es un suceso")
                if limpio_.get("type") not in TIPOS_PERIODO:
                    err(f"{donde}: type '{limpio_.get('type')}' no es uno de {sorted(TIPOS_PERIODO)}")
                if "office" in limpio_ and limpio_["office"] not in offices:
                    err(f"{donde}: office '{limpio_['office']}' no es un cargo de data/vocabulary.yaml")
            if tipo == "finds":
                validar_hallazgo(limpio_, donde, err, fuentes)
            if tipo == "tours":
                validar_recorrido(limpio_, donde, err)
    check_relations(datos, err, warn)
    check_weekly_reading(datos, err)
    validar_tras(datos, err)
    validar_transcurrido(datos, err)
    check_presence(datos, err)
    check_passes(datos, err)
    validar_consta_desde(datos, err)
    puntos_compartidos(datos, warn)
    validar_claves_perspicacia(datos, err)
    validar_wol(datos, err)
    validar_homonimos(datos, err)
    datos["_idiomas"] = validar_idiomas(datos, err)
    errores.extend(integrity(datos))
    errores.extend(pablo_en_su_sitio(datos))
    errores.extend(meses_en_su_anio(datos))
    errores.extend(bible_coverage.comprobar(datos))
    for slug, obj in (datos.get("coverage") or {}).items():
        limpio_cov = clean(obj)
        textos_largos(limpio_cov, obj["_fichero"], err)
        validar_texto_visible(limpio_cov, obj["_fichero"], err, ids_codigo)
        validar_sin_comunidad(limpio_cov, obj["_fichero"], err)
    validar_sin_comunidad(datos.get("books") or [], "data/books.yaml", err)
    validar_sin_comunidad(datos.get("calendar") or {}, "data/calendar.yaml", err)
    return errores, avisos


PLAZOS = ("days", "months", "years")
UN_DIA = 1 / 365.2425
# Lo que vale cada unidad en años, como en site/js/trayectorias.js: el mes del relato es lunar.
UNIDAD = {"days": UN_DIA, "months": (29 + 12 / 24 + 44 / 1440) * UN_DIA, "years": 1}


def _ancla(o):
    """Un suceso con mes o día en date.detail tiene una ventana de 40 días o menos: el sitio lo pone en su fecha y no lo
    ata a una cadena (trayectorias.js, ANCLA_MAX)."""
    return bool(((o.get("date") or {}).get("detail") or {}).get("month"))


def _tramo(o):
    f = o.get("date") or {}
    a, b = f.get("from", f.get("to")), f.get("to", f.get("from"))
    return None if a is None or b is None else (a, b + 1)


def _verses(texto, por_forma):
    """The verses of a reference, in the forms check_passages allows («Hch 27:13-38», «Hechos 27», «Flm 10-12»): [(slug,
    first, last)], a verse as chapter * 1000 + verse and a whole chapter up to its 999, as in coveredVerses() of
    trayectorias.js. `por_forma` is the one of bible_coverage.Citas."""
    out, book = [], None
    for trozo in str(texto or "").replace("–", "-").split(";"):
        m = re.match(r"\s*((?:[123]\s?)?[^\W\d_][^\d]*?)?\.?\s*(\d.*)$", trozo)
        if not m:
            continue
        book = por_forma.get(bible_coverage._norm(m.group(1))) if m.group(1) else book
        if not book:
            continue
        cap = 1 if book.get("chapters") == 1 else None   # with no chapter yet, a bare number is a whole one
        for r in filter(None, map(RE_TRAMO.match, m.group(2).split(","))):
            a, v, c, b = (int(x) if x else None for x in r.groups())
            if v is not None:
                cap = a
            first = a * 1000 if cap is None else cap * 1000 + (a if v is None else v)
            if b is not None:
                last = c * 1000 + b
            elif cap is None:
                last = (c or a) * 1000 + 999
            else:
                last = cap * 1000 + c if c else first
            out.append((book["slug"], first, last))
            cap = c if b is not None else cap
    return out


def check_passes(datos, err):
    """Nobody is at a place that their journey only passes (`pass_by`). An event that tells the same verses and has that
    place as its first one may not say otherwise: neither `present` with names nor a role that takes the place from there.
    A role of an event that tells those verses may not name the place itself either, first or not."""
    por_forma = bible_coverage.Citas(datos.get("books") or []).por_forma
    passes = [(p.get("place"), _verses(p.get("reference"), por_forma), v.get("id"), p.get("order")) for v in datos.get("journeys") or []
              for p in v.get("stops") or [] if isinstance(p, dict) and p.get("pass_by")]
    for o in datos.get("events") or []:
        first, told = (o.get("places") or [None])[0], _verses("; ".join(str(x) for x in o.get("passages") or []), por_forma)
        for place, verses, journey, order in passes:
            if not any(b == c and x <= z and w <= y for b, x, y in told for c, w, z in verses):
                continue
            roles = o.get("roles") if isinstance(o.get("roles"), dict) else {}
            at = [(isinstance(r, dict) and r.get("place")) or first for r in roles.values()]
            if place in at or (place == first and o.get("present")):
                err(f"{o.get('_fichero')}: sitúa a alguien en {place}, pero {journey} solo pasa junto a ese lugar (parada {order}, "
                    "pass_by); quita present, y di en cada papel otro place")


LONG_ACT = 20   # an act of more years than these, first and last counted; trayectorias.js, SUELTO


def check_presence(datos, err):
    """Who an event places at its first place (`present`, or everyone in `people` without it) was alive then, as far as
    the data dates births and deaths. An event of many years that is not a narrative date (Solomon's fleet, 1037-998)
    is drawn over all of them, so it must say in `present` who stood there all that time."""
    events, born, died = datos.get("events") or [], {}, {}

    def years(f):
        if not isinstance(f, dict) or f.get("type") == "derived":
            return None
        a, b = f.get("from", f.get("to")), f.get("to", f.get("from"))
        return (a, b) if _entero(a) and _entero(b) else None

    for p in datos.get("people") or []:
        for r in p.get("relations") or []:
            when = years(r.get("date")) if isinstance(r, dict) else None
            if when and r.get("type") in ("born_in", "died_in"):
                (born if r["type"] == "born_in" else died)[p.get("id")] = when
    for o in events:
        for pid, v in (o.get("roles") if isinstance(o.get("roles"), dict) else {}).items():
            role = v.get("role") if isinstance(v, dict) else v
            when = years((v if isinstance(v, dict) and "date" in v else o).get("date"))   # the role's own date first
            if when and role in ("born", "died"):
                (born if role == "born" else died)[pid] = when
    for o in events:
        when = years(o.get("date"))
        if not when or not o.get("places"):
            continue
        there = o["present"] if "present" in o else o.get("people")
        if not isinstance(there, list):
            continue
        # Years given as exact are how long the act lasts, all of it; any others, the doubt about when it was.
        lasts = o["date"].get("type") != "narrative" and not o["date"].get("approx")
        first, last = when if lasts else when[::-1]
        for pid in there:
            if pid in died and last > died[pid][1]:
                err(f"{o.get('_fichero')}: sitúa a '{pid}' en {o['places'][0]} después de su muerte; si solo se le nombra, déjalo fuera de present")
            if pid in born and first < born[pid][0]:
                err(f"{o.get('_fichero')}: sitúa a '{pid}' en {o['places'][0]} antes de nacer; si solo se le nombra, déjalo fuera de present")
        if there and "present" not in o and o["date"].get("type") != "narrative" and when[1] - when[0] >= LONG_ACT:
            err(f"{o.get('_fichero')}: dura {when[1] - when[0] + 1} años y sitúa a todas sus personas en {o['places'][0]} todo ese tiempo; di en present quién estuvo allí ([] si nadie)")


def validar_tras(datos, err):
    """narrative_order.after no puede nombrar al propio suceso ni dar la vuelta (a tras b y b tras a): ninguno iría detrás."""
    tras = {o.get("id"): (o["narrative_order"]["after"], o.get("_fichero")) for o in datos.get("events") or []
            if isinstance(o.get("narrative_order"), dict) and isinstance(o["narrative_order"].get("after"), str)}
    for sid, (sig, donde) in tras.items():
        camino = [sid]
        while sig in tras and sig not in camino:
            camino.append(sig)
            sig = tras[sig][0]
        if sig == sid:   # los que solo llegan al círculo desde fuera no tienen la culpa
            err(f"{donde}: narrative_order.after da la vuelta: {' -> '.join([*camino, sid])}")


def validar_transcurrido(datos, err):
    """narrative_order.elapsed: lo que el relato dice que pasa desde el suceso anterior de la serie, o desde `since`.
    Lleva `reason` y como mucho una cifra (days, months o years, un número finito no negativo; months y days pueden ir
    juntos, «nueve meses y veinte días»); sin cifra, el texto no la da. `travel: true` dice que la cifra es lo que dura el
    camino, y `estimated: true`, que es nuestra. Rechaza lo que no se puede atar: un suceso de partida que no es la cabeza
    ni está atado, uno anterior a la cabeza, un ancla (fecha de mes o de día) a un lado del plazo, fechas que no se tocan
    y cifras que suman más que el tramo común de sus fechas (be-64b.15). Si el bloque cabe con el camino a pie y los pasos
    sin cifra lo dice solo el motor (site/js/trayectorias.js, cadenas), en tests/site/relato-cadenas.test.mjs."""
    serie = {}
    for k, o in enumerate(datos.get("events") or []):
        n = o.get("narrative_order")
        if isinstance(n, dict) and isinstance(n.get("series"), str) and _entero(n.get("order")):
            serie.setdefault(n["series"], []).append((n["order"], k, o))
    for nombre, xs in serie.items():
        xs.sort(key=lambda x: (x[0], x[1]))
        cadena = None   # {"off": {id: años desde la cabeza que suman las cifras}, "ult": id del último atado, "tramo": (a, b), "pend": [...]}
        previo = None
        for _, _, o in xs:
            n = o["narrative_order"]
            el = n.get("elapsed")
            donde = o.get("_fichero", o.get("id"))
            if el is not None and not isinstance(el, dict):
                err(f"{donde}: narrative_order.elapsed debe ser {{reason, days|months|years, since}}")
                el = None
            if _ancla(o):
                if el is not None:
                    err(f"{donde}: narrative_order.elapsed en un suceso con mes o día en su fecha, que es un ancla: el sitio lo pone en su "
                        f"fecha y no lo ata; quita el plazo o la fecha fina")
                cadena, previo = None, o
                continue
            if el is None:
                if cadena:
                    cadena["pend"].append(o)
                previo = o
                continue
            sobra = set(el) - {"since", "reason", "travel", "estimated", *PLAZOS}
            if sobra:
                err(f"{donde}: narrative_order.elapsed no admite {sorted(sobra)}")
            if not isinstance(el.get("reason"), str) or not el["reason"].strip():
                err(f"{donde}: narrative_order.elapsed necesita reason, con el versículo que da el plazo o dice que no lo da")
            cifras = [k for k in PLAZOS if k in el]
            if len(cifras) > 1 and set(cifras) != {"months", "days"}:
                err(f"{donde}: narrative_order.elapsed lleva una sola cifra, o months y days juntos, no {cifras}")
            for k in ("travel", "estimated"):
                if k in el and (el[k] is not True or not cifras):
                    err(f"{donde}: narrative_order.elapsed.{k} solo puede ser true, y con una cifra")
            plazo = 0.0
            for k in cifras:
                if not _numero(el[k]) or not math.isfinite(el[k]) or el[k] < 0:
                    err(f"{donde}: narrative_order.elapsed.{k} debe ser un número finito no negativo")
                else:
                    plazo += el[k] * UNIDAD[k]
            since = el.get("since")
            if since is None:
                if previo is None:
                    err(f"{donde}: narrative_order.elapsed sin since necesita un suceso anterior en la serie {nombre}")
                    continue
                if _ancla(previo):
                    err(f"{donde}: narrative_order.elapsed parte de '{previo.get('id')}', que tiene mes o día en su fecha; el "
                        f"sitio no ata un plazo a un ancla")
                    cadena, previo = None, o
                    continue
                if not cadena or cadena["ult"] != previo.get("id"):
                    cadena = {"off": {previo.get("id"): 0.0}, "ult": previo.get("id"), "tramo": _tramo(previo), "pend": []}
                ref = previo.get("id")
            else:
                if not cadena or since not in cadena["off"]:
                    err(f"{donde}: narrative_order.elapsed.since '{since}' no es la cabeza ni un suceso atado de la cadena de "
                        f"la serie {nombre} en que va este; el sitio no sabría desde dónde contar")
                    cadena, previo = None, o
                    continue
                ref = since
            tr = cadena["tramo"]
            for p in cadena["pend"] + [o]:
                tp = _tramo(p)
                tr = None if tr is None or tp is None else (max(tr[0], tp[0]), min(tr[1], tp[1]))
            if tr is None or tr[0] >= tr[1]:
                err(f"{donde}: narrative_order.elapsed ata sucesos cuyas fechas no se tocan (desde '{ref}')")
                cadena, previo = None, o
                continue
            off = cadena["off"][ref] + plazo
            cadena.update(ult=o.get("id"), tramo=tr, pend=[])
            cadena["off"][o.get("id")] = off
            if off + UN_DIA > tr[1] - tr[0] + 1e-9:   # el último dura un día (trayectorias.js, cadenas)
                err(f"{donde}: las cifras de la serie {nombre} suman {off:.2f} años hasta aquí, más el día del último, y las fechas de sus "
                    f"sucesos solo dejan {tr[1] - tr[0]:.2f}; revisa la cifra o las fechas")
            previo = o


EXCEPCIONES_WOL = RAIZ / "scripts" / "wol_exceptions.yaml"


def validar_wol(datos, err, excepciones=None):
    """Una URL de wol.jw.org en data/ es un error salvo las de scripts/wol_exceptions.yaml, que jw.org no tiene: la
    fuente se escribe con su página de www.jw.org, la que da el buscador de jw.org con el documento."""
    if excepciones is None:
        excepciones = set((_read(EXCEPCIONES_WOL) or {}) if EXCEPCIONES_WOL.exists() else {})

    def rec(x, donde):
        if isinstance(x, dict):
            for k, v in x.items():
                if k in languages.LANGUAGES:
                    continue   # la dirección en otro idioma la mira validar_idiomas
                if k in ("url", "coord_url") and isinstance(v, str):
                    if v.startswith(("https://wol.jw.org/", "http://wol.jw.org/")) and v not in excepciones:
                        err(f"{donde}: {v} es de wol.jw.org; escribe la página de www.jw.org que da "
                            f"https://www.jw.org/finder?wtlocale=S&docid=<documento> (las que jw.org no tiene van "
                            f"en scripts/wol_exceptions.yaml con su porqué)")
                else:
                    rec(v, donde)
        elif isinstance(x, list):
            for v in x:
                rec(v, donde)

    origen = datos.get("_origen_fuentes") or {}
    for fid, f in (datos.get("sources") or {}).items():
        rec(f, f"{origen.get(fid, 'data/sources/')} ({fid})")
    for t in TYPES:
        for o in datos.get(t) or []:
            rec(clean(o), o.get("_fichero", f"data/{t}"))
    rec(datos.get("calendar") or {}, "data/calendar.yaml")
    rec(datos.get("books") or [], "data/books.yaml")


def validar_bloque(obj, block, lang, donde, err, primer_nivel=False, claves_extra=(), sello=True):
    """Un bloque de idioma (`en`) de un objeto: solo textos que el objeto tiene, con la misma forma, y en el primer
    nivel de una ficha, su `checked_on` y su `status`. Una fuente (sello=False) puede llevar `checked_on` sin `status`."""
    if not isinstance(block, dict):
        err(f"{donde}.{lang}: debe ser un mapa con los textos de este objeto en ese idioma")
        return
    for k, v in block.items():
        es = obj.get(k)
        if k in languages.STAMP_KEYS:
            if not primer_nivel:
                err(f"{donde}.{lang}.{k}: solo el bloque del primer nivel de la ficha lleva {k}")
            continue
        if k == "url":
            if not isinstance(es, str):
                err(f"{donde}.{lang}.url: el objeto no tiene url en español")
            elif not isinstance(v, str) or not v.startswith(languages.LANGUAGE_URL[lang]):
                err(f"{donde}.{lang}.url: {v} no es una página de jw.org en ese idioma "
                    f"({' o '.join(languages.LANGUAGE_URL[lang])})")
            elif v.startswith("https://wol.") and not es.startswith("https://wol."):
                err(f"{donde}.{lang}.url: {v} es de wol.jw.org y la española es de www.jw.org; escribe la de www.jw.org")
            continue
        if k not in languages.TEXT_KEYS and k not in claves_extra:
            err(f"{donde}.{lang}.{k}: no es un texto; en el bloque de un idioma solo van textos y su url")
        elif es is None and k not in claves_extra:
            err(f"{donde}.{lang}.{k}: el objeto no tiene {k} en español; una pareja necesita los dos")
        elif isinstance(es, list):
            if not isinstance(v, list) or len(v) != len(es) or not all(isinstance(x, str) and x.strip() for x in v):
                err(f"{donde}.{lang}.{k}: debe ser una lista de {len(es)} frases, una por cada una en español")
        elif not isinstance(v, str) or not v.strip():
            err(f"{donde}.{lang}.{k}: debe ser un texto no vacío")
    if primer_nivel and not sello:
        if "checked_on" in block and not _es_dia_valido(block["checked_on"]):
            err(f"{donde}.{lang}.checked_on: '{block['checked_on']}' no es una fecha válida AAAA-MM-DD")
    elif primer_nivel:
        if not _es_dia_valido(block.get("checked_on") or ""):
            err(f"{donde}.{lang}: falta checked_on válido (AAAA-MM-DD), el día en que se cotejó con la fuente en ese idioma")
        if block.get("status") not in ESTADOS:
            err(f"{donde}.{lang}: status debe ser uno de {sorted(ESTADOS)}")


def validar_idiomas(datos, err):
    """Los textos en otro idioma (docs/ideas/ingles.md). La unidad es la ficha: si su primer nivel lleva `en`, cada texto
    de dentro lleva su pareja, cada fuente que cita tiene su página en ese idioma y el bloque lleva su `checked_on` y su
    `status`. Un bloque dentro de una ficha sin el del primer nivel es una ficha a medias. Los tipos que
    data/languages.yaml da por completos piden el bloque en cada ficha. Devuelve {tipo: fichas con el idioma}."""
    libros = datos.get("books") or []
    fuentes = datos.get("sources") or {}
    origen = datos.get("_origen_fuentes") or {}
    cuenta = collections.Counter()
    for lang in languages.LANGUAGES:
        completos = set(((datos.get("languages") or {}).get(lang) or {}).get("complete") or [])
        for t in sorted(completos - set(TYPES) - {"sources", "books"}):
            err(f"data/languages.yaml: {lang}.complete nombra '{t}', que no es un tipo de data/")

        def unidad(o, donde, extra=(), requeridas=()):
            bloques = languages.blocks(o, lang)
            arriba = lang in o
            for camino, obj, block, _ in bloques:
                validar_bloque(obj, block, lang, f"{donde}{'.' + camino if camino else ''}", err,
                               primer_nivel=(camino == ""), claves_extra=extra if camino == "" else ())
            if bloques and not arriba:
                err(f"{donde}: tiene textos en '{lang}' pero no el bloque '{lang}' de su primer nivel; la ficha se "
                    f"traduce entera, con su checked_on y su status")
                return False
            if not arriba:
                return False
            for camino, k in languages.missing_pairs(o, lang, donde, extra_keys=extra):
                err(f"{camino}.{k}: le falta su pareja en '{lang}' (la ficha ya lleva '{lang}')")
            for k in requeridas:
                if not (o.get(lang) or {}).get(k):
                    err(f"{donde}.{lang}: falta {k}")
            for camino, fid in sources_of(o):
                f = fuentes.get(fid)
                if f is not None and languages.source_in(f, libros, lang) is None:
                    err(f"{donde}{camino}: la fuente '{fid}' no tiene su página en '{lang}' "
                        f"({origen.get(fid, 'data/sources/')}: añade su bloque {lang} con title, work y url)")
            return True

        for t in TYPES:
            for o in datos.get(t) or []:
                if unidad(clean(o), o["_fichero"]):
                    cuenta[t] += 1
                elif t in completos:
                    err(f"{o['_fichero']}: data/languages.yaml da '{t}' por completo en '{lang}' y esta ficha no lo lleva")
        for b in libros:
            if unidad(b, f"data/books.yaml ({b.get('slug')})", extra=languages.BOOK_KEYS, requeridas=("name", "abbr", "slug")):
                cuenta["books"] += 1
            elif "books" in completos:
                err(f"data/books.yaml ({b.get('slug')}): data/languages.yaml da los libros por completos y este no lleva '{lang}'")
        vistos = {}
        for b in libros:
            ab = (b.get(lang) or {}).get("abbr") if isinstance(b.get(lang), dict) else None
            sl = (b.get(lang) or {}).get("slug") if isinstance(b.get(lang), dict) else None
            if sl is not None and not ID.match(str(sl)):
                # El slug va dentro de la dirección del capítulo: la misma forma que el español, nada que la rompa.
                err(f"data/books.yaml ({b.get('slug')}): slug '{sl}' en '{lang}' no es un slug ASCII en minúsculas")
            if ab in vistos:
                err(f"data/books.yaml ({b.get('slug')}): la abreviatura '{ab}' en '{lang}' ya es de {vistos[ab]}")
            elif ab:
                vistos[ab] = b.get("slug")
        cal = datos.get("calendar") or {}
        for m in (cal.get("months") or []) + (cal.get("explanation") or []):
            unidad(m, f"data/calendar.yaml ({m.get('id')})")
        for fid, f in fuentes.items():
            donde = f"{origen.get(fid, 'data/sources/')} ({fid})"
            if lang in f:
                validar_bloque(f, f[lang], lang, donde, err, primer_nivel=True, sello=False)
                for k in ("title", "url") + (("work",) if f.get("work") else ()):
                    if not isinstance(f[lang], dict) or not f[lang].get(k):
                        err(f"{donde}.{lang}: falta {k}")
                cuenta["sources"] += 1
            elif "sources" in completos and languages.source_in(f, libros, lang) is None:
                err(f"{donde}: data/languages.yaml da las fuentes por completas y esta no tiene su página en '{lang}'")
    return cuenta


EXCEPCIONES_HOMONIMOS = RAIZ / "scripts" / "homonym_exceptions.yaml"


def clave_nombre(nombre):
    """La clave con que se comparan dos nombres de persona: hoy, el nombre exacto en español, con sus tildes y sus
    mayúsculas (Aná y Ana no son homónimos).
    Multilingüe: dos nombres que coinciden en español pueden diferir en otro idioma, y al revés. Cuando los datos
    lleven nombres en más de un idioma, esta función recibe el idioma y los nombres se comparan dentro de cada uno."""
    return nombre


def claves_de_nombres(o):
    """Las claves de name y de cada entrada de names de una persona."""
    nombres = [o.get("name")] + [n.get("name") for n in o.get("names") or [] if isinstance(n, dict)]
    return {clave_nombre(n) for n in nombres if isinstance(n, str) and n}


def validar_homonimos(datos, err, excepciones=None):
    """Dos personas que comparten una entrada de name o de names se distinguen con distinct_from en las dos fichas o
    se dan como quizá la misma con un same_as. distinct_from va siempre en las dos direcciones, nunca nombra a la
    propia ficha y nunca va en un par que lleva same_as. Cada entrada de scripts/homonym_exceptions.yaml (o de la
    lista excepciones, si se pasa) exime a un par de un solo nombre, el de su campo name, y lleva su reason."""
    donde = "scripts/homonym_exceptions.yaml"
    if excepciones is None:
        excepciones = (_read(EXCEPCIONES_HOMONIMOS) or []) if EXCEPCIONES_HOMONIMOS.exists() else []
    personas = {o.get("id"): o for o in datos["people"]}
    distintos = {pid: set(o.get("distinct_from") or []) if isinstance(o.get("distinct_from"), list) else set()
                 for pid, o in personas.items()}
    iguales = {frozenset((pid, r.get("person"))) for pid, o in personas.items()
               for r in o.get("relations") or [] if isinstance(r, dict) and r.get("type") == "same_as"}
    dobles = set()
    for pid in sorted(distintos):
        for otro in sorted(distintos[pid], key=str):
            if otro == pid:
                err(f"{personas[pid]['_fichero']}: distinct_from se nombra a sí misma")
                continue
            if otro in personas and pid not in distintos[otro]:
                err(f"{personas[pid]['_fichero']}: distinct_from nombra a {otro}, pero {otro} no la nombra a ella; "
                    f"van en las dos fichas")
            if frozenset((pid, otro)) in iguales and frozenset((pid, otro)) not in dobles:
                dobles.add(frozenset((pid, otro)))
                err(f"{personas[pid]['_fichero']}: {otro} va a la vez en distinct_from y en un same_as; si quizá son "
                    f"la misma persona, solo same_as")
    exentos = collections.defaultdict(set)
    if not isinstance(excepciones, list):
        err(f"{donde}: debe ser una lista de entradas con people, name y reason")
        excepciones = []
    for e in excepciones:
        gente = e.get("people") if isinstance(e, dict) else None
        if not (isinstance(gente, list) and len(gente) == 2 and all(isinstance(i, str) for i in gente)
                and gente[0] != gente[1]):
            err(f"{donde}: people {gente!r} debe ser un par de dos ids distintos")
            continue
        a, b = sorted(gente)
        if not (a in personas and b in personas):
            err(f"{donde}: {[a, b]} debe ser un par de ids de personas que existen")
            continue
        nombre = e.get("name")
        if not isinstance(nombre, str) or not nombre.strip():
            err(f"{donde}: {a} y {b}: falta name, el nombre que comparten sin ser homónimos")
            continue
        if not str(e.get("reason") or "").strip():
            err(f"{donde}: {a} y {b}: falta reason, por qué «{nombre}» no los hace homónimos")
        par = frozenset((a, b))
        if par in iguales or b in distintos[a] or a in distintos[b]:
            err(f"{donde}: {a} y {b} ya llevan distinct_from o same_as; la excepción sobra")
        k = clave_nombre(nombre)
        if k not in claves_de_nombres(personas[a]) & claves_de_nombres(personas[b]):
            err(f"{donde}: {a} y {b} ya no comparten el nombre «{nombre}»; la excepción sobra")
        exentos[par].add(k)
    por_nombre = collections.defaultdict(set)
    for pid, o in personas.items():
        for k in claves_de_nombres(o):
            por_nombre[k].add(pid)
    vistos = set()
    for nombre in sorted(por_nombre):
        ids = sorted(por_nombre[nombre])
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                par = frozenset((a, b))
                if par in vistos or par in iguales or nombre in exentos.get(par, ()):
                    continue
                vistos.add(par)
                if b not in distintos[a] and a not in distintos[b]:
                    err(f"{personas[a]['_fichero']}: comparte el nombre «{nombre}» con {b} y ninguna de las dos "
                        f"nombra a la otra; van en distinct_from de las dos (con disambiguation) o en un same_as "
                        f"si quizá son la misma persona")


RE_PERSPICACIA = re.compile(r"^(\d{10})(?:#([1-9]\d?))?$")
# La URL de un artículo de Perspicacia en jw.org lleva su nombre, no el documento.
RE_JW_PERSPICACIA = re.compile(r"^https://www\.jw\.org/es/biblioteca/libros/Perspicacia-para-comprender-las-Escrituras/[^/?#]+/$")


def validar_claves_perspicacia(datos, err):
    """perspicacia: la clave de identidad de una persona, «<documento>#<entrada>» del artículo de Perspicacia
    (1200003629#1 es Ram, núm. 1), o solo el documento si el artículo trata de una sola persona. null dice que
    Perspicacia no tiene artículo. Dos personas con la misma clave son la misma: se funden en una ficha."""
    vistas = {}
    for o in datos["people"]:
        if "perspicacia" not in o:
            continue
        v = o["perspicacia"]
        if v is None:
            continue
        m = RE_PERSPICACIA.match(str(v)) if isinstance(v, str) else None
        if not m:
            err(f"{o['_fichero']}: perspicacia '{v}' debe ser '<documento de 10 cifras>' o '<documento>#<número de la "
                f"entrada>' (1200003629#1), o null si Perspicacia no tiene artículo")
            continue
        enlaces = [e for e in o.get("links") or [] if isinstance(e, dict)]
        urls_ = [str(e.get("url") or "") for e in enlaces]
        urls_ += [str((datos["sources"].get(f) or {}).get("url") or "") for f in o.get("sources") or []]
        # En wol.jw.org la URL termina en el documento. En jw.org no lo lleva: basta un enlace de tipo perspicacia
        # a un artículo de Perspicacia; que sea el del documento lo comprobó quien pasó la URL a jw.org.
        en_jw = any(e.get("type") == "perspicacia" and RE_JW_PERSPICACIA.match(str(e.get("url") or "")) for e in enlaces)
        if not en_jw and not any(u.rstrip("/").endswith("/" + m.group(1)) for u in urls_):
            err(f"{o['_fichero']}: perspicacia '{v}': ningún enlace ni fuente de la ficha lleva al documento {m.group(1)}")
        if v in vistas:
            err(f"{o['_fichero']}: perspicacia '{v}' es también la clave de {vistas[v]}; son la misma persona, "
                f"se funden en una sola ficha")
        else:
            vistas[v] = o["_fichero"]
    por_doc = {}
    for v in vistas:
        doc, _, n = v.partition("#")
        por_doc.setdefault(doc, set()).add(bool(n))
    for doc, formas in por_doc.items():
        if formas == {True, False}:
            err(f"data/people: el documento {doc} sale como clave sin número y con número; si el artículo trata de "
                f"varias personas, todas llevan su número de entrada")


# Un lugar largo (río, mar, valle) se rotula con un solo punto: si cae encima de otro lugar, el mapa da el sitio a uno y
# el otro nombre desaparece. Las regiones no cuentan, porque el mapa las rotula aparte (REGION en site/js/mapa.js).
LUGARES_LARGOS = {"river", "sea", "valley"}
ROTULO_APARTE = {"region", "province", "country", "kingdom", "desert", "plain", "valley"}
RADIO_COMPARTIDO_KM = 0.5


def _km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a["lat"], a["lon"], b["lat"], b["lon"]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(min(1.0, h)))


def puntos_compartidos(datos, warn):
    """Aviso shared_point: un río, mar o valle a menos de 0,5 km de otro lugar que no sea una región, salvo que su
    coord_note nombre a ese lugar (con su nombre o uno de sus names, como palabra entera: «Ur» no cuenta dentro de
    «curso»)."""
    con_punto = [o for o in datos["places"] if _numero(o.get("lat")) and _numero(o.get("lon"))]
    for o in con_punto:
        if o.get("type") not in LUGARES_LARGOS:
            continue
        nota = str(o.get("coord_note") or "").lower()
        for q in con_punto:
            if q is o or q.get("type") in ROTULO_APARTE or _km(o, q) >= RADIO_COMPARTIDO_KM:
                continue
            nombres = {str(q.get("name") or "")} | {str(n.get("name") or "") for n in q.get("names") or []}
            if any(n and re.search(r"(?<!\w)" + re.escape(n.lower()) + r"(?!\w)", nota) for n in nombres):
                continue
            warn("shared_point", f"{o['_fichero']}: su punto está a {_km(o, q):.2f} km del de {q.get('id')} y "
                                 f"coord_note no lo nombra; muévelo con su razón o explica en coord_note por qué lo comparte")


def validar_consta_desde(datos, err):
    """attested_from tiene que caer después del ascenso de la potencia anterior, en el mismo orden que usa el sitio
    (BE.tramoPotencia: por date.from; la que solo tiene fin va justo antes de la que empieza ese año)."""
    def clave(p):
        f = p.get("date") or {}
        return f["from"] if _numero(f.get("from")) else f["to"] - 0.5
    ps = [p for p in datos["periods"] if p.get("type") == "power" and isinstance(p.get("date"), dict)
          and (_numero(p["date"].get("from")) or _numero(p["date"].get("to")))]
    ps.sort(key=clave)
    for i, p in enumerate(ps):
        cd = p.get("attested_from")
        if not _entero(cd) or i == 0:
            continue
        ant = ps[i - 1]
        desde = (ant.get("date") or {}).get("from")
        if _numero(desde) and cd <= desde:
            err(f"{p['_fichero']}: attested_from {cd} no es posterior al ascenso de la potencia anterior, "
                f"{ant.get('id')} ({desde})")


def urls(datos):
    vistas = []

    def rec(x):
        if isinstance(x, dict):
            for k, v in x.items():
                if k in ("url", "coord_url") and isinstance(v, str):
                    if v not in vistas:
                        vistas.append(v)
                else:
                    rec(v)
        elif isinstance(x, list):
            for v in x:
                rec(v)

    rec(datos["sources"])
    for t in TYPES:
        rec([clean(o) for o in datos[t]])
    return vistas


def estado_enlace(u):
    req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception as e:  # noqa: BLE001  (DNS, tiempo agotado...)
        return f"{type(e).__name__}: {e}"


def comprobar_enlaces(lista):
    """Los enlaces que fallan dos veces. La segunda va al final: un corte de red de un momento no es un enlace roto."""
    fallos = {}
    for i, u in enumerate(lista):
        if i:
            time.sleep(0.5)
        if estado_enlace(u) != 200:
            fallos[u] = None
    if fallos:
        time.sleep(30)
    for u in list(fallos):
        time.sleep(0.5)
        fallos[u] = estado_enlace(u)
    return [f"{u} -> {code}" for u, code in fallos.items() if code != 200]


# ---------------------------------------------------------------- presupuesto de avisos

def leer_presupuesto(ruta):
    """Devuelve {código: avisos que se admiten}. Cada línea es un código y un número; # empieza un comentario.

    Un código que no existe, un número que no lo es, un código repetido o uno que ya es error dan ValueError: un
    presupuesto mal escrito no puede dejar pasar avisos en silencio."""
    tope = {}
    for n, linea in enumerate(Path(ruta).read_text(encoding="utf-8").splitlines(), 1):
        partes = linea.split("#", 1)[0].split()
        if not partes:
            continue
        if partes[0] in PROMOTED:
            raise ValueError(f"{ruta}:{n}: «{partes[0]}» ya es un error (PROMOTED en validate.py) y no lleva presupuesto")
        if len(partes) != 2 or partes[0] not in WARNING_CODES or not partes[1].isdigit() or partes[0] in tope:
            raise ValueError(f"{ruta}:{n}: «{linea.strip()}» no es «código número» con un código de aviso, una vez")
        tope[partes[0]] = int(partes[1])
    return tope


def comparar_presupuesto(avisos, tope):
    """Devuelve (excesos, holguras). Un exceso es (código, hay, tope, textos) cuando un código pasa de su número; una
    holgura, (código, hay, tope) cuando se queda por debajo y el número se puede bajar."""
    cuenta = collections.Counter(c for c, _ in avisos)
    excesos, holguras = [], []
    for c in WARNING_CODES:
        hay, permitido = cuenta[c], tope.get(c, 0)
        if hay > permitido:
            excesos.append((c, hay, permitido, [t for k, t in avisos if k == c]))
        elif hay < permitido:
            holguras.append((c, hay, permitido))
    return excesos, holguras


def main(argv=None):
    ap = argparse.ArgumentParser(description="Valida los datos de biblical-atlas.")
    ap.add_argument("--data", default=str(RAIZ / "data"), help="directorio de datos (por defecto data/)")
    ap.add_argument("--links", action="store_true", help="comprueba que cada URL responde 200")
    ap.add_argument("--strict", action="store_true", help="los avisos también hacen fallar")
    ap.add_argument("--budget", default=str(PRESUPUESTO),
                    help="avisos que se admiten por código (por defecto scripts/avisos-presupuesto.txt)")
    args = ap.parse_args(argv)
    datos = load(args.data)
    errores = old_schema(args.data)
    mas, avisos = validar(datos)
    errores += mas
    if Path(args.data).resolve() == (RAIZ / "data").resolve():
        errores += video_lists.check(RAIZ)   # las listas de vídeos, en data/ y en site/
    for e in errores:
        print("ERROR", e)
    for codigo, texto in avisos:
        print(f"AVISO [{codigo}] {texto}")
    notice = weekly_reading_notice(datos, datetime.date.today())
    if notice:
        print("AVISO [weekly_reading]", notice)
    n = sum(len(datos[t]) for t in TYPES)
    n_impl = sum(1 for f in datos["sources"].values() if f.get("_implicit"))
    cuenta = collections.Counter(c for c, _ in avisos)
    detalle = ", ".join(f"{c} {cuenta[c]}" for c in WARNING_CODES if cuenta[c])
    print(f"validate: {n} ficheros de entidades, {len(datos['sources'])} fuentes ({n_impl} capítulos implícitos), "
          f"{len(datos['books'])} libros y {len(datos.get('coverage') or {})} ficheros de cobertura; "
          f"{len(errores)} errores de esquema y {len(avisos)} avisos{' (' + detalle + ')' if detalle else ''}.")
    try:
        excesos, holguras = comparar_presupuesto(avisos, leer_presupuesto(args.budget))
    except (OSError, ValueError) as e:
        print("ERROR presupuesto de avisos:", e)
        excesos, holguras = [None], []
    for codigo, hay, tope, textos in filter(None, excesos):
        print(f"PRESUPUESTO [{codigo}] {hay} avisos y el presupuesto es {tope}: arregla el nuevo, no subas el número. "
              f"Los de este código:")
        for t in textos:
            print(f"  AVISO [{codigo}] {t}")
    for codigo, hay, tope in holguras:
        donde = Path(args.budget).resolve()
        donde = donde.relative_to(RAIZ) if donde.is_relative_to(RAIZ) else donde
        print(f"presupuesto [{codigo}]: {hay} avisos y el presupuesto es {tope}; baja el número en {donde}")
    idiomas = datos.get("_idiomas") or {}
    if idiomas:
        print("validate: con inglés, " + ", ".join(f"{n} de {k}" for k, n in sorted(idiomas.items())) + ".")
    fallos = []
    if args.links:
        lista = urls(datos)
        fallos = comprobar_enlaces(lista)
        for f in fallos:
            print("ENLACE ROTO", f)
        print(f"validate --links: {len(lista)} enlaces comprobados, {len(fallos)} fallos.")
    return 1 if errores or fallos or excesos or (args.strict and avisos) else 0


if __name__ == "__main__":
    sys.exit(main())
