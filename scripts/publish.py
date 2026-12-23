#!/usr/bin/env python3
"""Copia site/ a otra carpeta con index.html en un solo CSS y un solo JS y con los textos de cada ficha en su fichero:
lo que se publica.

    python3 scripts/publish.py --esbuild RUTA/esbuild --out CARPETA

Necesita site/ ya compilado (scripts/build.py). No cambia nada en site/: el sitio se sigue abriendo de ahí con
file:// o con un servidor local, sin este paso. index.html es la lista: cada <link rel="stylesheet"> y cada
<script src> de su cabecera entran en su fichero en el mismo orden, y los minimiza esbuild. Los demás ficheros se
copian como están: «Acerca de» y el calendario cargan los suyos sueltos, y son pocos.

cards/<tipo>-<id>.json lleva los textos que lee la ficha de una persona, un lugar o un suceso, para que un enlace a ella
no espere a data.detail.json (site/js/data-chunks.js, loadCard). Son miles y el service worker no los guarda: sin conexión
están en el detalle."""
import argparse
import base64
import hashlib
import json
import posixpath
import re
import shutil
import subprocess
import sys
from pathlib import Path

from build import CARDS, RAIZ, write_sw_manifest

ESBUILD = "0.28.2"   # la misma en sitio.yml y pages.yml: lo probado y lo publicado salen byte a byte iguales
STYLE = re.compile(r'<link rel="stylesheet" href="([^"]+)">\n')
# Primero los que se ejecutan antes de pintar; luego los que llevan defer.
HEAD_SCRIPT = re.compile(r'<script src="([^"]+)"></script>\n')
APP_SCRIPT = re.compile(r'<script defer src="([^"]+)"></script>\n')
CSP = "script-src 'self'"
URL = re.compile(r"""url\((["']?)(?!data:|https?:|/|#)([^"')]+)\1\)""")
# Le dice a js/data-chunks.js que este sitio tiene los ficheros de cards/.
CARDS_TAG = '<meta name="atlas-cards" content="1">\n'


def rebase(css, folder, target):
    """Las rutas url() de un CSS de `folder`, vistas desde la carpeta `target`."""
    return URL.sub(lambda m: f"url({posixpath.relpath(posixpath.join(folder, m[2]), target)})", css)


def minify(esbuild, code, loader):
    r = subprocess.run([str(esbuild), f"--loader={loader}", "--minify", "--charset=utf8", "--target=es2022,safari16",
                        "--log-level=warning"], input=code, capture_output=True, text=True, encoding="utf-8")
    if r.returncode or r.stderr.strip():
        raise SystemExit(f"publish: esbuild no pudo con el {loader}:\n{r.stderr}")
    return r.stdout


def bundle(out, esbuild):
    """Escribe css/app.<huella>.css y js/app.<huella>.js en `out` y deja index.html con ellos. La huella en el nombre no deja
    que una página guardada cargue los de otra versión. Los que corren antes de pintar van dentro de la página, los
    primeros: así no pueden faltar ni ser de otra versión, y vuelven a cargarla si los otros dos ya no están
    (site/js/fresh.js). La política de seguridad de la página (CSP) lleva su huella: ningún otro script escrito dentro corre."""
    page = (out / "index.html").read_text(encoding="utf-8")
    head, body = page.split("</head>", 1)
    head = re.sub(r"<!--.*?-->\n", "", head, flags=re.S)
    if re.search(r"@import", "".join((out / f).read_text(encoding="utf-8") for f in STYLE.findall(head))):
        raise SystemExit("publish: un @import no puede ir en medio del CSS unido: enlaza ese fichero en index.html.")
    # js/app.js, delante de los datos: con él la portada ya contesta mientras se escribe.
    groups = [(HEAD_SCRIPT, None, "js", "<script>{code}</script>\n"),
              (STYLE, "css/app.{h}.css", "css", '<link rel="stylesheet" href="css/app.{h}.css">\n'),
              (APP_SCRIPT, "js/app.{h}.js", "js", '<script defer src="js/app.{h}.js" fetchpriority="high"></script>\n')]
    tags = ""
    for pattern, target, loader, tag in groups:
        files = pattern.findall(head)
        if not files:
            raise SystemExit(f"publish: index.html no tiene nada que unir en {target or 'la página'}.")
        texts = [(out / f).read_text(encoding="utf-8") for f in files]
        if loader == "css":
            texts = [rebase(t, posixpath.dirname(f), "css") for f, t in zip(files, texts)]
        # Un «;» entre ficheros: el siguiente empieza por un paréntesis.
        code = minify(esbuild, ("\n" if loader == "css" else "\n;\n").join(texts), loader)
        digest = hashlib.sha256(code.encode())
        h = digest.hexdigest()[:12]
        if target:
            (out / target.format(h=h)).write_text(code, encoding="utf-8")
        elif "</script" in code.lower() or "<!--" in code or head.count(CSP) != 1:
            raise SystemExit("publish: los scripts de antes de pintar no pueden ir dentro de index.html.")
        else:
            head = head.replace(CSP, f"{CSP} 'sha256-{base64.b64encode(digest.digest()).decode()}'")
        tags += tag.format(h=h, code=code)
    at = STYLE.search(head).start()
    for pattern, *_ in groups:
        head = head[:at] + pattern.sub("", head[at:])
    if re.search(r"<script|rel=\"stylesheet\"", head):
        raise SystemExit("publish: queda en la cabecera de index.html un script o un estilo sin unir.")
    head = head[:at] + tags + head[at:]
    (out / "index.html").write_text(head + CARDS_TAG + "</head>" + body, encoding="utf-8")


CARD_TYPES = {"personas": "persona", "lugares": "lugar", "eventos": "evento"}
SHORT = 80   # un id o el nombre de una fuente; un texto largo no nombra a nadie por su id


def words(value, out):
    """Las cadenas cortas y las claves de `value`, a cualquier profundidad: entre ellas están los ids que nombra."""
    if isinstance(value, str):
        if len(value) < SHORT:
            out.add(value)
    elif isinstance(value, dict):
        for k, v in value.items():
            out.add(k)
            words(v, out)
    elif isinstance(value, list):
        for v in value:
            words(v, out)
    return out


def neighbour(texts, core, key):
    """Lo que una ficha lee de otra que la nombra o a la que nombra: sus textos, sin historial y, de sus relaciones, solo
    las que hablan de `key`: a quién nombra lo dice su mitad del núcleo si lleva lugar o fecha. Un hueco (null) guarda el
    sitio de cada una, como en el detalle."""
    out = {k: v for k, v in texts.items() if k != "historial"}
    if out.get("relaciones"):
        out["relaciones"] = [r if r and key in words([r, c], set()) else None
                             for r, c in zip(out["relaciones"], core["relaciones"])]
        if not any(out["relaciones"]):
            del out["relaciones"]
    return out


def cards(core, detail):
    """(«persona-pablo», textos) de cada ficha: los suyos, los de quien la nombra o nombra ella y las fuentes que citan.
    Unidos al núcleo, la ficha sale igual que con el detalle entero (tests/site/cards.test.mjs)."""
    records = []
    # Las cuatro últimas van enteras en el núcleo: de ellas solo faltan las fuentes que la ficha enlaza.
    for col in ("personas", "lugares", "eventos", "viajes", "cartas", "periodos", "hallazgos", "recorridos"):
        texts = detail.get(col, {})
        pairs = core[col].items() if isinstance(core[col], dict) else enumerate(core[col])
        for k, c in pairs:
            d = texts[k] if isinstance(texts, list) else texts.get(k)
            names = set()
            for part in (c, d or {}):
                for key, v in part.items():
                    if key not in ("fuentes", "razon", "resumen", "historial"):
                        words(v, names)
            cites = {s for s in words([c, d], set()) if s in detail["fuentes"]}
            records.append((col, c, d or {}, names, cites))
    ids = {}
    for i, (_, c, *_rest) in enumerate(records):
        ids.setdefault(c["id"], []).append(i)
    named_by, names_to = {}, []
    for i, (_, _core, _d, names, _c) in enumerate(records):
        mine = [n for n in names if n in ids]
        names_to.append(mine)
        for n in mine:
            named_by.setdefault(n, []).append(i)
    for i, (col, c, texts, _names, cites) in enumerate(records):
        if col not in CARD_TYPES:
            continue
        key = c["id"]
        near = sorted({*named_by.get(key, []), *(j for n in names_to[i] for j in ids[n])} - {i})
        out, sources = {col: {key: texts}}, set(cites)
        for j in near:
            ncol, ncore, ntexts, _n, ncites = records[j]
            if ntexts:
                out.setdefault(ncol, {})[ncore["id"]] = neighbour(ntexts, ncore, key)
            sources |= ncites
        out["fuentes"] = {s: detail["fuentes"][s] for s in sorted(sources)}
        yield f"{CARD_TYPES[col]}-{key}", {"version": core["version"], **out}


def write_cards(out):
    core, detail = (json.loads((out / f"data.{n}.json").read_text(encoding="utf-8")) for n in ("core", "detail"))
    folder = out / CARDS
    folder.mkdir()
    n = 0
    for name, card in cards(core, detail):
        (folder / f"{name}.json").write_text(json.dumps(card, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        n += 1
    return n


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--esbuild", required=True, type=Path, help="el ejecutable de esbuild, en la versión de los workflows")
    ap.add_argument("--out", required=True, type=Path, help="carpeta nueva; no puede existir")
    ap.add_argument("--site", default=RAIZ / "site", type=Path, help="el sitio compilado (por defecto site/)")
    args = ap.parse_args(argv)
    if args.out.exists():
        raise SystemExit(f"publish: {args.out} ya existe.")
    if not (args.site / "data.core.json").exists():
        raise SystemExit(f"publish: falta {args.site}/data.core.json: corre antes scripts/build.py.")
    version = subprocess.run([str(args.esbuild), "--version"], capture_output=True, text=True, check=True).stdout.strip()
    if version != ESBUILD:
        raise SystemExit(f"publish: esbuild {version}, y hace falta la {ESBUILD}.")
    shutil.copytree(args.site, args.out)
    bundle(args.out, args.esbuild)
    n = write_cards(args.out)
    version = write_sw_manifest(args.out)
    print(f"publish: {args.out}, versión {version}, {n} fichas sueltas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
