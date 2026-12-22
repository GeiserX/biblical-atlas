#!/usr/bin/env python3
"""Comprueba las listas de vídeos: que estén bien formadas, que digan lo mismo en data/ y en site/ y que solo
enlacen a jw.org. Uso: python3 scripts/video_lists.py

Qué son las listas: docs/investigacion/videos-jw.md. Sin red. `check(root)` devuelve los errores, para validate.py."""

from __future__ import annotations

import datetime
import json
import re
import sys
import unicodedata
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
LOADER = getattr(yaml, "CSafeLoader", yaml.SafeLoader)
URL = re.compile(r"https://www\.jw\.org/[^\s\"'<>\\]+")
DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
MAX_WORDS = 40      # a title is short: anything longer is a text that should not be here
MAX_VIDEOS = 12     # per place, person or chapter
MIN_HITS = 2        # a place or a person named only once is not listed
COMMUNITY = re.compile(r"testigos?\s+(?:cristian[oa]s?\s+)?de\s+jehov[aá]", re.I)   # the site names jw.org, never the community
# folder of data/, its key, the folder with the ids, the file of the site
NAMED = [("videos", "place", "places", "videos.json"), ("videos-people", "person", "people", "videos-personas.json")]
PASSAGES, PASSAGES_SITE = "videos-passages", "videos-pasajes.json"
BASE = {"docid": "docid", "title": "titulo", "url": "url", "published": "publicado"}
MENTIONS = {**BASE, "hits": "menciones", "terms": "terminos"}
CITED = {**BASE, "matched_by": "por", "citations": "citas"}
MATCHED = {"title": "titulo", "subtitles": "subtitulos"}


def is_day(v) -> bool:
    try:
        return bool(DAY.fullmatch(str(v)) and datetime.date.fromisoformat(str(v)))
    except ValueError:
        return False


def is_count(v, least: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= least


def check_video(v, keys: dict, where: str, err) -> dict | None:
    """The video with the keys of the site, or None if it cannot be compared."""
    if not isinstance(v, dict) or set(v) != set(keys):
        err(f"{where}: un vídeo lleva {', '.join(keys)} y nada más")
        return None
    where = f"{where} ({v['docid']})"
    if not isinstance(v["docid"], str) or not v["docid"].strip():
        err(f"{where}: docid vacío")
    if not isinstance(v["title"], str) or not v["title"].strip() or len(v["title"].split()) > MAX_WORDS:
        err(f"{where}: el título falta o pasa de {MAX_WORDS} palabras")
    elif COMMUNITY.search(unicodedata.normalize("NFC", v["title"])):
        err(f"{where}: el título nombra a la comunidad religiosa, y el sitio solo nombra jw.org")
    if not isinstance(v["url"], str) or not URL.fullmatch(v["url"]):
        err(f"{where}: {v['url']!r} no es una página de https://www.jw.org/")
    if v["published"] is not None and not is_day(v["published"]):
        err(f"{where}: published no es AAAA-MM-DD")
    out = {keys[k]: x for k, x in v.items()}
    if isinstance(v["published"], datetime.date):   # an unquoted day in the YAML; the JSON has its text
        out["publicado"] = v["published"].isoformat()
    if "hits" in keys:
        terms = v["terms"]
        if not isinstance(terms, dict) or not all(is_count(n, 1) for n in terms.values()):
            err(f"{where}: terms es un mapa forma: veces")
        elif not is_count(v["hits"], 1) or v["hits"] != sum(terms.values()):
            err(f"{where}: hits no es la suma de terms")
        elif v["hits"] < MIN_HITS:
            err(f"{where}: {v['hits']} mención (mínimo {MIN_HITS})")
    if "matched_by" in keys:
        by = v["matched_by"]
        if not isinstance(by, list) or not by or not all(isinstance(b, str) and b in MATCHED for b in by):
            err(f"{where}: matched_by es una lista de {', '.join(MATCHED)}")
        else:
            out["por"] = [MATCHED[b] for b in by]
        if not is_count(v["citations"], 0):
            err(f"{where}: citations es un número")
        elif isinstance(by, list) and ("subtitles" in by) != (v["citations"] > 0):
            err(f"{where}: citations cuenta las citas de los subtítulos, y es 0 solo si no está por ellos")
    return out


def check_list(videos, keys: dict, where: str, err) -> list:
    if not isinstance(videos, list) or not videos:
        err(f"{where}: falta la lista de vídeos")
        return []
    if len(videos) > MAX_VIDEOS:
        err(f"{where}: {len(videos)} vídeos (máximo {MAX_VIDEOS})")
    ids = [v.get("docid") for v in videos if isinstance(v, dict)]
    if len(set(map(str, ids))) != len(ids):
        err(f"{where}: un vídeo sale dos veces")
    return [check_video(v, keys, where, err) for v in videos]


def check(root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    err = errors.append

    def read(folder: str, key: str):
        """(name, where, contents) of each list, once its own id is right."""
        for path in sorted((root / "data" / folder).glob("*.yaml")):
            where = f"data/{folder}/{path.name}"
            try:
                d = yaml.load(path.read_text(encoding="utf-8"), LOADER)
            except (yaml.YAMLError, ValueError) as e:   # ValueError: an unquoted day that does not exist
                err(f"{where}: YAML roto ({str(e).splitlines()[0]})")
                continue
            if not isinstance(d, dict) or d.get(key) != path.stem:
                err(f"{where}: '{key}' tiene que ser {path.stem}")
                continue
            if not is_day(d.get("generated_on")):
                err(f"{where}: generated_on no es AAAA-MM-DD")
            yield path.stem, where, d

    def site(name: str) -> dict:
        try:
            d = json.loads((root / "site" / name).read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            err(f"site/{name}: no se puede leer ({e})")
            return {}
        if not isinstance(d, dict):
            err(f"site/{name}: tiene que ser un mapa")
            return {}
        return d

    def same(ours: dict, name: str, folder: str, empty) -> None:
        theirs = site(name)
        for k in sorted(set(ours) | set(theirs)):
            if ours.get(k, empty) != theirs.get(k, empty):
                err(f"site/{name}: '{k}' no dice lo mismo que data/{folder}/{k}.yaml")

    for folder, key, ids, name in NAMED:
        ours = {}
        for oid, where, d in read(folder, key):
            if set(d) != {key, "generated_on", "videos"}:
                err(f"{where}: lleva {key}, generated_on y videos y nada más")
            if not (root / "data" / ids / f"{oid}.yaml").exists():
                err(f"{where}: no existe data/{ids}/{oid}.yaml")
            ours[oid] = check_list(d.get("videos"), MENTIONS, where, err)
        same(ours, name, folder, [])

    books = {b["slug"]: b["chapters"] for b in
             yaml.load((root / "data" / "books.yaml").read_text(encoding="utf-8"), LOADER)["books"]}
    ours = {}
    for slug, where, d in read(PASSAGES, "book"):
        if slug not in books:
            err(f"{where}: no es un libro de data/books.yaml")
            continue
        if not {"book", "generated_on"} <= set(d) <= {"book", "generated_on", "series", "chapters"}:
            err(f"{where}: lleva book, generated_on, series y chapters y nada más")
        entry = {"serie": check_list(d["series"], BASE, where, err) if "series" in d else [], "capitulos": {}}
        chapters = d.get("chapters") or {}
        for n, videos in (chapters.items() if isinstance(chapters, dict) else [(chapters, None)]):
            if not is_count(n, 1) or n > books[slug]:
                err(f"{where}: el capítulo {n!r} no existe")
            entry["capitulos"][str(n)] = check_list(videos, CITED, f"{where}, capítulo {n}", err)
        ours[slug] = entry
    same(ours, PASSAGES_SITE, PASSAGES, {"serie": [], "capitulos": {}})
    return errors


if __name__ == "__main__":
    found = check()
    for e in found:
        print("ERROR", e)
    print(f"video_lists: {len(found)} errores.")
    sys.exit(1 if found else 0)
