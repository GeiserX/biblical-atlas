#!/usr/bin/env python3
"""Pruebas de scripts/publish.py: qué une, en qué orden y qué deja como está. No necesita esbuild: lo sustituye un
programa que devuelve lo que recibe. Las pruebas del navegador corren luego contra lo publicado (sitio.yml).

    python3 scripts/test_publish.py"""
import base64
import hashlib
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import publish  # noqa: E402

FAKE = f"""#!{sys.executable}
import sys
print({publish.ESBUILD!r}) if "--version" in sys.argv else sys.stdout.write(sys.stdin.read())
"""
PAGE = """<!doctype html>
<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' https://x.example; style-src 'self'">
<link rel="icon" href="favicon.svg">
<link rel="stylesheet" href="kit/a.css">
<link rel="stylesheet" href="css/b.css">
<!-- una nota
     de dos líneas -->
<script src="js/pre.js"></script>
<script defer src="js/one.js"></script>
<script defer src="js/tipos/two.js"></script>
</head>
<body><!-- se queda --></body>
"""


class Publish(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.site, self.out = self.root / "site", self.root / "out"
        self.put("index.html", PAGE)
        self.put("kit/a.css", "@font-face { src: url('fonts/a.woff2') }\n")
        self.put("css/b.css", ".b { background: url(../maps/m.webp), url(data:image/png;base64,AA), url(#g) }\n")
        self.put("js/pre.js", "pre()")
        self.put("js/one.js", "one()")
        self.put("js/tipos/two.js", "(() => { two() })()")
        core = {"version": "v1", "fuentes": {}, "viajes": [], "cartas": [], "periodos": [], "recorridos": [],
                "hallazgos": [{"id": "sello", "lugar": "lida", "fuentes": ["s3"]}],
                "personas": {"ana": {"id": "ana", "nombre": "Ana", "relaciones": [{}, {}, {"persona": "eva", "lugar": "lida"}]}, "eva": {"id": "eva", "nombre": "Eva"}},
                "lugares": {"lida": {"id": "lida"}}, "eventos": [{"id": "boda", "personas": ["ana"], "lugares": ["lida"]}]}
        detail = {"fuentes": {"s1": {"titulo": "Uno"}, "s2": {"titulo": "Dos"}, "s3": {"titulo": "Tres"}}, "viajes": [],
                  "personas": {"ana": {"razon": "De Ana.", "historial": [{"cambio": "x"}],
                                       "relaciones": [{"persona": "eva", "fuentes": ["s1"]}, {"persona": "otra"}, {"razon": "Con Eva en Lida."}]},
                               "eva": {"razon": "De Eva.", "historial": [{"cambio": "y"}], "fuentes": ["s2"]}},
                  "lugares": {"lida": {"resumen": "De Lida."}}, "eventos": [{"resumen": "De la boda."}]}
        self.put("data.core.json", json.dumps(core))
        self.put("data.detail.json", json.dumps(detail))
        self.put("sw.js", "")
        self.esbuild = self.root / "esbuild"
        self.esbuild.write_text(FAKE, encoding="utf-8")
        self.esbuild.chmod(0o755)

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, rel, text):
        (self.site / rel).parent.mkdir(parents=True, exist_ok=True)
        (self.site / rel).write_text(text, encoding="utf-8")

    def run_it(self):
        return publish.main(["--esbuild", str(self.esbuild), "--site", str(self.site), "--out", str(self.out)])

    def read(self, rel):
        return (self.out / rel).read_text(encoding="utf-8")

    def test_the_page_loads_one_style_file_and_one_script_after_the_small_one_it_carries(self):
        self.run_it()
        head, body = self.read("index.html").split("</head>")
        icon, css, app = re.findall(r'(?:href|src)="([^"]+)"', head)
        self.assertEqual(icon, "favicon.svg")
        # Dentro de la página y antes que nadie: no puede faltar, y ve fallar a los otros dos.
        self.assertLess(head.index("<script>pre()</script>"), head.index(css))
        allowed = base64.b64encode(hashlib.sha256(b"pre()").digest()).decode()
        self.assertIn(f"script-src 'self' 'sha256-{allowed}' https://x.example;", head)   # y la CSP deja correr ese, no otro
        self.assertRegex(css, r"^css/app\.[0-9a-f]{12}\.css$")
        self.assertRegex(app, r"^js/app\.[0-9a-f]{12}\.js$")
        self.assertIn('fetchpriority="high"', head)
        self.assertEqual(self.read(app), "one()\n;\n(() => { two() })()")
        self.assertNotIn("una nota", head)
        self.assertIn("se queda", body)

    def test_the_addresses_inside_the_styles_still_lead_to_the_same_files(self):
        self.run_it()
        css = self.read(next((self.out / "css").glob("app.*.css")).relative_to(self.out))
        self.assertIn("url(../kit/fonts/a.woff2)", css)
        self.assertIn("url(../maps/m.webp), url(data:image/png;base64,AA), url(#g)", css)

    def test_the_other_files_and_the_source_stay_as_they_are(self):
        before = {f: f.read_bytes() for f in self.site.rglob("*") if f.is_file()}
        self.run_it()
        self.assertEqual({f: f.read_bytes() for f in self.site.rglob("*") if f.is_file()}, before)
        self.assertEqual(self.read("js/one.js"), "one()")   # quien lo leía suelto lo sigue encontrando

    def test_each_card_brings_its_texts_and_the_ones_it_reads_from_others(self):
        self.run_it()
        self.assertEqual(sorted(f.name for f in (self.out / "cards").iterdir()),
                         ["evento-boda.json", "lugar-lida.json", "persona-ana.json", "persona-eva.json"])
        ana, eva = (json.loads(self.read(f"cards/persona-{x}.json")) for x in ("ana", "eva"))
        self.assertEqual(ana["version"], "v1")
        self.assertEqual(ana["personas"]["ana"]["historial"], [{"cambio": "x"}])            # los suyos, enteros
        self.assertEqual(ana["personas"]["eva"], {"razon": "De Eva.", "fuentes": ["s2"]})   # de los demás, sin historial
        self.assertEqual(ana["eventos"], {"boda": {"resumen": "De la boda."}})              # quien la nombra
        self.assertEqual(sorted(ana["fuentes"]), ["s1", "s2"])                              # y solo las fuentes citadas
        # Un hallazgo va entero en el núcleo: la ficha del lugar trae la fuente que lo enlaza.
        self.assertIn("s3", json.loads(self.read("cards/lugar-lida.json"))["fuentes"])
        # De una vecina, solo las relaciones que hablan de la ficha, cada una en su sitio de la lista. La
        # última lleva lugar: a quién nombra lo dice el núcleo.
        self.assertEqual(eva["personas"]["ana"]["relaciones"], [{"persona": "eva", "fuentes": ["s1"]}, None, {"razon": "Con Eva en Lida."}])

    def test_the_page_says_it_has_cards_and_the_worker_does_not_keep_them(self):
        self.run_it()
        self.assertIn('<meta name="atlas-cards" content="1">', self.read("index.html"))
        self.assertNotIn("cards/", self.read("sw-manifest.js"))

    def test_the_worker_installs_the_joined_files(self):
        self.run_it()
        data = json.loads(self.read("sw-manifest.js").split("self.SW_MANIFEST = ")[1].rstrip(";\n"))
        self.assertEqual([re.sub(r"\.[0-9a-f]{12}\.", ".", f) for f in data["app"]], ["css/app.css", "js/app.js"])
        self.assertLessEqual(set(data["app"]), set(data["files"]))

    def test_a_change_gives_the_file_another_address(self):
        def names(out):
            self.out = self.root / out
            self.run_it()
            return re.findall(r'(?:href|src)="((?:css|js)/[^"]+)"', self.read("index.html"))
        before = names("before")
        self.assertEqual(names("same"), before)
        self.put("js/one.js", "uno()")
        after = names("after")
        self.assertEqual(after[0], before[0])
        self.assertNotEqual(after[1], before[1])

    def test_it_refuses_what_it_would_break(self):
        for rel, text, said in [
            ("css/b.css", '@import "c.css";', "@import"),
            ("js/pre.js", 'x("</script>")', "dentro"),
            ("index.html", PAGE.replace("script-src", "x-src"), "dentro"),
            ("index.html", PAGE.replace("<script defer src=\"js/one.js\">", "<script type=\"module\" src=\"js/one.js\">"), "sin unir"),
        ]:
            with self.subTest(rel), tempfile.TemporaryDirectory() as d:
                old = (self.site / rel).read_text(encoding="utf-8")
                self.put(rel, text)
                self.out = Path(d) / "out"
                with self.assertRaisesRegex(SystemExit, said):
                    self.run_it()
                self.put(rel, old)

    def test_it_refuses_another_esbuild_and_an_existing_folder(self):
        self.esbuild.write_text(FAKE.replace(publish.ESBUILD, "0.0.1"), encoding="utf-8")
        with self.assertRaisesRegex(SystemExit, "0.0.1"):
            self.run_it()
        self.esbuild.write_text(FAKE, encoding="utf-8")
        self.out.mkdir()
        with self.assertRaisesRegex(SystemExit, "ya existe"):
            self.run_it()

    def test_what_goes_to_pages_is_what_was_tested(self):
        tested, pages = ((HERE.parent / ".github/workflows" / name).read_text(encoding="utf-8") for name in ("sitio.yml", "pages.yml"))
        self.assertIn(f"esbuild@{publish.ESBUILD}", tested)
        self.assertIn("scripts/publish.py", tested)
        self.assertIn('tar -cf "$RUNNER_TEMP/site.tar" site', tested)
        self.assertRegex(pages, r"download-artifact@[^\n]+\n +with:\n +run-id: \$\{\{ steps\.sitio\.outputs\.run \}\}")
        for word in ("npm ", "esbuild@", "publish.py"):
            self.assertNotIn(word, pages, "a second build is not the one the tests saw, and would run in the job that can deploy")


if __name__ == "__main__":
    unittest.main()
