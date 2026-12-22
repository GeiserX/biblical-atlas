#!/usr/bin/env python3
"""Pruebas de scripts/publish.py: qué une, en qué orden y qué deja como está. No necesita esbuild: lo sustituye un
programa que devuelve lo que recibe. Las pruebas del navegador corren luego contra lo publicado (sitio.yml).

    python3 scripts/test_publish.py"""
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
        self.put("data.core.json", "{}")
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

    def test_the_page_loads_one_style_file_and_two_scripts_in_the_same_order(self):
        self.run_it()
        head, body = self.read("index.html").split("</head>")
        self.assertEqual(re.findall(r'(?:href|src)="([^"]+)"', head),
                         ["favicon.svg", "css/app.css", "js/head.js", "js/app.js", "data.core.json"])
        self.assertEqual(self.read("js/head.js"), "pre()")
        self.assertEqual(self.read("js/app.js"), "one()\n;\n(() => { two() })()")
        self.assertNotIn("una nota", head)
        self.assertIn("se queda", body)

    def test_the_addresses_inside_the_styles_still_lead_to_the_same_files(self):
        self.run_it()
        css = self.read("css/app.css")
        self.assertIn("url(../kit/fonts/a.woff2)", css)
        self.assertIn("url(../maps/m.webp), url(data:image/png;base64,AA), url(#g)", css)

    def test_the_other_files_and_the_source_stay_as_they_are(self):
        before = {f: f.read_bytes() for f in self.site.rglob("*") if f.is_file()}
        self.run_it()
        self.assertEqual({f: f.read_bytes() for f in self.site.rglob("*") if f.is_file()}, before)
        self.assertEqual(self.read("js/one.js"), "one()")   # quien lo leía suelto lo sigue encontrando

    def test_the_worker_installs_the_joined_files(self):
        self.run_it()
        data = json.loads(self.read("sw-manifest.js").split("self.SW_MANIFEST = ")[1].rstrip(";\n"))
        self.assertEqual(data["app"], ["css/app.css", "js/head.js", "js/app.js"])
        self.assertLessEqual(set(data["app"]), set(data["files"]))

    def test_it_refuses_what_it_would_break(self):
        for rel, text, said in [
            ("css/b.css", '@import "c.css";', "@import"),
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

    def test_the_workflows_ask_for_the_same_esbuild(self):
        for name in ("sitio.yml", "pages.yml"):
            text = (HERE.parent / ".github/workflows" / name).read_text(encoding="utf-8")
            self.assertIn(f"esbuild@{publish.ESBUILD}", text, name)
            self.assertIn("scripts/publish.py", text, name)


if __name__ == "__main__":
    unittest.main()
