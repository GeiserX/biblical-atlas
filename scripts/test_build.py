#!/usr/bin/env python3
"""Pruebas de lo que scripts/build.py compila de un par escrito en las dos fichas. Uso: python3 scripts/test_build.py

Trabajan sobre un data/ pequeño en una carpeta temporal, con el vocabulario de verdad (data/vocabulary.yaml)."""
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build  # noqa: E402

BOOKS = """books:
- {slug: lucas, num: 42, name: Lucas, abbr: Lu, forms: [lucas, lu], chapters: 24}
- {slug: mateo, num: 40, name: Mateo, abbr: Mt, forms: [mateo, mt], chapters: 28}
"""
SOURCES = """it-prueba:
  title: Prueba
  work: Perspicacia
  url: https://wol.jw.org/es/wol/d/r4/lp-s/1200000001
  level: 1
  published: null
  checked_on: '2026-09-29'
"""


def person(pid, relations):
    return (f"id: {pid}\nname: {pid.capitalize()}\nsummary: Prueba.\nreason: Prueba.\nsources: [it-prueba]\n"
            f"relations:\n{relations}checked_on: '2026-09-29'\nstatus: verified\n")


def relation(kind, target, word=None, caption=None, sources=("it-prueba",), reason="Prueba."):
    out = f"- type: {kind}\n  person: {target}\n"
    out += f"  word: {word}\n" if word else ""
    out += f"  caption: {caption}\n  inverse_caption: {caption}\n" if caption else ""
    out += f"  inferred: false\n  sources: [{', '.join(sources)}]\n  reason: {reason}\n"
    return out + "  checked_on: '2026-09-29'\n  status: verified\n"


class PairCopies(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name) / "data"
        (d / "people").mkdir(parents=True)
        (d / "sources").mkdir()
        (d / "books.yaml").write_text(BOOKS, encoding="utf-8")
        (d / "sources" / "prueba.yaml").write_text(SOURCES, encoding="utf-8")
        shutil.copy(HERE.parent / "data" / "vocabulary.yaml", d / "vocabulary.yaml")
        files = {
            # El dueño no se sabe: manda la ficha cuyo id va primero (pedro), que no cita ningún pasaje.
            "pedro": relation("accompanies", "santiago", caption="socio en la pesca"),
            "santiago": relation("accompanies", "pedro", caption="socio en la pesca", sources=("it-prueba", "lucas-5")),
            # adoptive_father manda (owns: self); la copia de José, adopted_son, está en la ficha que no manda.
            "jesus": relation("kin", "jose", word="adoptive_father", reason="Lu 3:23."),
            "jose": relation("kin", "jesus", word="adopted_son", reason="Mt 13:55."),
        }
        for pid, rels in files.items():
            (d / "people" / f"{pid}.yaml").write_text(person(pid, rels), encoding="utf-8")
        datos, _ = build.cargar(d)
        salida, _, errores = build.componer(datos, "2026-09-29")
        self.assertEqual(errores, [])
        self.rels = {pid: p["relaciones"] for pid, p in salida["personas"].items()}

    def tearDown(self):
        self.tmp.cleanup()

    def test_the_copy_that_stays_keeps_the_pair_reference(self):
        keep, drop = self.rels["pedro"][0], self.rels["santiago"][0]
        self.assertEqual(drop["duplicate_of"], keep["key"])
        self.assertNotIn("duplicate_of", keep)
        self.assertEqual(keep.get("reference"), "Lu 5")

    def test_the_copy_that_stays_keeps_the_word_seen_from_the_other_side(self):
        keep, drop = self.rels["jesus"][0], self.rels["jose"][0]
        self.assertEqual(drop["duplicate_of"], keep["key"])
        self.assertEqual(keep.get("inverse_label"), "hijo adoptivo")
        self.assertEqual(keep.get("reference"), "Lu 3:23; Mt 13:55")


class Summary(unittest.TestCase):
    def test_counts_every_type_the_site_shows(self):
        salida = {"generado": "2026-09-30", "lugares": {"a": 1, "b": 2}, "personas": {"p": 1}, "eventos": [1, 2, 3],
                  "periodos": [], "cartas": [1], "viajes": [], "hallazgos": [1, 2], "recorridos": [1],
                  "fuentes": {"s": {}, "t": {}, "u": {}}, "libros": [1] * 66}
        self.assertEqual(build.resumen(salida), {"generado": "2026-09-30", "lugares": 2, "personas": 1, "eventos": 3,
                                                 "periodos": 0, "cartas": 1, "viajes": 0, "hallazgos": 2,
                                                 "recorridos": 1, "fuentes": 0, "libros": 66, "capitulos": 0})

    def test_sources_count_only_written_ones_some_fact_cites_and_chapters_apart(self):
        # «u» no la cita nadie; «mateo-26» y «mateo-27» los añade la compilación; una fuente suelta («fuente») y una
        # anidada (un candidato, el calendario) también cuentan, y un id citado dos veces cuenta una vez. «w» solo lo
        # cita un cargo, que se compila con `sources`.
        F = {"s": {}, "t": {}, "u": {}, "v": {}, "w": {}, "mateo-26": {"implicita": True}, "mateo-27": {"implicita": True}}
        salida = {"generado": "2026-09-30", "fuentes": F, "libros": [], "periodos": [], "cartas": [], "viajes": [],
                  "hallazgos": [], "recorridos": [{"paradas": [{"fuente": "v"}]}],
                  "personas": {"p": {"offices": [{"office": "king", "sources": ["w"]}]}},
                  "lugares": {"a": {"candidatos": [{"fuentes": ["t", "mateo-26"]}]}},
                  "eventos": [{"fuentes": ["s", "t"]}], "calendario": {"explicacion": [{"fuentes": ["s"]}]}}
        self.assertEqual(build.cifras_fuentes(salida), (4, 2))
        self.assertEqual({k: build.resumen(salida)[k] for k in ("fuentes", "capitulos")}, {"fuentes": 4, "capitulos": 2})
        # El índice del registro dice el total de su página y, dentro, las mismas cifras.
        self.assertEqual(build._cuenta_fuentes(salida), "7: 4 enlazadas por algún dato, 2 capítulos de la Biblia y 1 sin citar")


class Chunks(unittest.TestCase):
    """data.core.json y data.detail.json: unidos dan data.json, y build.py se niega a escribir si no."""

    @classmethod
    def setUpClass(cls):
        datos, _ = build.cargar(HERE.parent / "data")
        cls.salida, _, errores = build.componer(datos, "2026-10-03")
        assert errores == [], errores
        cls.core, cls.detail = build.split_chunks(cls.salida)

    def copies(self):
        return json.loads(json.dumps(self.core)), json.loads(json.dumps(self.detail))

    def test_core_plus_detail_is_data_json(self):
        self.assertEqual(build.check_chunks(self.salida, self.core, self.detail), [])
        union = build.merge_chunks(*self.copies())
        # Lo que el núcleo añade a data.json: CORE_EXTRAS y, en cada persona, su primer libro.
        self.assertTrue(any([p.pop("first_book", None) for p in union["personas"].values()]))
        self.assertEqual({k: v for k, v in union.items() if k not in build.CORE_EXTRAS}, self.salida)

    def test_the_core_keeps_what_the_map_reads_and_drops_the_texts(self):
        pablo = self.core["personas"]["pablo"]
        self.assertNotIn("razon", pablo)
        self.assertNotIn("resumen", pablo)
        self.assertNotIn("fuentes", pablo)
        whole = self.salida["personas"]["pablo"]["relaciones"]
        self.assertEqual(len(pablo["relaciones"]), len(whole))
        for r, w in zip(pablo["relaciones"], whole):
            self.assertLessEqual(set(r), build.RELATION_CORE_KEYS)
            self.assertEqual(bool(r), bool(w.get("lugar") or w.get("fecha")))   # una que no sitúa a nadie deja solo su sitio
        # Los cargos con lugar y fecha van en el núcleo, sin sus fuentes: sin ellos un gobernante se movía al llegar el resto.
        dated = [(i, k, o) for i, p in self.salida["personas"].items() for k, o in enumerate(p.get("offices") or []) if o.get("place") and o.get("date")]
        self.assertGreater(len(dated), 20)
        for i, k, o in dated:
            self.assertEqual(self.core["personas"][i]["offices"][k], {c: v for c, v in o.items() if c in build.OFFICE_CORE_KEYS})
        del_mapa = build.fuentes_del_mapa(self.salida)
        self.assertTrue(all(set(f) <= build.SOURCE_CORE_KEYS for i, f in self.core["fuentes"].items() if i not in del_mapa))
        self.assertNotIn("resumen", self.core["eventos"][0])        # «Mientras tanto» lo añade cuando llega el detalle
        self.assertNotIn("razon", self.core["eventos"][0])
        self.assertEqual(self.core["periodos"], self.salida["periodos"])

    def test_the_core_keeps_the_modern_name_the_map_labels(self):
        # `modern: true` sale como `actual` y se queda en el núcleo: el segundo rótulo del mapa (nombreHoy) lo lee.
        nombres = self.core["lugares"]["jope"]["nombres"]
        self.assertEqual([n["nombre"] for n in nombres if n.get("actual")], ["Yafo (Jaffa)"])
        self.assertNotIn("actual", build.DETAIL_KEYS["lugares"])

    def test_the_core_keeps_the_title_of_the_sources_the_map_names(self):
        # La leyenda y las etiquetas de una zona dicen «según Perspicacia «Estrella»» (fuenteCorta, site/js/mapa.js).
        del_mapa = build.fuentes_del_mapa(self.salida)
        self.assertIn("it-estrella", del_mapa)
        for i in del_mapa:
            f = self.core["fuentes"][i]
            self.assertTrue(f.get("titulo") or f.get("obra"), i)
            self.assertEqual({k: f[k] for k in build.SOURCE_MAP_KEYS if k in f},
                             {k: self.salida["fuentes"][i][k] for k in build.SOURCE_MAP_KEYS if k in self.salida["fuentes"][i]})
        self.assertNotIn("titulo", self.core["fuentes"]["it-pablo"])   # las demás, solo en el detalle

    def test_a_key_lost_on_the_way_fails(self):
        core, detail = self.copies()
        del detail["personas"]["pablo"]["razon"]
        errores = build.check_chunks(self.salida, core, detail)
        self.assertEqual(len(errores), 1)
        self.assertIn("$.personas.pablo.razon", errores[0])

    def test_a_key_left_in_both_halves_with_another_value_fails(self):
        core, detail = self.copies()
        core["eventos"][0]["titulo"] += "!"
        self.assertIn("$.eventos[0].titulo", build.check_chunks(self.salida, core, detail)[0])

    def test_the_core_brings_the_figures_of_the_landing_already_counted(self):
        # «h» solo la cita una entrada del historial, que va al detalle: contando sobre el núcleo saldría una fuente menos.
        salida = {"fuentes": {"s": {"nivel": 1}, "h": {"nivel": 1}},
                  "personas": {"p": {"fuentes": ["s"], "historial": [{"cambio": "x", "fuente": "h"}]}}}
        core, detail = build.split_chunks(salida)
        self.assertEqual(core["cifras"], {"enlazadas": 2, "capitulos": 0})
        self.assertEqual(build.check_chunks(salida, core, detail), [])

    def test_the_core_knows_the_first_dated_book_of_each_person(self):
        salida = {"fuentes": {}, "libros": [{"slug": "job", "abarca": None}, {"slug": "1-cronicas", "abarca": {"desde": -1077, "hasta": -1037}}],
                  "personas": {"abdeel": {"fuentes": ["it-1", "job-3", "1-cronicas-5"]}, "otro": {"fuentes": ["it-1"]}}}
        core, detail = build.split_chunks(salida)
        self.assertEqual(core["personas"], {"abdeel": {"first_book": "1-cronicas"}, "otro": {}})
        self.assertEqual(build.check_chunks(salida, core, detail), [])

    def test_the_detail_carries_the_version_of_its_core(self):
        core, detail = build.split_chunks({"fuentes": {}, "eventos": [{"id": "a", "razon": "x"}]})
        self.assertEqual(detail["version"], core["version"])

    def test_the_version_changes_with_the_data(self):
        salida = {"fuentes": {}, "eventos": [{"id": "a", "razon": "x"}]}
        uno = build.split_chunks(salida)[0]["version"]
        self.assertEqual(build.split_chunks(json.loads(json.dumps(salida)))[0]["version"], uno)
        salida["eventos"][0]["razon"] = "y"                         # una clave del detalle también cuenta
        self.assertNotEqual(build.split_chunks(salida)[0]["version"], uno)

    def test_a_core_over_its_cap_fails(self):
        with mock.patch.object(build, "CORE_MAX_GZ", 1000):
            errores = build.check_chunks(self.salida, self.core, self.detail)
        self.assertEqual(len(errores), 1)
        self.assertIn("el tope es 1000", errores[0])

    def test_lists_merge_by_position(self):
        salida = {"fuentes": {}, "viajes": [{"id": "a", "paradas": [{"orden": 1, "razon": "r1"}, {"orden": 2}]}, {"id": "b"}]}
        core, detail = build.split_chunks(salida)
        self.assertEqual(core["viajes"], [{"id": "a", "paradas": [{"orden": 1}, {"orden": 2}]}, {"id": "b"}])
        self.assertEqual(detail["viajes"], [{"paradas": [{"razon": "r1"}, None]}, None])
        self.assertEqual(build.check_chunks(salida, core, detail), [])


class SwManifest(unittest.TestCase):
    """site/sw-manifest.js: la huella de cada fichero que el service worker puede servir y una versión que cambia con
    cualquiera de ellos o con el propio sw.js, y no con la documentación ni los datos de prueba."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.site = Path(self.tmp.name)
        for rel in ("index.html", "js/a.js", "maps/m.webp", "docs/index.html", "_local/x/data.json", "README.md",
                    ".DS_Store", "sw.js"):
            (self.site / rel).parent.mkdir(parents=True, exist_ok=True)
            (self.site / rel).write_text(rel, encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def manifest(self):
        version = build.write_sw_manifest(self.site)
        text = (self.site / "sw-manifest.js").read_text(encoding="utf-8")
        data = json.loads(text.split("self.SW_MANIFEST = ", 1)[1].rstrip().rstrip(";"))
        self.assertEqual(data["version"], version)
        return data

    def test_lists_what_the_worker_serves_with_its_hash(self):
        files = self.manifest()["files"]
        self.assertEqual(sorted(files), ["index.html", "js/a.js", "maps/m.webp"])
        self.assertEqual(files["js/a.js"], hashlib.sha256(b"js/a.js").hexdigest())

    def test_names_what_the_page_loads_in_its_head(self):
        self.assertEqual(self.manifest()["app"], [])
        (self.site / "index.html").write_text(
            '<link rel="stylesheet" href="css/a.css">\n<script src="js/a.js"></script>\n<script defer src="js/b.js"></script>\n'
            '</head><script src="js/body.js"></script>', encoding="utf-8")
        self.assertEqual(self.manifest()["app"], ["css/a.css", "js/a.js", "js/b.js"])

    def test_the_version_follows_the_published_files_and_the_worker(self):
        first = self.manifest()["version"]
        self.assertEqual(self.manifest()["version"], first)                 # nada cambió: la misma versión
        (self.site / "docs/index.html").write_text("otra", encoding="utf-8")
        (self.site / "_local/x/data.json").write_text("otra", encoding="utf-8")
        self.assertEqual(self.manifest()["version"], first)                 # ni la documentación ni _local/
        (self.site / "js/a.js").write_text("otra", encoding="utf-8")
        second = self.manifest()["version"]
        self.assertNotEqual(second, first)
        (self.site / "sw.js").write_text("otra", encoding="utf-8")
        self.assertNotEqual(self.manifest()["version"], second)

    def test_data_js_escapes_closing_tags(self):
        out_json = self.site / "data.json"
        out_js = self.site / "data.js"
        build.escribir_json({"texto": "</script><script>alert(1)</script>"}, [out_json], out_js)
        raw = out_js.read_text(encoding="utf-8")
        self.assertNotIn("</", raw)
        self.assertIn("<\\/script>", raw)


class FechaDatos(unittest.TestCase):
    """"generado" es la fecha del último commit que tocó los datos, no la de compilación: un despliegue de otro día que
    solo toca la documentación deja iguales los data*.json, y con ellos la versión del service worker."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self.tmp.name)
        for d in ("data", "docs"):
            (self.repo / d).mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def commit(self, rel, fecha):
        (self.repo / rel).write_text(fecha, encoding="utf-8")
        env = dict(os.environ, GIT_AUTHOR_DATE=f"{fecha}T12:00:00", GIT_COMMITTER_DATE=f"{fecha}T12:00:00",
                   GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_SYSTEM=os.devnull)
        git = ["git", "-C", str(self.repo), "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"]
        if not (self.repo / ".git").exists():
            subprocess.run(git + ["init", "-q"], check=True, env=env)
        subprocess.run(git + ["add", rel], check=True, env=env)
        subprocess.run(git + ["commit", "-q", "--no-verify", "-m", rel], check=True, env=env)

    def test_follows_the_last_commit_to_data_not_the_day_of_the_build(self):
        self.commit("data/a.yaml", "2026-01-02")
        self.commit("docs/b.md", "2026-03-04")          # solo documentación, otro día
        self.assertEqual(build.fecha_datos(self.repo / "data"), "2026-01-02")

    def test_today_with_uncommitted_data_or_outside_git(self):
        hoy = build.datetime.date.today().isoformat()
        self.assertEqual(build.fecha_datos(self.repo / "data"), hoy)       # sin git
        self.commit("data/a.yaml", "2026-01-02")
        (self.repo / "data/a.yaml").write_text("cambiado", encoding="utf-8")
        self.assertEqual(build.fecha_datos(self.repo / "data"), hoy)       # cambios sin commit


class TerminoDeRevision(unittest.TestCase):
    """Las palabras sueltas de search son para la búsqueda del sitio: el registro no las enseña ni las busca en wol."""

    def test_sin_las_palabras_sueltas(self):
        self.assertEqual(build.termino({"id": "x", "title": "T", "search": "Muerte de Jesús | cruz"}), "Muerte de Jesús")
        self.assertEqual(build.termino({"id": "x", "title": "Los astrólogos", "search": "| magos"}), "Los astrólogos")
        self.assertEqual(build.termino({"id": "x", "title": "T", "search": "Lidia Filipos"}), "Lidia Filipos")

    def test_el_registro_no_ensena_las_palabras_sueltas(self):
        # Las fichas del registro llegan ya compuestas, con las claves del sitio.
        out = []
        build._revisar(out, "eventos", [
            {"id": "a", "titulo": "Muere Jesús", "buscar": "Muerte de Jesús | cruz"},
            {"id": "b", "titulo": "Los astrólogos", "buscar": "| magos"},
            {"id": "c", "nombre": "Lidia", "buscar": "Lidia Filipos"},
            {"id": "d", "libro": "Filipenses"},
        ])
        filas = [x for x in out if x.startswith("- ")]
        self.assertEqual([f.split("«")[1].split("»")[0] for f in filas], ["Muerte de Jesús", "Los astrólogos", "Lidia Filipos", "Filipenses"])
        for palabra in ("|", "%7C", "cruz", "magos"):
            self.assertNotIn(palabra, "\n".join(filas))


class SqliteRepite(unittest.TestCase):
    def test_la_tabla_viajes_guarda_repeats(self):
        # Con los datos de verdad: los tres viajes de cada año llevan 'yearly' en la base, y ningún otro lleva nada.
        datos, _ = build.cargar(HERE.parent / "data")
        salida, _, errores = build.componer(datos, "2026-10-02")
        self.assertEqual(errores, [])
        with tempfile.TemporaryDirectory() as tmp:
            ruta = Path(tmp) / "a.sqlite"
            build.escribir_sqlite(salida, ruta)
            con = sqlite3.connect(ruta)
            filas = con.execute("select id, repeats from viajes where repeats is not null order by id").fetchall()
            con.close()
        self.assertEqual(filas, [("elcana-sube-a-silo", "yearly"), ("pascua-de-jesus-a-los-12", "yearly"),
                                 ("recorrido-de-samuel", "yearly")])

    def test_la_tabla_lugar_nombres_marca_el_nombre_de_hoy(self):
        datos, _ = build.cargar(HERE.parent / "data")
        salida, _, errores = build.componer(datos, "2026-10-15")
        self.assertEqual(errores, [])
        with tempfile.TemporaryDirectory() as tmp:
            ruta = Path(tmp) / "a.sqlite"
            build.escribir_sqlite(salida, ruta)
            con = sqlite3.connect(ruta)
            filas = con.execute("select nombre, actual from lugar_nombres where lugar_id = 'jope' order by orden").fetchall()
            con.close()
        self.assertEqual(filas, [("Jope", None), ("Yafo (Jaffa)", 1)])


class PartesDeUnLugar(unittest.TestCase):
    """`parts` de un lugar sale como `partes` en data.json, en el núcleo (la búsqueda las lee), y en la tabla
    lugar_partes. La prueba cambia las partes de verdad de Jerusalén por estas tres."""
    PARTES = [{"name": "Puerta de prueba", "note": "Una puerta."},
              {"name": "Árbol de prueba", "near": True, "note": "Junto a la ciudad."},
              {"name": "Estanque de Siloam", "place": "estanque-de-siloam", "note": "Tiene su ficha."}]

    @classmethod
    def setUpClass(cls):
        datos, _ = build.cargar(HERE.parent / "data")
        jer = next(o for o in datos["places"] if o["id"] == "jerusalen")
        claves = list(jer.items())
        jer.clear()
        for k, v in claves:
            if k == "parts":
                continue
            jer[k] = v
            if k == "names":
                jer["parts"] = cls.PARTES
        cls.salida, _, errores = build.componer(datos, "2026-10-15")
        assert errores == [], errores
        cls.core, _ = build.split_chunks(cls.salida)

    def test_data_json_lleva_partes_con_sus_claves_de_siempre(self):
        esperado = [{"nombre": "Puerta de prueba", "nota": "Una puerta."},
                    {"nombre": "Árbol de prueba", "cerca": True, "nota": "Junto a la ciudad."},
                    {"nombre": "Estanque de Siloam", "lugar": "estanque-de-siloam", "nota": "Tiene su ficha."}]
        self.assertEqual(self.salida["lugares"]["jerusalen"]["partes"], esperado)
        self.assertEqual(self.core["lugares"]["jerusalen"]["partes"], esperado)

    def test_la_tabla_lugar_partes(self):
        with tempfile.TemporaryDirectory() as tmp:
            ruta = Path(tmp) / "a.sqlite"
            build.escribir_sqlite(self.salida, ruta)
            con = sqlite3.connect(ruta)
            filas = con.execute("select lugar_id, orden, nombre, nota, lugar, cerca from lugar_partes"
                                " where lugar_id = 'jerusalen' order by orden").fetchall()
            con.close()
        self.assertEqual(filas, [("jerusalen", 0, "Puerta de prueba", "Una puerta.", None, None),
                                 ("jerusalen", 1, "Árbol de prueba", "Junto a la ciudad.", None, 1),
                                 ("jerusalen", 2, "Estanque de Siloam", "Tiene su ficha.", "estanque-de-siloam", None)])


class SqliteAreaDesconocida(unittest.TestCase):
    def test_la_tabla_paradas_guarda_el_area_desconocida(self):
        # Con los datos de verdad: una parada que la fuente no sitúa va sin lugar y con sus palabras; las demás, sin área.
        datos, _ = build.cargar(HERE.parent / "data")
        salida, _, errores = build.componer(datos, "2026-10-02")
        self.assertEqual(errores, [])
        with tempfile.TemporaryDirectory() as tmp:
            ruta = Path(tmp) / "a.sqlite"
            build.escribir_sqlite(salida, ruta)
            con = sqlite3.connect(ruta)
            filas = con.execute("select viaje_id, orden, lugar_id, unknown_area from paradas where unknown_area is not null"
                                " order by viaje_id, orden").fetchall()
            sin_lugar = con.execute("select count(*) from paradas where lugar_id is null and unknown_area is null").fetchone()[0]
            con.close()
        areas = {(v, o): json.loads(a) for v, o, _, a in filas}
        self.assertEqual([x[2] for x in filas if x[0] == "los-astrologos-de-oriente"], [None, None])
        self.assertEqual(areas[("los-astrologos-de-oriente", 0)]["words"], "Oriente")
        self.assertEqual(areas[("los-astrologos-de-oriente", 3)]["words"], "su país")
        self.assertEqual(sin_lugar, 0)

    def test_data_json_lleva_el_area_en_la_parada(self):
        datos, _ = build.cargar(HERE.parent / "data")
        salida, _, _ = build.componer(datos, "2026-10-02")
        v = next(x for x in salida["viajes"] if x["id"] == "los-astrologos-de-oriente")
        self.assertEqual([(p["orden"], p["lugar"], (p.get("unknown_area") or {}).get("words")) for p in v["paradas"]],
                         [(0, None, "Oriente"), (1, "jerusalen", None), (2, "belen", None), (3, None, "su país")])
        # Cada zona conjeturada sale con su contorno y su caja, como la forma de una zona, y su estado de conjetura.
        z = v["paradas"][0]["unknown_area"]["guesses"][0]
        self.assertEqual((z["name"], z["status"], len(z["ring"]), z["ring"][0] == z["ring"][-1]), ("región de Babilonia", "conjecture", 73, True))
        self.assertEqual(len(z["bbox"]), 2)


class ChapterUrls(unittest.TestCase):
    """build.py y bible_coverage.py leen el capítulo de la URL de una fuente, en wol.jw.org o en jw.org."""
    LIBROS = [{"slug": "genesis", "num": 1, "name": "Génesis"}, {"slug": "hechos", "num": 44, "name": "Hechos"},
              {"slug": "2-samuel", "num": 10, "name": "2 Samuel"},
              {"slug": "cantar-de-los-cantares", "num": 22, "name": "El Cantar de los Cantares"}]

    def cap(self, url):
        r = build.cov.capitulo_de_url(url, self.LIBROS)
        return (r[0]["slug"], r[1]) if r else None

    def test_wol(self):
        self.assertEqual(self.cap("https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/44/16"), ("hechos", 16))

    def test_jw_org_con_tilde_y_mayuscula(self):
        base = "https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/"
        self.assertEqual(self.cap(base + "G%C3%A9nesis/3/"), ("genesis", 3))
        self.assertEqual(self.cap(base + "2-samuel/1/"), ("2-samuel", 1))
        self.assertEqual(self.cap(base + "hechos/2/#v44002001-v44002047"), ("hechos", 2))
        self.assertEqual(self.cap(base + "el-cantar-de-los-cantares/8/"), ("cantar-de-los-cantares", 8))

    def test_url_capitulo_como_la_escribe_jw_org(self):
        base = "https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/"
        self.assertEqual(build.cov.url_capitulo({"name": "Génesis"}, 2), base + "G%C3%A9nesis/2/")
        self.assertEqual(build.cov.url_capitulo({"name": "1 Crónicas"}, 2), base + "1-Cr%C3%B3nicas/2/")
        self.assertEqual(build.cov.url_capitulo({"name": "1 Reyes"}, 3), base + "1-reyes/3/")
        self.assertEqual(build.cov.url_capitulo({"name": "El Cantar de los Cantares"}, 2), base + "el-cantar-de-los-cantares/2/")

    def test_url_capitulo_vuelve_a_su_capitulo_en_los_66_libros(self):
        import yaml
        libros = yaml.safe_load((HERE.parent / "data" / "books.yaml").read_text(encoding="utf-8"))["books"]
        for libro in libros:
            with self.subTest(libro=libro["name"]):
                r = build.cov.capitulo_de_url(build.cov.url_capitulo(libro, 1), libros)
                self.assertEqual((r[0]["num"], r[1]), (libro["num"], 1))

    def test_source_chapters_con_las_dos_formas(self):
        libros = [{"slug": "hechos", "num": 44, "name": "Hechos", "abbr": "Hch"},
                  {"slug": "genesis", "num": 1, "name": "Génesis", "abbr": "Gé"}]
        fuentes = {"hch-16": {"url": "https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/44/16"},
                   "hch-17": {"url": "https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/hechos/17/"},
                   "g-3": {"url": "https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/G%C3%A9nesis/3/"},
                   "it-x": {"url": "https://www.jw.org/es/biblioteca/libros/Perspicacia-para-comprender-las-Escrituras/X/"}}
        datos = {"books": libros, "sources": fuentes}
        self.assertEqual(build.source_chapters(["hch-16", "hch-17", "g-3", "it-x"], datos), ["Hch 16", "Hch 17", "Gé 3"])

    def test_lo_que_no_es_un_capitulo(self):
        self.assertIsNone(self.cap("https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/Tobias/1/"))
        self.assertIsNone(self.cap("https://www.jw.org/es/biblioteca/libros/jesus/ministerio-en-galilea/"))
        self.assertIsNone(self.cap("https://wol.jw.org/es/wol/d/r4/lp-s/1200000129"))


class JourneysForTheSite(unittest.TestCase):
    """A group journey and a companion's range of stops reach data.json with the names the site reads."""

    def test_group_and_companion_ranges(self):
        leg = build.Legacy(build.load_map())
        v = {"person": None, "group": "el Arca del pacto",
             "companions": ["silas", {"person": "lucas", "from": 7, "to": 10}]}
        out = {}
        for k, x in v.items():
            es, hijo = leg.key(k, leg.roots["journeys"], "journeys")
            out[es] = leg.translate(x, hijo, f"journeys.{k}")
        self.assertEqual(out, {"persona": None, "grupo": "el Arca del pacto",
                               "companeros": ["silas", {"persona": "lucas", "desde": 7, "hasta": 10}]})
        self.assertEqual(leg.errors, [])

    def test_companions_stay_a_list_of_ids(self):
        """data.json keeps `companeros` as ids, the shape the atlas MCP server decodes; the ranges go apart."""
        v = {"id": "x", "companeros": ["silas", {"persona": "lucas", "desde": 7, "hasta": 10},
                                       {"persona": "lucas", "desde": 12, "hasta": 12}], "resumen": "y"}
        self.assertEqual(build.tramos_aparte(v), {
            "id": "x", "companeros": ["silas", "lucas"],
            "tramos_companeros": [{"persona": "lucas", "desde": 7, "hasta": 10}, {"persona": "lucas", "desde": 12, "hasta": 12}],
            "resumen": "y"})
        self.assertIs(build.tramos_aparte({"id": "z", "companeros": ["silas"]})["companeros"][0], "silas")

    def test_every_journey_of_data_has_companions_as_ids(self):
        malos = [v["id"] for v in self.salida()["viajes"] if not all(isinstance(c, str) for c in v.get("companeros") or [])]
        self.assertEqual(malos, [])
        self.assertTrue(any(v.get("tramos_companeros") for v in self.salida()["viajes"]), "the ranges reach data.json")

    def test_sqlite_keeps_the_group_and_the_ranges(self):
        import sqlite3
        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d) / "atlas.sqlite"
            build.escribir_sqlite(self.salida(), ruta)
            con = sqlite3.connect(ruta)
            fila = con.execute("SELECT persona_id, grupo FROM viajes WHERE id = 'el-arca-en-filistea'").fetchone()
            tramos = con.execute("SELECT companeros, tramos_companeros FROM viajes WHERE id = 'segundo-viaje'").fetchone()
            con.close()
        self.assertEqual(fila, (None, "el Arca del pacto"))
        self.assertIn('"silas"', tramos[0])
        self.assertIn('"desde": 16', tramos[1])

    def test_branches_from_reaches_data_json_under_its_own_key(self):
        """A parallel destination keeps `orden` and `lugar` as the site and the MCP reader read them, and adds
        `branches_from`; a stop without it has no such key."""
        v = next(x for x in self.salida()["viajes"] if x["id"] == "destierro-de-israel-en-740")
        self.assertEqual([(p["orden"], p["lugar"], p.get("branches_from")) for p in v["paradas"]],
                         [(1, "samaria", None), (2, "hala", 1), (3, "habor", 1), (4, "media", 1)])
        self.assertNotIn("branches_from", v["paradas"][0])
        con = [x["id"] for x in self.salida()["viajes"] if any("branches_from" in p for p in x["paradas"])]
        self.assertEqual(sorted(con), ["destierro-de-beera", "destierro-de-israel-en-740"])

    def test_sqlite_keeps_branches_from(self):
        import sqlite3
        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d) / "atlas.sqlite"
            build.escribir_sqlite(self.salida(), ruta)
            con = sqlite3.connect(ruta)
            filas = con.execute("SELECT orden, branches_from FROM paradas WHERE viaje_id = 'destierro-de-beera' "
                                "ORDER BY orden").fetchall()
            nulas = con.execute("SELECT COUNT(*) FROM paradas WHERE viaje_id = 'segundo-viaje' AND branches_from IS NOT NULL").fetchone()
            con.close()
        self.assertEqual(filas, [(1, None), (2, 1), (3, 1), (4, 1), (5, 1)])
        self.assertEqual(nulas, (0,))

    def test_pass_by_reaches_data_json_and_sqlite_only_where_the_ship_goes_by(self):
        import sqlite3
        con = [(v["id"], p["orden"], p["pass_by"]) for v in self.salida()["viajes"] for p in v["paradas"] if "pass_by" in p]
        self.assertEqual(con, [("viaje-a-roma", 5, True), ("viaje-a-roma", 7, True)])
        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d) / "atlas.sqlite"
            build.escribir_sqlite(self.salida(), ruta)
            con = sqlite3.connect(ruta)
            filas = con.execute("SELECT viaje_id, orden, pass_by FROM paradas WHERE pass_by IS NOT NULL ORDER BY orden").fetchall()
            con.close()
        self.assertEqual(filas, [("viaje-a-roma", 5, 1), ("viaje-a-roma", 7, 1)])

    def test_a_pass_by_stop_never_yields_presence(self):
        s = self.salida()
        pasa = {p["lugar"]: (v, p) for v in s["viajes"] for p in v["paradas"] if p.get("pass_by")}
        self.assertEqual(sorted(pasa), ["cauda", "salmone"])
        papeles = [(e["id"], quien) for e in s["eventos"] for quien, r in (e.get("roles") or {}).items() if r.get("place") in pasa]
        lazos = [(p["id"], r["tipo"]) for p in s["personas"].values() for r in p.get("relaciones") or [] if r.get("lugar") in pasa]
        self.assertEqual((papeles, lazos), ([], []), "nobody is born, lives, speaks or dies there")
        viajes = (HERE.parent / "docs/investigacion/registro/viajes.md").read_text(encoding="utf-8")
        for n, lugar in ((5, "Salmone"), (7, "Cauda")):
            self.assertIn(f"| Viaje a Roma, de paso {n}: **{lugar}**", viajes)
            self.assertNotIn(f"parada {n}: **{lugar}**", viajes)

    _salida = None

    @classmethod
    def salida(cls):
        if cls._salida is None:
            datos, _ = build.cargar(HERE.parent / "data")
            cls._salida = build.componer(datos, "2026-10-02")[0]
        return cls._salida


class Formas(unittest.TestCase):
    """build.py añade a cada forma su contorno y su caja, que el sitio dibuja y encuadra sin hacer cuentas."""

    def test_contorno_y_caja_de_un_lugar_y_de_un_candidato(self):
        elipse = {"type": "ellipse", "radii_km": [40, 10], "bearing": 0}
        poligono = {"type": "polygon", "vertices": [[30.9, 33.9], [31.1, 33.9], "b"]}
        lugares = [{"id": "a", "lat": 32.0, "lon": 35.0, "shape": elipse,
                    "candidatos": [{"geometria": {"lat": 31.0, "lon": 34.0}, "shape": poligono}]}]
        build.compile_shapes(lugares, {"places": [{"id": "b", "lat": 31.0, "lon": 34.2, "precision": "point"}]})
        self.assertEqual(len(elipse["ring"]), 73)
        self.assertEqual(elipse["ring"][0], elipse["ring"][-1])
        (o, s_), (e, n) = elipse["bbox"]
        # 80 km de norte a sur y 20 de este a oeste: 0,72 grados de latitud y 0,21 de longitud a 32 N.
        self.assertAlmostEqual(n - s_, 80 / 111.2, places=2)
        self.assertAlmostEqual(e - o, 20 / (111.2 * 0.848), places=2)
        self.assertEqual(poligono["ring"], [[33.9, 30.9], [33.9, 31.1], [34.2, 31.0], [33.9, 30.9]])
        self.assertEqual(poligono["bbox"], [[33.9, 30.9], [34.2, 31.1]])


    def test_el_rumbo_gira_la_elipse(self):
        # Rumbo 90: el eje largo va de oeste a este, así que la caja es más ancha que alta (en km).
        elipse = {"type": "ellipse", "radii_km": [40, 10], "bearing": 90}
        build.compile_shapes([{"id": "a", "lat": 32.0, "lon": 35.0, "shape": elipse}], {"places": []})
        (o, s_), (e, n) = elipse["bbox"]
        self.assertAlmostEqual((e - o) * 111.2 * 0.848, 80, delta=1)
        self.assertAlmostEqual((n - s_) * 111.2, 20, delta=1)

    def test_contorno_de_una_caja(self):
        caja = {"type": "box", "bounds": {"south": 31.9, "west": 34.9, "north": 32.1, "east": 35.2}}
        build.compile_shapes([{"id": "a", "lat": 32.0, "lon": 35.0, "shape": caja}], {"places": []})
        self.assertEqual(caja["ring"], [[34.9, 31.9], [35.2, 31.9], [35.2, 32.1], [34.9, 32.1], [34.9, 31.9]])
        self.assertEqual(caja["bbox"], [[34.9, 31.9], [35.2, 32.1]])


LLANO = """id: llano
name: Llano
names:
- name: Llano
type: plain
lat: 32.0
lon: 35.0
precision: zone
coord_source: openbible:a1
coord_url: https://www.openbible.info/geo/ancient/a1/x
shape:
  type: box
  bounds: {south: 31.9, west: 34.9, north: 32.1, east: 35.2}
  note: Caja de prueba.
  sources: [it-prueba]
  reason: Prueba.
  checked_on: '2026-10-02'
  status: verified
summary: Prueba.
reason: Prueba.
sources: [it-prueba]
links: []
checked_on: '2026-10-02'
status: pending
"""


class FormasEnLaSalida(unittest.TestCase):
    """La forma llega a la base SQLite (columna forma) y al registro (sección «Formas de las zonas»)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        d = self.dir / "data"
        (d / "places").mkdir(parents=True)
        (d / "sources").mkdir()
        (d / "books.yaml").write_text(BOOKS, encoding="utf-8")
        (d / "sources" / "prueba.yaml").write_text(SOURCES, encoding="utf-8")
        shutil.copy(HERE.parent / "data" / "vocabulary.yaml", d / "vocabulary.yaml")
        (d / "places" / "llano.yaml").write_text(LLANO, encoding="utf-8")
        self.datos, _ = build.cargar(d)
        self.salida, self.legado, errores = build.componer(self.datos, "2026-10-02")
        self.assertEqual(errores, [])

    def tearDown(self):
        self.tmp.cleanup()

    def test_columna_forma_en_sqlite(self):
        import json
        import sqlite3
        ruta = self.dir / "x.sqlite"
        build.escribir_sqlite(self.salida, ruta)
        con = sqlite3.connect(ruta)
        try:
            (forma,), = con.execute("SELECT forma FROM lugares WHERE id = 'llano'").fetchall()
        finally:
            con.close()
        self.assertEqual(json.loads(forma)["bbox"], [[34.9, 31.9], [35.2, 32.1]])

    def test_seccion_del_registro(self):
        build.escribir_registro(self.salida, self.legado, self.datos, self.dir / "registro")
        texto = (self.dir / "registro" / "lugares.md").read_text(encoding="utf-8")
        self.assertIn("Formas de las zonas", texto)
        self.assertIn("**Llano**: caja. Caja de prueba.", texto)


class CapaIngles(unittest.TestCase):
    """site/data.en.json (docs/ideas/ingles.md): los textos en inglés con las claves y la forma de data.json, y
    data.json sin un solo bloque de idioma."""

    @classmethod
    def setUpClass(cls):
        datos, _ = build.cargar(HERE.parent / "data")
        cls.datos = datos
        cls.salida, cls.legado, cls.errores = build.componer(datos, "2026-10-03")
        cls.capa = build.capas_idioma(datos)["en"]

    def con_marca(self, salida):
        """Lo que el sitio marca: `estado` distinto de «verificado» en el objeto de la ficha."""
        out = {f"{sel}:{o['id']}" for tipo, sel in build.ABRE.items() if tipo != "recorridos"
               for o in (salida[tipo].values() if isinstance(salida[tipo], dict) else salida[tipo]) if o["estado"] != "verificado"}
        out |= {f"libro:{l['slug']}" for l in salida["libros"] if l.get("estado") != "verificado"
                and any(l.get(k) is not None for k in ("escritor", "lugar", "fecha", "abarca"))}
        return out | {f"parada:{v['id']}/{p['orden']}" for v in salida["viajes"] for p in v.get("paradas") or [] if p["estado"] != "verificado"}

    def test_la_pagina_de_lo_pendiente_empieza_por_lo_que_es_y_acaba_en_la_nota_para_quien_edita(self):
        textos = build.registros(self.salida, self.legado, self.datos)
        nota = "> Este fichero lo genera `scripts/build.py`"
        pagina = textos["pendientes"]
        self.assertTrue(pagina.split("# Pendiente de verificar\n\n")[1].startswith("Lo que lleva la marca"))
        self.assertEqual(pagina.count(nota), 1)
        self.assertGreater(pagina.index(nota), pagina.rindex("\n| "))
        # Las demás páginas del registro siguen con la nota arriba.
        for nombre in set(textos) - {"pendientes", "index"}:
            self.assertLess(textos[nombre].index(nota), textos[nombre].index("\n| "), nombre)

    def test_el_registro_separa_lo_que_lleva_la_marca_de_lo_que_no(self):
        import copy
        import re
        salida = copy.deepcopy(self.salida)
        ultima = "## Lo que no lleva la marca\n"
        enlaces = lambda t: re.findall(r"^\| .*?\[\*\*.+?\*\*\]\(https://biblical-atlas\.geiser\.cloud/#sel=([^)]+)\)", t, re.M)

        def comprobar():
            textos = build.registros(salida, self.legado, self.datos)
            marcadas, sin_marca = textos["pendientes"].split(ultima)
            self.assertEqual(sorted(enlaces(marcadas)), sorted(self.con_marca(salida)))
            # Entre las dos partes está cada fila pendiente de los demás registros, y solo una vez.
            filas = lambda t: [re.sub(r"\[(\*\*.+?\*\*)\]\(https://biblical-atlas[^)]+\)", r"\1", f, count=1)
                               for f in t.splitlines() if f.endswith("| pendiente |")]
            demas = [f for n, t in textos.items() if n != "pendientes" for f in filas(t)]
            self.assertEqual(sorted(filas(textos["pendientes"])), sorted(demas))
            # Solo quedan sin enlace las filas de lo que no tiene ficha, y entonces la página lo dice.
            sin_ficha = [f for f in filas(sin_marca) if re.search(r"/data/(calendar|weekly-reading)\.yaml\)", f)]
            self.assertEqual(len(enlaces(sin_marca)), len(filas(sin_marca)) - len(sin_ficha))
            self.assertEqual("Un nombre sin enlace no tiene ficha" in sin_marca, bool(sin_ficha))
            self.assertIn(f"[Pendiente de verificar](pendientes.md) | {len(filas(marcadas))} con la marca y {len(filas(sin_marca))} sin ella |", textos["index"])
            return enlaces(marcadas), enlaces(sin_marca)

        antes, sin_marca = comprobar()
        self.assertTrue(antes and sin_marca)
        # Un cambio de estado en los datos cambia la lista: un lugar y una parada entran, y una relación solo al final.
        salida["lugares"]["filipos"]["estado"] = "pendiente"
        viaje = next(v for v in salida["viajes"] if v["id"] == "primer-viaje")
        viaje["paradas"][0]["estado"] = "pendiente"
        next(r for r in salida["personas"]["pablo"]["relaciones"] if r["estado"] == "verificado")["estado"] = "pendiente"
        # Un libro pendiente entra; otro sin ningún hecho no tiene marca en su ficha; un mes no tiene ficha.
        libros = {l["slug"]: l for l in salida["libros"]}
        libros["genesis"]["estado"] = libros["exodo"]["estado"] = "pendiente"
        libros["exodo"].update(dict.fromkeys(("escritor", "lugar", "fecha", "abarca")))
        next(m for m in salida["calendario"]["meses"] if m["id"] == "nisan")["estado"] = "pendiente"
        despues, al_final = comprobar()
        self.assertLessEqual({"lugar:filipos", "libro:genesis", f"parada:primer-viaje/{viaje['paradas'][0]['orden']}"}, set(despues))
        self.assertNotIn("libro:exodo", despues)
        self.assertEqual(sorted(al_final), sorted([*sin_marca, "persona:pablo"]))

    def test_data_json_sigue_en_espanol(self):
        self.assertEqual(self.errores, [])
        self.assertNotIn('"en":', json.dumps(self.salida, ensure_ascii=False))
        self.assertEqual(self.salida["lugares"]["filipos"]["nombre"], "Filipos")

    def test_la_capa_tiene_la_forma_de_data_json(self):
        f = self.capa["lugares"]["filipos"]
        self.assertEqual(f["nombre"], "Philippi")
        self.assertEqual(f["nombres"], [{"nombre": "Philippi"}])
        self.assertEqual([e["url"] for e in f["enlaces"]],
                         ["https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Philippi/",
                          "https://www.jw.org/en/library/bible/study-bible/books/acts/16/"])
        self.assertNotIn("estado", f)   # el sello de la traducción no va al sitio
        # Las relaciones de la capa van una a una con las de data.json (sin las de holds_office).
        self.assertEqual(len(self.capa["personas"]["lidia"]["relaciones"]), len(self.salida["personas"]["lidia"]["relaciones"]))
        e = self.capa["eventos"]["lidia-se-bautiza"]
        self.assertEqual(e["fecha"], {"texto": "c. 50 C.E."})   # la fecha simple se escribe sola
        self.assertEqual(e["buscar"], "Lydia Philippi")

    def test_fuentes_y_libros(self):
        F = self.capa["fuentes"]
        self.assertEqual(F["it-lidia"]["url"], "https://www.jw.org/en/library/books/Insight-on-the-Scriptures/Lydia/")
        self.assertEqual(F["hechos-16"]["titulo"], "Acts 16")          # capítulo implícito
        self.assertEqual(F["hch-16"]["url"], "https://www.jw.org/en/library/bible/study-bible/books/acts/16/")
        self.assertNotIn("openbible-geo", F)                           # no cambia con el idioma
        self.assertNotIn("mateo-1", F)                                 # su libro aún no tiene el inglés
        self.assertEqual(self.capa["libros"]["hechos"]["abr"], "Ac")

    def test_los_cargos_llevan_su_ingles(self):
        # Una relación holds_office no va en `relaciones` sino en `offices`: su inglés va ahí, en el mismo orden.
        import copy
        datos = copy.deepcopy(self.datos)
        lidia = next(p for p in datos["people"] if p["id"] == "lidia")
        lidia["relations"].append({"type": "holds_office", "office": "rey", "sources": ["it-lidia"],
                                   "reason": "Razón del cargo.", "en": {"reason": "Reason for the office."},
                                   "date": {"from": 49, "to": 49, "text": "c. 50 e.c."}})
        salida, _, _ = build.componer(datos, "2026-10-03")
        capa = build.capas_idioma(datos)["en"]
        self.assertEqual(len(capa["personas"]["lidia"]["offices"]), len(salida["personas"]["lidia"]["offices"]))
        self.assertEqual(capa["personas"]["lidia"]["offices"][-1], {"reason": "Reason for the office.", "date": {"texto": "c. 50 C.E."}})
        self.assertNotIn("offices", self.capa["personas"]["lidia"])   # sin cargos, nada que añadir

    def test_layer_y_strip(self):
        import languages
        o = {"name": "A", "en": {"name": "B", "checked_on": "2026-10-03"}, "names": [{"name": "A"}, {"name": "C", "en": {"name": "D"}}],
             "date": {"from": -606, "to": -606, "text": "607 a.e.c."}}
        self.assertEqual(languages.layer(o, "en"), {"name": "B", "names": [None, {"name": "D"}], "date": {"text": "607 B.C.E."}})
        self.assertNotIn('"en"', json.dumps(languages.strip(o)))


class ExpandReferences(unittest.TestCase):
    TITLES = {
        "david-se-refugia-con-akis": "David se refugia con Akís en Gat",
        "pablo-apela-a-cesar": "«¡Apelo a César!»",
        "cristianos-en-antioquia": "Bernabé trae a Saulo a Antioquía, donde nace el nombre «cristianos»",
        "guezer": "Guézer",
    }

    def test_expands_entity_ids_and_quotes_cleanly(self):
        out = build.expand_references(
            "Suceso ancla: david-se-refugia-con-akis. Suceso pablo-apela-a-cesar y cristianos-en-antioquia.",
            self.TITLES,
        )
        self.assertEqual(
            out,
            "Enlaza con «David se refugia con Akís en Gat». Suceso «¡Apelo a César!» y «Bernabé trae a Saulo a Antioquía, donde nace el nombre “cristianos”».",
        )

    def test_strips_order_clauses_and_openbible_hashes(self):
        out = build.expand_references(
            "Orden 5020 en genesis, nuestro: antes de david-se-refugia-con-akis (5021).",
            self.TITLES,
        )
        self.assertEqual(out, "Antes de «David se refugia con Akís en Gat».")
        out2 = build.expand_references(
            "Centro en el punto de la ficha guezer (Tel Gezer, OpenBible aed6538); radio nuestro.",
            self.TITLES,
        )
        self.assertEqual(out2, "Centro en el punto de la ficha «Guézer» (Tel Gezer, OpenBible); radio nuestro.")

    def test_expands_publication_codes_without_nested_parens(self):
        out = build.expand_references(
            "El estudio 3 y las tablas A7-G, A7-H y B12-A; el libro jy (cap. 40) y B15 «El calendario hebreo».",
            self.TITLES,
        )
        self.assertEqual(
            out,
            "El estudio 3 de «Toda Escritura» y las tablas A7-G, A7-H «La vida de Jesús» y B12-A «La última semana de Jesús»; el libro «Jesús» (cap. 40) y B15 «El calendario hebreo».",
        )
        self.assertNotIn("((", out)
        self.assertNotIn("))", out)

    def test_study_and_codes_read_well_inside_a_sentence(self):
        for raw, want in (
            ("El cuadro del estudio 3 pone el pacto.", "El cuadro del estudio 3 de «Toda Escritura» pone el pacto."),
            ("«Toda Escritura», estudio 3, párr. 13.", "«Toda Escritura», estudio 3, párr. 13."),
            ("La tabla A7-E da el mes (B3).", "La tabla A7-E «La vida de Jesús» da el mes (B3 «El éxodo de Egipto»)."),
        ):
            self.assertEqual(build.expand_references(raw, self.TITLES), want)

    def test_every_form_of_the_order_clause_goes_and_years_stay(self):
        for raw, want in (
            ("Acabado en 455. Orden 113015.", "Acabado en 455."),
            ("Tras el muro. Orden 106015, tras Ne 6:1-14.", "Tras el muro. Tras Ne 6:1-14."),
            ("En Babilonia. Orden 113006 en la serie de Nehemías.", "En Babilonia."),
            ("Orden 2980 de hechos, nuestro, tras 2 Timoteo (c. 65).", "Tras 2 Timoteo (c. 65)."),
            ("Orden 2960 de hechos, nuestro: antes de 1 Juan (2980, c. 98).", "Antes de 1 Juan (c. 98)."),
            ("Orden 2844, deducción nuestra: tras las cartas (2840).", "Tras las cartas."),
            ("Orden 64, tras pablo-apela-a-cesar por el id.", "Tras «¡Apelo a César!»."),
            ("Orden 12001 de la serie apocalipsis, elegido por nosotros: capítulo por mil más el primer versículo, como en "
             "Daniel. Las visiones no van en orden (cap. 3).", "Las visiones no van en orden (cap. 3)."),
        ):
            with self.subTest(raw=raw):
                self.assertEqual(build.expand_references(raw, self.TITLES), want)

    def test_order_numbers_inside_a_change_go_and_series_names_its_book(self):
        for raw, want in (
            ("Sale de la serie jeremias (orden 16001): el libro va por temas.", "Sale de la serie de Jeremías: el libro va por temas."),
            ("Sale de la serie jeremias (orden 47001, tras pablo-apela-a-cesar): no nombra rey.",
             "Sale de la serie de Jeremías (tras «¡Apelo a César!»): no nombra rey."),
            ("El orden del relato pasa de 22001 a 122001: la serie sigue las fechas.", "Cambia el orden del relato: la serie sigue las fechas."),
            ("Pasa a la serie de 2 Reyes, con el orden 20011, para seguir a 2Re 19.", "Pasa a la serie de 2 Reyes, para seguir a 2Re 19."),
            ("Pasa de la serie 2-corintios a la serie hechos.", "Pasa de la serie de 2 Corintios a la serie de Hechos."),
            ("Serie nehemias: los capítulos 1 a 7 van en orden.", "Serie de Nehemías: los capítulos 1 a 7 van en orden."),
            ("Pasa de la serie jueces a jueces-apendice. Va aparte.",
             "Pasa de la serie de Jueces a la de los capítulos finales de ese libro. Va aparte."),
            # Los años entre paréntesis y la palabra «orden» corriente no cambian.
            ("El orden de los sucesos es dudoso (1070). La serie sigue a Jeremías.",
             "El orden de los sucesos es dudoso (1070). La serie sigue a Jeremías."),
        ):
            with self.subTest(raw=raw):
                self.assertEqual(build.expand_references(raw, self.TITLES), want)
        self.assertTrue(build.check_published_text({"eventos": [{"id": "e1", "titulo": "T", "historial": [{"cambio": "orden 125 pasa a 130."}]}]}))

    def test_ficha_para_is_a_preposition_not_the_place(self):
        titles = {"para": "Pará", "libia": "Libia"}
        self.assertEqual(build.expand_references("No hay ficha para esa región; el punto es el de la ficha libia.", titles),
                         "No hay ficha para esa región; el punto es el de la ficha «Libia».")

    def test_mistyped_single_hyphen_id_stops_build(self):
        titles = {"monte-moria": "Monte Moria"}
        with self.assertRaises(ValueError):
            build.expand_references("La puerta va en monte-moira.", titles)
        for words in ("sur-sureste", "marzo-abril", "ciudad-estado", "lucas-24"):
            self.assertEqual(build.expand_references(words, titles), words)

    def test_leaves_lookalike_spanish_words_and_urls_untouched(self):
        s = "Su ruta de 7 km acababa si decían sh en Maher-salal-has-baz (https://www.jw.org/es/a-b-c/)."
        self.assertEqual(build.expand_references(s, self.TITLES), s)

    def test_ids_that_start_with_a_number_are_expanded(self):
        titles = {"1-corintios": "1 Corintios", "1-reyes": "1 Reyes"}
        self.assertEqual(build.expand_references("Ver 1-corintios.", titles), "Ver «1 Corintios».")
        self.assertTrue(build.check_published_text({"cartas": [{"id": "1-corintios", "libro": "1 Corintios", "nota": "Ver 1-corintios."}]}))
        for words in ("1Co 16:5-9; 49-52 e.c.", "Acabó en 537-c."):
            self.assertEqual(build.expand_references(words, titles), words)

    def test_hash_inside_a_link_stays(self):
        for raw, want in (
            ("Ver https://www.openbible.info/geo/ancient/a7a59b4/brook-of-egypt y la ficha a7a59b4.",
             "Ver https://www.openbible.info/geo/ancient/a7a59b4/brook-of-egypt y la ficha."),
            ("El punto (a7a59b4, https://www.openbible.info/geo/ancient/a7a59b4/x) es aproximado.", "El punto es aproximado."),
        ):
            self.assertEqual(build.expand_references(raw, self.TITLES), want)

    def test_quiz_options_match_the_answer_after_expanding(self):
        q = {"pregunta": "¿Qué lámina?", "opciones": ["B3", "B4"], "respuesta": "B3"}
        raw = {"recorridos": [{"id": "r", "titulo": "R", "preguntas": [q]}]}
        self.assertEqual(build.expand_output(raw), [])
        self.assertEqual(q["opciones"], ["B3 «El éxodo de Egipto»", "B4 «La conquista de la Tierra Prometida»"])
        self.assertIn(q["respuesta"], q["opciones"])

    def test_a_king_and_his_reign_share_an_id_but_not_a_name(self):
        raw = {"personas": {"abias-de-juda": {"nombre": "Abías"}, "jotan": {"nombre": "Jotán"}},
               "periodos": [{"id": "abias-de-juda", "nombre": "Reinado de Abías"}, {"id": "jotan", "nombre": "Reinado de Jotán"},
                            {"id": "exilio-largo", "nombre": "El exilio"}],
               "eventos": [{"id": "e", "titulo": "T", "razon": t} for t in (
                   "Sale abias-de-juda.", "Fecha: periodo abias-de-juda.", "Los periodos abias-de-juda y jotan.", "Durante exilio-largo.",
                   "En ese periodo jotan reina.")]}
        self.assertEqual(build.expand_output(raw), [])
        self.assertEqual([e["razon"] for e in raw["eventos"]], [
            "Sale «Abías».", "Fecha: periodo «Reinado de Abías».", "Los periodos «Reinado de Abías» y «Reinado de Jotán».",
            "Durante «El exilio».", "En ese periodo «Reinado de Jotán» reina."])

    def test_conjunction_agrees_with_the_title(self):
        titles = {"hijo-del-funcionario": "Cura desde Caná", "cura-en-cana": "Isaías en Nazaret", "monte-hierro": "Hierro"}
        for raw, want in (
            ("Sicar e hijo-del-funcionario.", "Sicar y «Cura desde Caná»."),
            ("Sicar y cura-en-cana.", "Sicar e «Isaías en Nazaret»."),
            ("Sicar y monte-hierro.", "Sicar y «Hierro»."),
        ):
            self.assertEqual(build.expand_references(raw, titles), want)

    def test_unknown_id_or_code_stops_build(self):
        with self.assertRaises(ValueError):
            build.expand_references("Suceso ancla: suceso-que-no-existe", self.TITLES)
        with self.assertRaises(ValueError):
            build.expand_references("Ver tabla A99.", self.TITLES)
        with self.assertRaises(ValueError):
            build.expand_references("Ver estudio 99.", self.TITLES)

    def test_check_published_text_catches_unexpanded_and_passes_expanded(self):
        raw = {"eventos": [{"id": "e1", "titulo": "T", "razon": "Ver A7-G y estudio 3."}], "lugares": {}, "personas": {}, "fuentes": {}}
        self.assertTrue(build.check_published_text(raw))
        self.assertEqual(build.expand_output(raw), [])
        self.assertEqual(build.check_published_text(raw), [])


if __name__ == "__main__":
    unittest.main(verbosity=1)
