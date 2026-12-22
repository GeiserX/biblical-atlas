#!/usr/bin/env python3
"""Pruebas de scripts/video_lists.py. Uso: python3 scripts/test_video_lists.py

Escriben unas listas pequeñas en una carpeta temporal y las estropean de una en una; la última lee las de verdad."""
import copy
import datetime
import json
import sys
import tempfile
import unicodedata
import unittest
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import video_lists  # noqa: E402

VIDEO = {"docid": "pub-x_1_VIDEO", "title": "Un vídeo", "published": "2020-01-31",
         "url": "https://www.jw.org/finder?wtlocale=S&lank=pub-x_1_VIDEO"}
PLACE = {"place": "filipos", "generated_on": "2026-09-28", "videos": [{**VIDEO, "hits": 3, "terms": {"Filipos": 2, "filipenses": 1}}]}
PERSON = {"person": "pablo", "generated_on": "2026-09-28", "videos": [{**VIDEO, "hits": 2, "terms": {"Pablo": 2}}]}
BOOK = {"book": "judas", "generated_on": "2026-09-28", "series": [VIDEO],
        "chapters": {1: [{**VIDEO, "matched_by": ["title", "subtitles"], "citations": 1}]}}
SITE_VIDEO = {"docid": VIDEO["docid"], "titulo": VIDEO["title"], "url": VIDEO["url"], "publicado": VIDEO["published"]}
SITE = {
    "videos.json": {"roma": [], "filipos": [{**SITE_VIDEO, "menciones": 3, "terminos": {"Filipos": 2, "filipenses": 1}}]},
    "videos-personas.json": {"pablo": [{**SITE_VIDEO, "menciones": 2, "terminos": {"Pablo": 2}}]},
    "videos-pasajes.json": {"judas": {"serie": [SITE_VIDEO],
                                      "capitulos": {"1": [{**SITE_VIDEO, "por": ["titulo", "subtitulos"], "citas": 1}]}},
                            "rut": {"serie": [], "capitulos": {}}},
}


class Lists(unittest.TestCase):
    def errors(self, change=None, text=lambda t: t):
        """The errors after `change(place, person, book, site)` edits the good lists and `text` the YAML written."""
        place, person, book, site = copy.deepcopy((PLACE, PERSON, BOOK, SITE))
        if change:
            change(place, person, book, site)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            files = {"data/books.yaml": {"books": [{"slug": "judas", "chapters": 1}, {"slug": "rut", "chapters": 4}]},
                     "data/places/filipos.yaml": {}, "data/people/pablo.yaml": {}, "data/videos/filipos.yaml": place,
                     "data/videos-people/pablo.yaml": person, "data/videos-passages/judas.yaml": book}
            for rel, d in files.items():
                (root / rel).parent.mkdir(parents=True, exist_ok=True)
                (root / rel).write_text(text(yaml.safe_dump(d, allow_unicode=True, sort_keys=False)), encoding="utf-8")
            (root / "site").mkdir()
            for name, d in site.items():
                (root / "site" / name).write_text(json.dumps(d), encoding="utf-8")
            return video_lists.check(root)

    def test_good_lists(self):
        self.assertEqual(self.errors(), [])

    def test_only_pages_of_jw_org(self):
        for url in ["https://example.org/v", "http://www.jw.org/es/", "https://www.jw.org.example.org/", "https://jw.org@x.org/",
                    "https://www.jw.org/", "javascript:alert(1)", "https://www.jw.org/es/\"onclick=x", None]:
            def change(place, person, book, site):
                book["chapters"][1][0]["url"] = site["videos-pasajes.json"]["judas"]["capitulos"]["1"][0]["url"] = url
            with self.subTest(url=url):
                e = self.errors(change)
                self.assertEqual(len(e), 1, e)
                self.assertIn("no es una página de https://www.jw.org/", e[0])

    def test_no_title_names_the_religious_community(self):
        def named(title, folder):
            def change(place, person, book, site):
                ours, name, theirs = {"place": (place["videos"], "videos.json", site["videos.json"]["filipos"]),
                                      "person": (person["videos"], "videos-personas.json", site["videos-personas.json"]["pablo"]),
                                      "series": (book["series"], "videos-pasajes.json", site["videos-pasajes.json"]["judas"]["serie"]),
                                      "chapter": (book["chapters"][1], "videos-pasajes.json",
                                                  site["videos-pasajes.json"]["judas"]["capitulos"]["1"])}[folder]
                ours[0]["title"] = theirs[0]["titulo"] = title
            return change
        for title in ["Los testigos de Jehová: una historia", "La obra de los TESTIGOS DE JEHOVÁ", "Un testigo de Jehova",
                      "Los testigos cristianos de Jehová", unicodedata.normalize("NFD", "Los testigos de Jehová")]:
            for folder in ("place", "person", "series", "chapter"):
                with self.subTest(title=title, folder=folder):
                    e = self.errors(named(title, folder))
                    self.assertEqual(len(e), 1, e)
                    self.assertIn("nombra a la comunidad religiosa", e[0])
        for title in ["JW Broadcasting: Febrero de 2023", "Nadie salva como Jehová", "Testigos de la resurrección"]:
            with self.subTest(title=title):
                self.assertEqual(self.errors(named(title, "chapter")), [])

    def test_each_defect_is_an_error(self):
        def put(target, key, value):
            target[key] = value
        cases = {
            "nada más": lambda p, h, b, s: put(p["videos"][0], "text", "lo que se dice en el vídeo"),
            "pasa de 40 palabras": lambda p, h, b, s: put(p["videos"][0], "title", "palabra " * 41),
            "published no es": lambda p, h, b, s: put(p["videos"][0], "published", "enero"),
            "published no es AAAA": lambda p, h, b, s: put(p["videos"][0], "published", "2020-02-31"),
            "mínimo 2": lambda p, h, b, s: p["videos"][0].update(hits=1, terms={"Filipos": 1}),
            "0 solo si": lambda p, h, b, s: put(b["chapters"][1][0], "citations", 0),
            "solo si no está por ellos": lambda p, h, b, s: put(b["chapters"][1][0], "matched_by", ["title"]),
            "suma de terms": lambda p, h, b, s: put(p["videos"][0], "hits", 9),
            "generated_on": lambda p, h, b, s: put(h, "generated_on", "ayer"),
            "tiene que ser filipos": lambda p, h, b, s: put(p, "place", "roma"),
            "sale dos veces": lambda p, h, b, s: put(h, "videos", h["videos"] * 2),
            "máximo 12": lambda p, h, b, s: put(h, "videos", [{**h["videos"][0], "docid": str(i)} for i in range(13)]),
            "matched_by": lambda p, h, b, s: put(b["chapters"][1][0], "matched_by", ["oído"]),
            "el capítulo 2 no existe": lambda p, h, b, s: put(b["chapters"], 2, b["chapters"][1]),
            "'roma' no dice lo mismo": lambda p, h, b, s: put(s["videos.json"], "roma", s["videos.json"]["filipos"]),
            "'judas' no dice lo mismo": lambda p, h, b, s: s["videos-pasajes.json"].pop("judas"),
        }
        for text, change in cases.items():
            with self.subTest(text):
                self.assertTrue(any(text in e for e in self.errors(change)), self.errors(change))

    def test_an_unquoted_day_is_the_same_day(self):
        def change(place, person, book, site):
            place["videos"][0]["published"] = datetime.date(2020, 1, 31)
        self.assertEqual(self.errors(change), [])

    def test_a_day_that_does_not_exist_names_its_file(self):
        e = self.errors(text=lambda t: t.replace("'2020-01-31'", "2020-02-31"))
        for path in ("data/videos/filipos.yaml", "data/videos-people/pablo.yaml", "data/videos-passages/judas.yaml"):
            self.assertTrue(any(x.startswith(f"{path}: YAML roto") for x in e), e)

    def test_matched_by_with_a_list_inside_is_an_error_and_does_not_stop(self):
        def change(place, person, book, site):
            book["chapters"][1][0]["matched_by"] = [["title"]]
        self.assertTrue(any("matched_by es una lista" in x for x in self.errors(change)))

    def test_the_lists_of_the_repository(self):
        self.assertEqual(video_lists.check(), [])


if __name__ == "__main__":
    unittest.main(verbosity=1)
