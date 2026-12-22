#!/usr/bin/env python3
"""Copia site/ a otra carpeta con index.html en un solo CSS y un solo JS: lo que se publica.

    python3 scripts/publish.py --esbuild RUTA/esbuild --out CARPETA

Necesita site/ ya compilado (scripts/build.py). No cambia nada en site/: el sitio se sigue abriendo de ahí con
file:// o con un servidor local, sin este paso. index.html es la lista: cada <link rel="stylesheet"> y cada
<script src> de su cabecera entran en su fichero en el mismo orden, y los minimiza esbuild. Los demás ficheros se
copian como están: «Acerca de» y el calendario cargan los suyos sueltos, y son pocos."""
import argparse
import posixpath
import re
import shutil
import subprocess
import sys
from pathlib import Path

from build import RAIZ, write_sw_manifest

ESBUILD = "0.28.2"   # la misma en sitio.yml y pages.yml: lo probado y lo publicado salen byte a byte iguales
STYLE = re.compile(r'<link rel="stylesheet" href="([^"]+)">\n')
# Primero los que se ejecutan antes de pintar; luego los que llevan defer.
HEAD_SCRIPT = re.compile(r'<script src="([^"]+)"></script>\n')
APP_SCRIPT = re.compile(r'<script defer src="([^"]+)"></script>\n')
URL = re.compile(r"""url\((["']?)(?!data:|https?:|/|#)([^"')]+)\1\)""")
# Los datos se piden a la vez que el código y con menos prioridad: antes esperaban a que se ejecutara el último script.
PRELOAD = '<link rel="preload" as="fetch" crossorigin fetchpriority="low" href="data.core.json">\n'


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
    """Escribe css/app.css, js/head.js y js/app.js en `out` y deja index.html con ellos."""
    page = (out / "index.html").read_text(encoding="utf-8")
    head, body = page.split("</head>", 1)
    if re.search(r"@import", "".join((out / f).read_text(encoding="utf-8") for f in STYLE.findall(head))):
        raise SystemExit("publish: un @import no puede ir en medio del CSS unido: enlaza ese fichero en index.html.")
    groups = [(STYLE, "css/app.css", "css", '<link rel="stylesheet" href="css/app.css">\n'),
              (HEAD_SCRIPT, "js/head.js", "js", '<script src="js/head.js"></script>\n'),
              (APP_SCRIPT, "js/app.js", "js", '<script defer src="js/app.js"></script>\n')]
    for pattern, target, loader, tag in groups:
        files = pattern.findall(head)
        if not files:
            raise SystemExit(f"publish: index.html no tiene nada que unir en {target}.")
        texts = [(out / f).read_text(encoding="utf-8") for f in files]
        if loader == "css":
            texts = [rebase(t, posixpath.dirname(f), "css") for f, t in zip(files, texts)]
        # Un «;» entre ficheros: el siguiente empieza por un paréntesis.
        (out / target).write_text(minify(esbuild, ("\n" if loader == "css" else "\n;\n").join(texts), loader), encoding="utf-8")
        first = pattern.search(head).start()
        head = head[:first] + tag + pattern.sub("", head[first:])
    head = re.sub(r"<!--.*?-->\n", "", head, flags=re.S)
    if re.search(r"<script(?![^>]* src=\"js/(?:head|app)\.js\")|rel=\"stylesheet\" href=\"(?!css/app\.css)", head):
        raise SystemExit("publish: queda en la cabecera de index.html un script o un estilo sin unir.")
    (out / "index.html").write_text(head + PRELOAD + "</head>" + body, encoding="utf-8")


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
    version = write_sw_manifest(args.out)
    print(f"publish: {args.out}, versión {version}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
