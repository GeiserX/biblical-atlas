#!/usr/bin/env python3
"""Pruebas de scripts/validate.py. Uso: python3 scripts/test_validate.py

Leen data/books.yaml de verdad y no escriben nada."""
import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import validate  # noqa: E402

LIBROS = yaml.safe_load((HERE.parent / "data" / "books.yaml").read_text(encoding="utf-8"))["books"]


def errores(pasaje):
    out = []
    validate.check_passages({"passages": [pasaje]}, "suceso", out.append, LIBROS)
    return out


class Pasajes(unittest.TestCase):
    def test_formas_validas(self):
        for pasaje in ["Mal 3:18", "Rut 1:1-5", "1Sa 15:32, 33", "Mt 26:30, 36-56", "Hch 17:14; 18:5",
                       "Joe 1:1-3:21", "Hch 21:40–22:21", "Abd 11-14", "Sl 34", "Dt 9:12-14, 19, 20, 26-29"]:
            with self.subTest(pasaje=pasaje):
                self.assertEqual(errores(pasaje), [])

    def test_versiculo_de_mas_sigue_siendo_error(self):
        self.assertEqual(len(errores("Mal 3:19")), 1)

    def test_gramatica_rota_es_un_error_y_no_rompe(self):
        for pasaje in ["Mal 3:1:2", "Mal 3:1-2-19", "Mal 3:1,,2", "Mal 3:1;", "Mal 3:1-", "Mal 3:1--2", "Mal 3:1, 2:"]:
            with self.subTest(pasaje=pasaje):
                e = errores(pasaje)
                self.assertEqual(len(e), 1, e)
                self.assertIn("no es un tramo", e[0])


def errores_perspicacia(links, clave="1200000129"):
    out = []
    validate.validar_claves_perspicacia({"people": [{"_fichero": "data/people/x.yaml", "perspicacia": clave,
                                                     "links": links, "sources": []}], "sources": {}}, out.append)
    return out


class ClavePerspicacia(unittest.TestCase):
    JW = "https://www.jw.org/es/biblioteca/libros/Perspicacia-para-comprender-las-Escrituras/%C3%81gabo/"

    def test_wol_con_el_documento(self):
        self.assertEqual(errores_perspicacia([{"type": "perspicacia", "url": "https://wol.jw.org/es/wol/d/r4/lp-s/1200000129"}]), [])

    def test_wol_con_otro_documento_es_error(self):
        self.assertEqual(len(errores_perspicacia([{"type": "perspicacia", "url": "https://wol.jw.org/es/wol/d/r4/lp-s/1200000130"}])), 1)

    def test_articulo_de_perspicacia_en_jw_org(self):
        self.assertEqual(errores_perspicacia([{"type": "perspicacia", "url": self.JW}]), [])

    def test_jw_org_que_no_es_perspicacia_es_error(self):
        otra = "https://www.jw.org/es/biblioteca/libros/jesus/ministerio-en-galilea/vision-transfiguracion/"
        self.assertEqual(len(errores_perspicacia([{"type": "perspicacia", "url": otra}])), 1)
        self.assertEqual(len(errores_perspicacia([{"type": "bible", "url": self.JW}])), 1)


def errores_wol(fuente_url, link_url=None, excepciones=frozenset()):
    out = []
    persona = {"_fichero": "data/people/x.yaml", "links": [{"type": "perspicacia", "url": link_url}] if link_url else []}
    datos = {"sources": {"it-x": {"url": fuente_url}}, "people": [persona], "_origen_fuentes": {"it-x": "data/sources/x.yaml"}}
    validate.validar_wol(datos, out.append, set(excepciones))
    return out


class SinWol(unittest.TestCase):
    WOL = "https://wol.jw.org/es/wol/d/r4/lp-s/1200000129"
    JW = "https://www.jw.org/es/biblioteca/libros/Perspicacia-para-comprender-las-Escrituras/%C3%81gabo/"

    def test_jw_org_vale(self):
        self.assertEqual(errores_wol(self.JW, self.JW), [])

    def test_wol_en_una_fuente_es_error(self):
        e = errores_wol(self.WOL)
        self.assertEqual(len(e), 1, e)
        self.assertIn("data/sources/x.yaml", e[0])

    def test_wol_en_un_enlace_es_error(self):
        e = errores_wol(self.JW, "https://wol.jw.org/es/wol/b/r4/lp-s/nwtsty/44/16")
        self.assertEqual(len(e), 1, e)
        self.assertIn("data/people/x.yaml", e[0])

    def test_una_excepcion_vale(self):
        self.assertEqual(errores_wol(self.WOL, excepciones={self.WOL}), [])

    def test_las_excepciones_del_repositorio_son_url_de_wol_con_su_porque(self):
        lista = yaml.safe_load(validate.EXCEPCIONES_WOL.read_text(encoding="utf-8"))
        self.assertTrue(lista)
        for url, e in lista.items():
            with self.subTest(url=url):
                self.assertTrue(url.startswith("https://wol.jw.org/"))
                self.assertTrue(e.get("source") and e.get("reason"))


def persona(pid, nombre, distinct_from=None, same_as=None, otros=()):
    o = {"id": pid, "_fichero": f"data/people/{pid}.yaml", "name": nombre,
         "names": [{"name": nombre}] + [{"name": n} for n in otros]}
    if distinct_from is not None:
        o["distinct_from"] = distinct_from
    if same_as:
        o["relations"] = [{"type": "same_as", "person": same_as}]
    return o


def errores_homonimos(*personas, excepciones=()):
    out = []
    validate.validar_homonimos({"people": list(personas)}, out.append, list(excepciones))
    return out


def excepcion(a, b, nombre="Boanerges", porque="Sobrenombre que comparten."):
    return {"people": [a, b], "name": nombre, "reason": porque}


class Homonimos(unittest.TestCase):
    def test_marcados_en_las_dos_fichas_vale(self):
        self.assertEqual(errores_homonimos(persona("uz-a", "Uz", ["uz-b"]), persona("uz-b", "Uz", ["uz-a"])), [])

    def test_same_as_vale(self):
        self.assertEqual(errores_homonimos(persona("hur-a", "Hur", same_as="hur-b"), persona("hur-b", "Hur")), [])

    def test_nombre_compartido_sin_marcar_es_error(self):
        e = errores_homonimos(persona("uz-a", "Uz"), persona("uz-b", "Uz"))
        self.assertEqual(len(e), 1, e)
        self.assertIn("comparte el nombre «Uz» con uz-b", e[0])

    def test_tambien_cuenta_un_nombre_de_names(self):
        e = errores_homonimos(persona("bernabe", "Bernabé", otros=["José"]), persona("jose", "José"))
        self.assertEqual(len(e), 1, e)

    def test_nombre_con_otra_tilde_no_es_homonimo(self):
        self.assertEqual(errores_homonimos(persona("ana", "Ana"), persona("ana-b", "Aná")), [])

    def test_una_sola_direccion_es_error(self):
        e = errores_homonimos(persona("uz-a", "Uz", ["uz-b"]), persona("uz-b", "Uz"))
        self.assertEqual(len(e), 1, e)
        self.assertIn("uz-b no la nombra a ella", e[0])

    def test_distinct_from_y_same_as_en_el_mismo_par_es_error(self):
        e = errores_homonimos(persona("sostenes", "Sóstenes", ["sostenes-b"], same_as="sostenes-b"),
                              persona("sostenes-b", "Sóstenes", ["sostenes"]))
        self.assertEqual(len(e), 1, e)
        self.assertIn("a la vez en distinct_from y en un same_as", e[0])

    def test_una_excepcion_vale_y_caduca_si_ya_no_comparten_nombre(self):
        juan = persona("juan", "Juan", otros=["Boanerges"])
        self.assertEqual(errores_homonimos(juan, persona("santiago", "Santiago", otros=["Boanerges"]),
                                           excepciones=[excepcion("juan", "santiago")]), [])
        e = errores_homonimos(juan, persona("santiago", "Santiago"), excepciones=[excepcion("juan", "santiago")])
        self.assertEqual(len(e), 1, e)
        self.assertIn("la excepción sobra", e[0])

    def test_una_excepcion_solo_exime_su_nombre(self):
        juan = persona("juan", "Juan", otros=["Boanerges"])
        santiago = persona("santiago", "Santiago", otros=["Boanerges", "Juan"])
        e = errores_homonimos(juan, santiago, excepciones=[excepcion("juan", "santiago")])
        self.assertEqual(len(e), 1, e)
        self.assertIn("comparte el nombre «Juan» con santiago", e[0])

    def test_una_excepcion_con_un_id_que_no_existe_es_error(self):
        e = errores_homonimos(persona("juan", "Juan"), excepciones=[excepcion("juan", "nadie")])
        self.assertEqual(len(e), 1, e)
        self.assertIn("ids de personas que existen", e[0])

    def test_una_excepcion_que_no_es_un_par_de_ids_es_error_y_no_rompe(self):
        for gente in [[["juan"], "santiago"], ["juan"], ["juan", "juan"], "juan", None]:
            with self.subTest(gente=gente):
                e = errores_homonimos(persona("juan", "Juan"), persona("santiago", "Santiago"),
                                      excepciones=[{"people": gente, "name": "Juan", "reason": "x"}])
                self.assertEqual(len(e), 1, e)
                self.assertIn("par de dos ids distintos", e[0])

    def test_una_excepcion_sin_reason_es_error(self):
        juan = persona("juan", "Juan", otros=["Boanerges"])
        santiago = persona("santiago", "Santiago", otros=["Boanerges"])
        e = errores_homonimos(juan, santiago, excepciones=[excepcion("juan", "santiago", porque="")])
        self.assertEqual(len(e), 1, e)
        self.assertIn("falta reason", e[0])

    def test_una_excepcion_de_un_par_ya_marcado_sobra(self):
        for a, b in [(persona("uz-a", "Uz", ["uz-b"]), persona("uz-b", "Uz", ["uz-a"])),
                     (persona("uz-a", "Uz", same_as="uz-b"), persona("uz-b", "Uz"))]:
            with self.subTest(a=a):
                e = errores_homonimos(a, b, excepciones=[excepcion("uz-a", "uz-b", nombre="Uz")])
                self.assertEqual(len(e), 1, e)
                self.assertIn("ya llevan distinct_from o same_as", e[0])

    def test_una_lista_de_excepciones_que_no_es_lista_es_error(self):
        out = []
        validate.validar_homonimos({"people": [persona("juan", "Juan")]}, out.append, {"juan": "santiago"})
        self.assertEqual(len(out), 1, out)
        self.assertIn("debe ser una lista", out[0])

    def test_distinct_from_que_se_nombra_a_si_misma_es_error(self):
        e = errores_homonimos(persona("lucas", "Lucas", ["lucas"]))
        self.assertEqual(len(e), 1, e)
        self.assertIn("se nombra a sí misma", e[0])

    def test_cuenta_el_nombre_de_name_aunque_no_vaya_en_names(self):
        maria = {"id": "maria-a", "_fichero": "data/people/maria-a.yaml", "name": "María",
                 "names": [{"name": "María de Betania"}]}
        e = errores_homonimos(maria, persona("maria-b", "María"))
        self.assertEqual(len(e), 1, e)
        self.assertIn("comparte el nombre «María» con maria-b", e[0])

    def test_las_excepciones_del_repositorio_son_pares_con_su_porque(self):
        lista = yaml.safe_load(validate.EXCEPCIONES_HOMONIMOS.read_text(encoding="utf-8"))
        self.assertTrue(lista)
        for e in lista:
            with self.subTest(e=e):
                self.assertEqual(len(set(e.get("people") or [])), 2)
                self.assertTrue(e.get("name") and e.get("reason"))

    def test_la_regla_corre_desde_validar(self):
        datos = validate.load(str(HERE.parent / "data"))
        for o in datos["people"]:
            if o["id"] in ("uz-hijo-de-disan", "uz-hijo-de-nacor"):
                o["distinct_from"] = [i for i in o["distinct_from"] if i not in ("uz-hijo-de-disan", "uz-hijo-de-nacor")]
        errores, _ = validate.validar(datos)
        self.assertEqual([e for e in errores if "comparte el nombre «Uz»" in e],
                         ["data/people/uz-hijo-de-disan.yaml: comparte el nombre «Uz» con uz-hijo-de-nacor y ninguna "
                          "de las dos nombra a la otra; van en distinct_from de las dos (con disambiguation) o en un "
                          "same_as si quizá son la misma persona"], errores)

    def test_distinct_from_sin_disambiguation_es_error(self):
        out = []
        validate.validar_persona({"distinct_from": ["uz-b"]}, "data/people/uz-a.yaml", out.append)
        self.assertEqual(len(out), 1, out)
        self.assertIn("le falta disambiguation", out[0])
        out = []
        validate.validar_persona({"distinct_from": ["uz-b"], "disambiguation": "Uz hijo de Aram."}, "x", out.append)
        self.assertEqual(out, [])


def errores_repite(viaje):
    out = []
    validate.validar_repite(viaje, "data/journeys/x.yaml", out.append)
    return out


class Repite(unittest.TestCase):
    def test_sin_repeats_o_cada_anio_vale(self):
        self.assertEqual(errores_repite({}), [])
        self.assertEqual(errores_repite({"repeats": "yearly"}), [])

    def test_otro_valor_es_error(self):
        for valor in ["monthly", "cada año", True, None, ["yearly"], {"yearly": True}]:
            with self.subTest(valor=valor):
                e = errores_repite({"repeats": valor})
                self.assertEqual(len(e), 1, e)
                self.assertIn("repeats", e[0])

    def test_los_viajes_de_cada_anio_lo_llevan(self):
        datos = HERE.parent / "data" / "journeys"
        con = sorted(f.stem for f in datos.glob("*.yaml")
                     if (yaml.safe_load(f.read_text(encoding="utf-8")) or {}).get("repeats") == "yearly")
        self.assertEqual(con, ["elcana-sube-a-silo", "pascua-de-jesus-a-los-12", "recorrido-de-samuel"])

    def test_validar_mira_repeats_en_cada_viaje(self):
        # Sobre los datos de verdad, con un valor que no vale puesto en memoria: el error sale de validar().
        datos = validate.load(HERE.parent / "data")
        viaje = next(v for v in datos["journeys"] if v["id"] == "recorrido-de-samuel")
        viaje["repeats"] = "monthly"
        errores, _ = validate.validar(datos)
        self.assertEqual([e for e in errores if "repeats debe" in e],
                         [f"{viaje['_fichero']}: repeats debe ser uno de ['yearly'], no 'monthly'"])


def errores_nombres(*nombres, tipo="places", name="Jope"):
    out = []
    validate.validar_nombres({"name": name, "names": list(nombres)}, tipo, "lugar", out.append)
    return out


class NombreDeHoy(unittest.TestCase):
    """`modern: true` marca el nombre que jw.org da hoy a un lugar. Cada prueba mira primero que la forma buena pasa."""
    HOY = {"name": "Yafo (Jaffa)", "modern": True}

    def test_un_nombre_de_hoy_vale(self):
        self.assertEqual(errores_nombres({"name": "Jope"}, self.HOY), [])

    def test_modern_solo_es_true(self):
        for valor in [False, "true", 1, None]:
            with self.subTest(valor=valor):
                e = errores_nombres({"name": "Jope"}, dict(self.HOY, modern=valor))
                self.assertEqual(e, [f"lugar: names[1].modern solo puede ser true, no {valor!r}"])

    def test_solo_en_un_lugar(self):
        self.assertEqual(errores_nombres({"name": "Pedro"}, tipo="people", name="Pedro"), [])
        e = errores_nombres({"name": "Pedro"}, {"name": "Simón", "modern": True}, tipo="people", name="Pedro")
        self.assertEqual(e, ["lugar: names[1].modern solo vale en un lugar"])

    def test_uno_como_mucho(self):
        e = errores_nombres({"name": "Jope"}, self.HOY, {"name": "Jaffa", "modern": True})
        self.assertEqual(e, ["lugar: 2 nombres llevan modern (names[1, 2]); un lugar lleva uno como mucho"])

    def test_sin_epoca(self):
        self.assertEqual(errores_nombres(self.HOY, {"name": "Jope", "from": -1000}), [])
        for k in ("from", "to"):
            with self.subTest(clave=k):
                e = errores_nombres({"name": "Jope"}, dict(self.HOY, **{k: 1950}))
                self.assertEqual(e, ["lugar: names[1] lleva modern y una época; el nombre de hoy no lleva from ni to"])

    def test_no_es_el_nombre_principal(self):
        e = errores_nombres({"name": "Jope", "modern": True})
        self.assertEqual(e, ["lugar: names[0].modern marca 'Jope', que es el nombre principal del lugar"])

    def test_validar_mira_modern_en_cada_lugar(self):
        # Sobre los datos de verdad: un segundo nombre de hoy en Jope sale como error de validar().
        datos = validate.load(HERE.parent / "data")
        jope = next(o for o in datos["places"] if o["id"] == "jope")
        self.assertEqual([n["name"] for n in jope["names"] if n.get("modern")], ["Yafo (Jaffa)"])
        jope["names"] = [dict(n, modern=True) if n["name"] == "Jope" else n for n in jope["names"]]
        errores, _ = validate.validar(datos)
        self.assertEqual(sorted(e for e in errores if "modern" in e),
                         [f"{jope['_fichero']}: 2 nombres llevan modern (names[0, 1]); un lugar lleva uno como mucho",
                          f"{jope['_fichero']}: names[0].modern marca 'Jope', que es el nombre principal del lugar"])


class OtrosNombres(unittest.TestCase):
    """`other_names`: las maneras en que la gente llama a un suceso, un lugar o un periodo; las usa la búsqueda."""
    def errores(self, valor, tipo="events", **campos):
        out = []
        validate.validar_otros_nombres({"title": "Israel sale de Egipto", "other_names": valor, **campos}, tipo, "ficha", out.append)
        return out

    def test_una_lista_de_textos_vale(self):
        for tipo in ("events", "periods", "tours", "places", "people"):
            with self.subTest(tipo=tipo):
                self.assertEqual(self.errores(["salida de Egipto", "éxodo"], tipo), [])

    def test_una_lista_vacia_o_un_texto_suelto_no_valen(self):
        for valor in ([], "éxodo", None, {"name": "éxodo"}):
            with self.subTest(valor=valor):
                self.assertEqual(self.errores(valor), ["ficha: other_names debe ser una lista con al menos un nombre"])

    def test_cada_nombre_es_un_texto(self):
        for valor in ("", "  ", 7, None):
            with self.subTest(valor=valor):
                self.assertEqual(self.errores(["éxodo", valor]), ["ficha: other_names[1] debe ser un texto que no esté vacío"])

    def test_ni_repetido_ni_el_nombre_principal(self):
        self.assertEqual(self.errores(["éxodo", "Éxodo"]), ["ficha: other_names[1] repite 'Éxodo'"])
        self.assertEqual(self.errores(["israel sale de Egipto"]),
                         ["ficha: other_names[0] repite 'israel sale de Egipto', que es el nombre principal"])

    def test_solo_en_los_tipos_que_mira_la_busqueda(self):
        self.assertEqual(self.errores(["éxodo"], "letters"), ["ficha: other_names no vale en letters"])

    def test_validar_mira_cada_ficha(self):
        datos = validate.load(HERE.parent / "data")
        o = datos["events"][0]
        o["other_names"] = []
        errores, _ = validate.validar(datos)
        self.assertIn(f"{o['_fichero']}: other_names debe ser una lista con al menos un nombre", errores)


LUGARES_PARTES = {"jerusalen": "Jerusalén", "estanque-de-siloam": "Estanque de Siloam", "betel": "Betel"}


def errores_partes(*partes, names=({"name": "Jerusalén"}, {"name": "Sion"}), **campos):
    o = {"id": "jerusalen", "name": "Jerusalén", "names": list(names), "parts": list(partes), **campos}
    out = []
    validate.validar_partes(o, "lugar", out.append, LUGARES_PARTES)
    return out


class PartesDeUnLugar(unittest.TestCase):
    """`parts`: los sitios con nombre dentro de un lugar o junto a él, que no son otro nombre del lugar entero. Cada
    prueba mira primero que la forma buena pasa."""
    OVEJAS = {"name": "Puerta de las Ovejas", "note": "Puerta del norte, junto al templo."}
    ARBOL = {"name": "Árbol grande", "near": True, "note": "Junto al lugar, fuera de él."}
    SILOAM = {"name": "Estanque de Siloam", "place": "estanque-de-siloam", "note": "Tiene su ficha."}

    def test_las_tres_formas_valen(self):
        self.assertEqual(errores_partes(self.OVEJAS, self.ARBOL, self.SILOAM), [])
        self.assertEqual(errores_partes(dict(self.OVEJAS, en={"name": "Sheep Gate", "note": "A gate."})), [])

    def test_name_y_note_son_obligatorios(self):
        for k in ("name", "note"):
            for vacio in (None, "", "  "):
                with self.subTest(clave=k, valor=vacio):
                    parte = dict(self.OVEJAS, **{k: vacio}) if vacio is not None else {
                        x: v for x, v in self.OVEJAS.items() if x != k}
                    self.assertEqual(errores_partes(parte), [f"lugar: parts[0] sin '{k}'"])

    def test_sin_epoca_ni_nombre_de_hoy(self):
        for k, v in (("from", -1000), ("to", 70), ("modern", True), ("lat", 31.7)):
            with self.subTest(clave=k):
                self.assertEqual(errores_partes(dict(self.OVEJAS, **{k: v})),
                                 [f"lugar: parts[0] lleva ['{k}']; una parte solo lleva name, note, near y place, "
                                  f"sin from, to ni modern"])

    def test_near_solo_es_true(self):
        for v in (False, "true", 1, None):
            with self.subTest(valor=v):
                self.assertEqual(errores_partes(dict(self.ARBOL, near=v)),
                                 [f"lugar: parts[0].near solo puede ser true, no {v!r}"])

    def test_place_es_un_lugar_que_existe_y_no_el_propio(self):
        self.assertEqual(errores_partes(dict(self.SILOAM, place="estanque-de-betzata")),
                         ["lugar: parts[0].place 'estanque-de-betzata' no existe en data/places/"])
        self.assertEqual(errores_partes(dict(self.SILOAM, place="jerusalen")),
                         ["lugar: parts[0].place es el propio lugar; place enlaza la ficha de otro lugar"])

    def test_una_parte_enlazada_se_llama_como_su_ficha(self):
        # La búsqueda no da fila a una parte con place: se encuentra por los nombres de la ficha que enlaza.
        out = []
        o = {"id": "jerusalen", "name": "Jerusalén", "names": [{"name": "Jerusalén"}],
             "parts": [dict(self.SILOAM, name="Siloam")]}
        validate.validar_partes(o, "lugar", out.append, LUGARES_PARTES, {"estanque-de-siloam": {"Siloam"}})
        self.assertEqual(out, [])
        self.assertEqual(errores_partes(dict(self.SILOAM, name="Piscina de Siloé")),
                         ["lugar: parts[0] 'Piscina de Siloé' enlaza estanque-de-siloam, que no se llama así; la búsqueda "
                          "no la encontraría. Usa su name o uno de sus names, o añade ese nombre a sus names"])

    def test_no_repite_un_nombre_del_lugar(self):
        for nombre in ("Jerusalén", "Sion"):
            with self.subTest(nombre=nombre):
                self.assertEqual(errores_partes(dict(self.OVEJAS, name=nombre)),
                                 [f"lugar: parts[0] '{nombre}' ya es un nombre del lugar (name o names); un nombre "
                                  f"del lugar entero va en names, no en parts"])

    def test_el_nombre_de_otro_lugar_va_con_place(self):
        self.assertEqual(errores_partes({k: v for k, v in self.SILOAM.items() if k != "place"}),
                         ["lugar: parts[0] 'Estanque de Siloam' se llama como el lugar estanque-de-siloam; enlázalo "
                          "con place: estanque-de-siloam o, si es otro sitio, dale un nombre distinto"])

    def test_dos_partes_no_comparten_nombre(self):
        self.assertEqual(errores_partes(self.OVEJAS, self.ARBOL, dict(self.OVEJAS, near=True)),
                         ["lugar: parts[2] repite el nombre 'Puerta de las Ovejas' de parts[0]"])

    def test_una_lista_no_vacia_de_objetos(self):
        for v in ([], {}, "Puerta de las Ovejas", None):
            with self.subTest(valor=v):
                out = []
                validate.validar_partes({"id": "jerusalen", "name": "Jerusalén", "names": [], "parts": v}, "lugar",
                                        out.append, LUGARES_PARTES)
                self.assertEqual(out, ["lugar: parts debe ser una lista no vacía de partes con name y note"])
        self.assertEqual(errores_partes("Puerta de las Ovejas"), ["lugar: parts[0] debe ser un objeto con name y note"])

    def test_va_justo_despues_de_names(self):
        o = {"id": "jerusalen", "name": "Jerusalén", "parts": [self.OVEJAS], "names": [{"name": "Jerusalén"}]}
        out = []
        validate.validar_partes(o, "lugar", out.append, LUGARES_PARTES)
        self.assertEqual(out, ["lugar: parts va justo después de names"])

    def test_validar_mira_parts_en_cada_ficha(self):
        # Sobre los datos de verdad: unas partes en Jerusalén y en una persona salen como errores de validar().
        datos = validate.load(HERE.parent / "data")
        jer = next(o for o in datos["places"] if o["id"] == "jerusalen")
        claves = list(jer.items())
        jer.clear()
        for k, v in claves:
            if k == "parts":    # las partes de verdad de Jerusalén dejan sitio a las de la prueba
                continue
            jer[k] = v
            if k == "names":
                jer["parts"] = [dict(self.OVEJAS, name="Puerta de prueba"), self.SILOAM, {"name": "Siloam", "note": "Una nota " + "larga " * 40},
                                {"name": "Betel", "note": "Lleva el nombre de otra ficha."}]
        pedro = next(o for o in datos["people"] if o["id"] == "pedro")
        pedro["parts"] = [self.OVEJAS]
        errores, _ = validate.validar(datos)
        self.assertEqual(sorted(e for e in errores if "parts" in e), sorted([
            f"{jer['_fichero']}.parts[2].note: 42 palabras (máximo 40); ¿texto copiado? Resúmelo con palabras propias",
            f"{jer['_fichero']}: parts[3] 'Betel' se llama como el lugar betel; enlázalo con place: betel o, si es "
            f"otro sitio, dale un nombre distinto",
            f"{pedro['_fichero']}: parts solo vale en un lugar"]))


def errores_areas(*paradas):
    # Un área de origen lleva order 0 y las paradas con lugar siguen siendo 1, 2, 3...
    inicio = 0 if "unknown_area" in paradas[0] else 1
    out = []
    validate.validar_areas({"stops": [dict(p, order=i) for i, p in enumerate(paradas, inicio)]}, "viaje", out.append)
    return out


ORIENTE = {"place": None, "unknown_area": {"words": "Oriente", "direction": "east"}}
SU_PAIS = {"place": None, "unknown_area": {"words": "su país"}}


class AreaDesconocida(unittest.TestCase):
    def test_salida_y_vuelta_desconocidas_valen(self):
        self.assertEqual(errores_areas(ORIENTE, {"place": "jerusalen"}, {"place": "belen"}, SU_PAIS), [])

    def test_lugar_o_area_nunca_las_dos_ni_ninguna(self):
        e = errores_areas({"place": "jerusalen", "unknown_area": {"words": "Oriente"}}, {"place": "belen"})
        self.assertEqual(len(e), 1, e)
        self.assertIn("place y unknown_area a la vez", e[0])
        e = errores_areas({"place": None}, {"place": "belen"})
        self.assertEqual(len(e), 1, e)
        self.assertIn("sin place", e[0])

    def test_palabras_y_rumbo(self):
        for area, trozo in [({}, "unknown_area.words"), ({"words": "  "}, "unknown_area.words"),
                            ({"words": "uno dos tres cuatro cinco seis siete ocho"}, "como mucho 7"),
                            ({"words": "Oriente", "direction": "este"}, "direction debe ser"),
                            ({"words": "Oriente", "direction": None}, "direction debe ser"),
                            ({"words": "Oriente", "lat": 31}, "solo words, direction y guesses"),
                            ("Oriente", "debe ser un objeto")]:
            with self.subTest(area=area):
                e = errores_areas({"place": None, "unknown_area": area}, {"place": "belen"})
                self.assertEqual(len(e), 1, e)
                self.assertIn(trozo, e[0])

    def test_zona_conjeturada_con_fuente_razon_y_estado_de_conjetura(self):
        zona = {"name": "Babilonia", "type": "ellipse", "center": {"lat": 31.9, "lon": 46.0}, "radii_km": [240, 110],
                "bearing": 135, "note": "Elipse nuestra.", "sources": ["it-estrella", "it-este"], "according_to": "it-estrella",
                "reason": "Perspicacia «Estrella».", "checked_on": "2026-10-02", "status": "conjecture"}
        area = lambda **cambios: {"place": None, "unknown_area": {"words": "Oriente", "guesses": [dict(zona, **cambios)]}}
        self.assertEqual(errores_areas(area(), {"place": "belen"}), [])
        for cambio, trozo in [({"status": "verified"}, "status 'verified'"), ({"sources": []}, "'sources' vacío"),
                              ({"reason": ""}, "'reason' vacía"), ({"name": ""}, "name, el nombre corto"),
                              ({"center": None}, "necesita center"), ({"note": ""}, "falta note"),
                              ({"according_to": None}, "according_to"), ({"according_to": "it-herodes"}, "according_to"),
                              ({"strength": "segura"}, "strength debe"), ({"strength": ["possible"]}, "strength debe")]:
            with self.subTest(cambio=cambio):
                e = errores_areas(area(**cambio), {"place": "belen"})
                self.assertTrue(any(trozo in x for x in e), e)
        e = errores_areas({"place": None, "unknown_area": {"words": "Oriente", "guesses": []}}, {"place": "belen"})
        self.assertTrue(any("lista de zonas" in x for x in e), e)

    def test_el_origen_lleva_order_0_y_el_rumbo_es_texto(self):
        e = []
        validate.validar_areas({"stops": [dict(ORIENTE, order=1), {"place": "belen", "order": 2}]}, "viaje", e.append)
        self.assertTrue(any("order: 0" in x for x in e), e)
        e = errores_areas({"place": None, "unknown_area": {"words": "Oriente", "direction": ["east"]}}, {"place": "belen"})
        self.assertTrue(any("direction debe" in x for x in e), e)

    def test_solo_en_los_extremos_y_con_algun_lugar(self):
        e = errores_areas({"place": "jerusalen"}, ORIENTE, {"place": "belen"})
        self.assertEqual(len(e), 1, e)
        self.assertIn("la primera o la última", e[0])
        e = errores_areas(ORIENTE, SU_PAIS)
        self.assertEqual(len(e), 1, e)
        self.assertIn("al menos un lugar", e[0])

    def test_validar_mira_las_areas_y_los_hechos_de_la_parada(self):
        # Sobre los datos de verdad: el área de los astrólogos pasa, y sin fuentes o con lugar a la vez da error.
        datos = validate.load(HERE.parent / "data")
        viaje = next(v for v in datos["journeys"] if v["id"] == "los-astrologos-de-oriente")
        area = viaje["stops"][0]["unknown_area"]
        self.assertEqual((viaje["stops"][0]["order"], viaje["stops"][1]["order"]), (0, 1), "Jerusalén sigue siendo la parada 1")
        self.assertEqual((area["words"], area["direction"], area["guesses"][0]["status"], area["guesses"][0]["according_to"]),
                         ("Oriente", "east", "conjecture", "it-estrella"))
        errores, _ = validate.validar(datos)
        self.assertEqual([e for e in errores if "los-astrologos" in e], [])
        viaje["stops"][0]["place"] = "jerusalen"
        del viaje["stops"][-1]["sources"]
        errores, _ = validate.validar(datos)
        mios = [e for e in errores if "los-astrologos" in e]
        self.assertTrue(any("place y unknown_area a la vez" in e for e in mios), mios)
        self.assertTrue(any("stop 3" in e and "sources" in e for e in mios), mios)


def errores_viaje(**campos):
    v = {"person": "pablo", "companions": [], "stops": [{"order": i} for i in range(1, 6)]}
    v.update(campos)
    out = []
    validate.validar_viaje(v, "viaje", out.append)
    return out


class QuienViaja(unittest.TestCase):
    """Un viaje lo hace una persona con ficha o un grupo sin ficha (docs/ideas/viajes-modelo.md, pregunta 1)."""

    def test_persona_vale(self):
        self.assertEqual(errores_viaje(), [])

    def test_grupo_con_persona_nula_vale(self):
        self.assertEqual(errores_viaje(person=None, group="el Arca del pacto"), [])

    def test_sin_persona_ni_grupo_es_error(self):
        self.assertTrue(any("falta quién viaja" in e for e in errores_viaje(person=None)))

    def test_persona_y_grupo_a_la_vez_es_error(self):
        self.assertTrue(any("a la vez" in e for e in errores_viaje(group="los 600 benjaminitas")))

    def test_grupo_de_mas_de_40_palabras_es_error(self):
        out = []
        validate.textos_largos({"person": None, "group": " ".join(["grupo"] * 41)}, "viaje", out.append)
        self.assertTrue(any("viaje.group: 41 palabras" in e for e in out), out)

    def test_grupo_vacio_es_error(self):
        self.assertTrue(any("group debe ser un texto" in e for e in errores_viaje(person=None, group=" ")))

    def test_el_viaje_de_grupo_del_repositorio_pasa(self):
        v = validate._read(HERE.parent / "data" / "journeys" / "el-arca-en-filistea.yaml")
        self.assertIsNone(v["person"])
        out = []
        validate.validar_viaje(v, "el-arca-en-filistea", out.append)
        self.assertEqual(out, [])


class Acompanantes(unittest.TestCase):
    """Cada acompañante es un id (todo el viaje) o {person, from, to} (pregunta 3)."""

    def test_id_y_tramos_valen(self):
        cs = ["bernabe", {"person": "silas", "from": 1, "to": 2}, {"person": "silas", "from": 4, "to": 4}]
        self.assertEqual(errores_viaje(companions=cs), [])

    def test_tramo_fuera_del_viaje_es_error(self):
        for a, b in ((0, 2), (3, 6), (4, 3)):
            with self.subTest(desde=a, hasta=b):
                cs = [{"person": "silas", "from": a, "to": b}]
                self.assertTrue(any("1 <= from <= to <= 5" in e for e in errores_viaje(companions=cs)))

    def test_tramos_que_se_tocan_son_error(self):
        cs = [{"person": "silas", "from": 1, "to": 3}, {"person": "silas", "from": 3, "to": 4}]
        self.assertTrue(any("ya va en las paradas 1 a 3" in e for e in errores_viaje(companions=cs)))
        self.assertTrue(any("ya va" in e for e in errores_viaje(companions=["silas", {"person": "silas", "from": 2, "to": 2}])))

    def test_tramos_pegados_son_un_solo_tramo(self):
        cs = [{"person": "silas", "from": 1, "to": 2}, {"person": "silas", "from": 3, "to": 4}]
        self.assertTrue(any("ya va en las paradas 1 a 2" in e for e in errores_viaje(companions=cs)))
        cs = [{"person": "silas", "from": 4, "to": 4}, {"person": "silas", "from": 2, "to": 3}]
        self.assertTrue(any("ya va en las paradas 4 a 4" in e for e in errores_viaje(companions=cs)))

    def test_paradas_que_no_son_numeros_son_error(self):
        for a, b in (("2", 3), (2, "3"), (1.5, 3), (True, 3)):
            with self.subTest(desde=a, hasta=b):
                cs = [{"person": "silas", "from": a, "to": b}]
                self.assertTrue(any("1 <= from <= to <= 5" in e for e in errores_viaje(companions=cs)))

    def test_todo_el_viaje_se_escribe_con_el_id(self):
        cs = [{"person": "silas", "from": 1, "to": 5}]
        self.assertTrue(any("se escribe solo su id" in e for e in errores_viaje(companions=cs)))

    def test_claves_de_mas_o_sin_persona_son_error(self):
        for c in ({"person": "silas", "from": 1, "to": 2, "note": "x"}, {"from": 1, "to": 2}, 7):
            with self.subTest(c=c):
                self.assertTrue(errores_viaje(companions=[c]))

    def test_quien_viaja_no_se_acompana(self):
        self.assertTrue(any("es quien viaja" in e for e in errores_viaje(companions=["pablo"])))


def viaje_con_ramas(ramas, **campos):
    """Un viaje de grupo de cinco paradas; ramas = {order: branches_from}."""
    v = {"person": None, "group": "los desterrados", "companions": [],
         "stops": [{"order": i, **({"branches_from": ramas[i]} if i in ramas else {})} for i in range(1, 6)]}
    v.update(campos)
    return v


def errores_ramas(ramas, **campos):
    out = []
    v = viaje_con_ramas(ramas, **campos)
    validate.validar_ramas(v, "viaje", out.append)
    validate.validar_viaje(v, "viaje", out.append)
    return out


class DestinosEnParalelo(unittest.TestCase):
    """`branches_from`: destinos a los que se llega en paralelo desde una parada anterior (docs/ideas/destinos-paralelos.md)."""

    def test_sin_la_clave_cada_parada_sigue_a_la_anterior(self):
        v = viaje_con_ramas({})
        self.assertEqual(validate.anteriores(v), {1: None, 2: 1, 3: 2, 4: 3, 5: 4})
        self.assertEqual(validate.camino_paradas(validate.anteriores(v), 2, 4), {2, 3, 4})

    def test_abanico_desde_la_primera_vale(self):
        self.assertEqual(errores_ramas({2: 1, 3: 1, 4: 1, 5: 1}), [])
        v = viaje_con_ramas({2: 1, 3: 1, 4: 1, 5: 1})
        self.assertEqual(validate.anteriores(v), {1: None, 2: 1, 3: 1, 4: 1, 5: 1})

    def test_una_rama_y_el_tronco_que_sigue_valen(self):
        # 1 > 2 > 3 > 5, y 4 sale de 3 a la vez que 5: la parada 5 sigue al tronco, no a la rama.
        self.assertEqual(errores_ramas({4: 3}), [])
        self.assertEqual(validate.anteriores(viaje_con_ramas({4: 3}))[5], 3)

    def test_parada_que_no_existe_o_no_es_anterior_es_error(self):
        for r in (9, 0, 5, 3, "1", 1.0, None, True):
            with self.subTest(r=r):
                e = errores_ramas({3: r, 4: 1, 5: 1}) if r != 3 else errores_ramas({3: 3, 4: 1, 5: 1})
                self.assertTrue(any("parada anterior del mismo viaje" in x for x in e), e)

    def test_ciclo_es_error(self):
        e = errores_ramas({2: 3, 3: 2})
        self.assertTrue(any("stop 2: branches_from es el order de una parada anterior" in x for x in e), e)

    def test_cadena_de_ramas_es_error(self):
        e = errores_ramas({2: 1, 3: 1, 4: 2})
        self.assertTrue(any("branches_from 2 es a su vez un destino en paralelo" in x for x in e), e)

    def test_un_solo_camino_desde_la_parada_es_error(self):
        # 5 sale de 4, y de 4 no sale nada más: la clave no dice nada que el orden no diga ya.
        e = errores_ramas({5: 4})
        self.assertTrue(any("stop 4: de ella sale un solo camino" in x for x in e), e)

    def test_viaje_de_persona_no_se_reparte(self):
        e = errores_ramas({2: 1, 3: 1}, person="pablo", group=None)
        self.assertTrue(any("solo vale en un viaje de grupo" in x for x in e), e)

    def test_acompanante_de_todo_el_viaje_con_ramas_es_error(self):
        e = errores_ramas({2: 1, 3: 1, 4: 1, 5: 1}, companions=["beera"])
        self.assertTrue(any("iría en todos los destinos en paralelo" in x for x in e), e)

    def test_tramo_que_sigue_una_rama_vale(self):
        cs = [{"person": "beera", "from": 1, "to": 3}]
        self.assertEqual(errores_ramas({2: 1, 3: 1, 4: 1, 5: 1}, companions=cs), [])
        self.assertEqual(validate.camino_paradas(validate.anteriores(viaje_con_ramas({2: 1, 3: 1, 4: 1, 5: 1})), 1, 3), {1, 3})

    def test_tramo_que_cruza_dos_ramas_es_error(self):
        cs = [{"person": "beera", "from": 2, "to": 3}]
        e = errores_ramas({2: 1, 3: 1, 4: 1, 5: 1}, companions=cs)
        self.assertTrue(any("la parada 3 no está en la ruta que sale de la parada 2" in x for x in e), e)

    def test_dos_tramos_en_ramas_distintas_se_tocan_en_la_salida(self):
        cs = [{"person": "beera", "from": 1, "to": 2}, {"person": "beera", "from": 3, "to": 3}]
        e = errores_ramas({2: 1, 3: 1, 4: 1, 5: 1}, companions=cs)
        self.assertTrue(any("ya va en las paradas 1 a 2, en otra rama" in x for x in e), e)

    def test_tramos_en_ramas_distintas_no_piden_unirse(self):
        # 2 y 3 salen de 1, el tronco sigue 1 > 4 > 5: un tramo 1-5 no pasa por 2, así que unirlos no es el arreglo.
        cs = [{"person": "beera", "from": 1, "to": 2}, {"person": "beera", "from": 4, "to": 5}]
        e = errores_ramas({2: 1, 3: 1}, companions=cs)
        self.assertTrue(any("ya va en las paradas 1 a 2, en otra rama" in x for x in e), e)
        self.assertFalse(any("un tramo pegado se une a ese" in x for x in e), e)

    def test_tramos_pegados_en_la_misma_ruta_piden_unirse(self):
        cs = [{"person": "beera", "from": 1, "to": 2}, {"person": "beera", "from": 3, "to": 4}]
        e = errores_ramas({5: 3}, companions=cs)
        self.assertTrue(any("ya va en las paradas 1 a 2; un tramo pegado se une a ese" in x for x in e), e)

    def test_un_acompanante_no_va_en_dos_ramas(self):
        # Halá y Habor salen los dos de Samaria: la misma persona no llega a los dos.
        cs = [{"person": "beera", "from": 2, "to": 2}, {"person": "beera", "from": 3, "to": 3}]
        e = errores_ramas({2: 1, 3: 1, 4: 1, 5: 1}, companions=cs)
        self.assertTrue(any("ya va en las paradas 2 a 2, en otra rama" in x for x in e), e)

    def test_dos_tramos_sueltos_en_la_misma_ruta_valen(self):
        # 1 > 2 > 3 > 5 con 4 desde 3: los tramos 1-1 y 3-5 no se tocan y van por la misma ruta.
        cs = [{"person": "beera", "from": 1, "to": 1}, {"person": "beera", "from": 5, "to": 5}]
        self.assertEqual(errores_ramas({4: 3}, companions=cs), [])

    def test_un_order_o_un_branches_from_que_no_son_enteros_no_rompen(self):
        v = viaje_con_ramas({2: 1, 3: 1, 4: 1, 5: 1})
        v["stops"][1]["order"] = [2]
        out = []
        validate.validar_ramas(v, "viaje", out.append)
        validate.validar_viaje(v, "viaje", out.append)
        self.assertTrue(any("stop [2]: branches_from es el order de una parada anterior" in x for x in out), out)
        e = errores_ramas({3: [1], 4: 1, 5: 1})
        self.assertTrue(any("stop 3: branches_from es el order de una parada anterior" in x for x in e), e)

    def test_los_dos_destierros_del_repositorio_pasan(self):
        # 2Re 17:6 da tres destinos (el Gozán es el río junto a Habor); 1Cr 5:26 da cuatro.
        for nombre, ramas in (("destierro-de-israel-en-740", [None, 1, 1, 1]), ("destierro-de-beera", [None, 1, 1, 1, 1])):
            with self.subTest(viaje=nombre):
                v = validate._read(HERE.parent / "data" / "journeys" / f"{nombre}.yaml")
                self.assertEqual([p.get("branches_from") for p in v["stops"]], ramas)
                out = []
                validate.validar_ramas(v, nombre, out.append)
                validate.validar_viaje(v, nombre, out.append)
                self.assertEqual(out, [])

    def test_una_clave_mal_escrita_en_la_parada_es_error(self):
        # Sin el aviso, branches_form deja a Habor como etapa que sigue a Samaria, con 0 errores.
        datos = validate.load(HERE.parent / "data")
        viaje = next(v for v in datos["journeys"] if v["id"] == "destierro-de-israel-en-740")
        viaje["stops"][2]["branches_form"] = viaje["stops"][2].pop("branches_from")
        errores, _ = validate.validar(datos)
        self.assertTrue(any("destierro-de-israel-en-740" in e and "stop 3: campos desconocidos ['branches_form']" in e
                            for e in errores), errores)

    def test_pass_by_solo_puede_ser_true_y_en_un_lugar(self):
        area = {"unknown_area": {"words": "Oriente"}}
        for parada, malo in (({}, False), ({"pass_by": True}, False), ({"pass_by": False}, True), ({"pass_by": "yes"}, True),
                             ({"pass_by": True, **area}, True)):
            with self.subTest(parada=parada):
                out = []
                validate.validar_paso(parada, "viaje stop 5", out.append)
                self.assertEqual(any("pass_by solo puede ser true" in x for x in out), malo, out)

    def test_un_area_desconocida_no_es_salida_ni_destino_en_paralelo(self):
        for ramas, area in (({2: 1, 3: 1}, 1), ({2: 1, 3: 1}, 3)):
            with self.subTest(area=area):
                v = viaje_con_ramas(ramas)
                v["stops"][area - 1]["unknown_area"] = {"words": "Oriente"}
                out = []
                validate.validar_ramas(v, "viaje", out.append)
                self.assertTrue(any("un área desconocida no es salida ni destino en paralelo" in x for x in out), out)

    def test_un_area_con_order_que_no_es_entero_no_rompe_las_ramas(self):
        v = viaje_con_ramas({2: 1, 3: 1})
        v["stops"][3]["unknown_area"] = {"words": "Oriente"}
        v["stops"][3]["order"] = [4]
        out = []
        validate.validar_ramas(v, "viaje", out.append)
        self.assertIsInstance(out, list)

    def test_el_camino_del_tronco_que_sale_del_abanico_no_es_un_area(self):
        # 2 sale de 1 con la clave; 3 sigue a 1 sin ella y es el último: también llega desde la salida del abanico.
        v = {"person": None, "group": "g", "companions": [],
             "stops": [{"order": 1}, {"order": 2, "branches_from": 1}, {"order": 3, "unknown_area": {"words": "su país"}}]}
        out = []
        validate.validar_ramas(v, "viaje", out.append)
        self.assertTrue(any("stop 3: sigue a la parada 1, de la que sale un abanico" in x for x in out), out)
        # Con lugar, el mismo viaje vale.
        del v["stops"][2]["unknown_area"]
        out = []
        validate.validar_ramas(v, "viaje", out.append)
        self.assertEqual(out, [])

    def test_con_area_de_origen_el_acompanante_de_1_a_n_va_en_todo_el_viaje(self):
        # Un área de origen lleva order 0; el viaje de quien acompaña sigue siendo de la parada 1 a la última.
        v = {"person": None, "group": "g", "companions": [{"person": "x", "from": 1, "to": 3}],
             "stops": [{"order": 0, "unknown_area": {"words": "Oriente"}}, {"order": 1}, {"order": 2}, {"order": 3}]}
        out = []
        validate.validar_viaje(v, "viaje", out.append)
        self.assertTrue(any("va en todo el viaje" in x for x in out), out)

    def test_validar_mira_las_ramas_en_cada_viaje(self):
        datos = validate.load(HERE.parent / "data")
        viaje = next(v for v in datos["journeys"] if v["id"] == "destierro-de-beera")
        viaje["stops"][2]["branches_from"] = 2
        errores, _ = validate.validar(datos)
        self.assertTrue(any("destierro-de-beera" in e and "es a su vez un destino en paralelo" in e for e in errores), errores)


class EnlaceDeCoordenada(unittest.TestCase):
    def test_solo_https(self):
        for url, malos in ((None, 0), ("https://www.openbible.info/geo/ancient/a1/x", 0), ("http://x.org/", 1),
                           ("javascript:alert(1)", 1), ("", 1)):
            with self.subTest(url=url):
                out = []
                validate.validar_lugar({"type": "city", "precision": "point", "lat": 32.0, "lon": 35.0, "links": [],
                                        "status": "pending", "coord_url": url}, "data/places/x.yaml", out.append, {})
                self.assertEqual(sum("coord_url debe ser https" in e for e in out), malos, out)


HECHO = {"sources": ["it-x"], "reason": "Razón de prueba.", "checked_on": "2026-10-02", "status": "verified",
         "note": "Cuenta de prueba."}


def errores_forma(forma, candidato=False, puntos=None):
    """Errores de un lugar de prueba en (32, 35) con esta forma, en el lugar o en su único candidato."""
    lugar = {"type": "region", "precision": "zone", "lat": 32.0, "lon": 35.0, "links": [], "status": "pending"}
    if candidato:
        lugar.update(lat=None, lon=None, candidates=[{
            "name": "Zona", "geometry": {"type": "zone", "lat": 32.0, "lon": 35.0, "radius_km": 30},
            "coord_source": "calculation", "note": "Centro de prueba.", "shape": forma, "sources": ["it-x"], "reason": "Razón de prueba.",
            "checked_on": "2026-10-02", "status": "favored_level_1"}])
    else:
        lugar["shape"] = forma
    out = []
    validate.validar_lugar(lugar, "data/places/x.yaml", out.append, {}, puntos or {})
    return out


class Formas(unittest.TestCase):
    ELIPSE = {"type": "ellipse", "radii_km": [40, 10], "bearing": 5, **HECHO}

    def test_formas_validas(self):
        for forma in [self.ELIPSE, {"type": "circle", "radius_km": 20, **HECHO},
                      {"type": "box", "bounds": {"south": 31.8, "west": 34.8, "north": 32.2, "east": 35.3}, **HECHO},
                      {"type": "polygon", "vertices": [[31.9, 34.9], [32.1, 34.9], "aqui"], **HECHO}]:
            with self.subTest(tipo=forma["type"]):
                self.assertEqual(errores_forma(forma, puntos={"aqui": (32.0, 35.2)}), [])
        self.assertEqual(errores_forma(self.ELIPSE, candidato=True), [])

    def test_el_punto_fuera_de_la_forma_es_error(self):
        lejos = {**self.ELIPSE, "center": {"lat": 32.5, "lon": 35.0}}
        e = errores_forma(lejos)
        self.assertEqual(len(e), 1, e)
        self.assertIn("queda fuera de la forma", e[0])
        # De través la elipse mide 10 km a cada lado: a 20 km del eje, fuera; a lo largo, a 20 km del centro, dentro.
        self.assertEqual(len(errores_forma({**self.ELIPSE, "bearing": 0, "center": {"lat": 32.0, "lon": 35.21}})), 1)
        self.assertEqual(errores_forma({**self.ELIPSE, "bearing": 0, "center": {"lat": 32.18, "lon": 35.0}}), [])

    def test_un_poligono_que_se_cruza_es_error(self):
        e = errores_forma({"type": "polygon", "vertices": [[31.9, 34.9], [32.1, 35.1], [32.1, 34.9], [31.9, 35.1]], **HECHO})
        self.assertTrue(any("se cruza" in x for x in e), e)

    def test_un_poligono_que_vuelve_sobre_si_o_pisa_otro_lado_es_error(self):
        # Un lado que vuelve sobre el anterior (de 32 a 31,5 por la misma línea) y un vértice sobre otro lado.
        for vs in ([[31.0, 35.0], [32.0, 35.0], [31.5, 35.0], [31.5, 36.0]],
                   [[31.8, 34.8], [31.8, 35.2], [32.2, 35.2], [31.8, 35.0], [32.2, 34.8]],
                   [[31.0, 35.0], [32.0, 35.0], [33.0, 35.0]]):
            with self.subTest(vertices=vs):
                e = errores_forma({"type": "polygon", "vertices": vs, **HECHO})
                self.assertTrue(any("se cruza o se toca" in x for x in e), e)

    def test_numeros_infinitos_y_radios_desmedidos_son_error(self):
        inf, nan = float("inf"), float("nan")
        casos = [({"type": "circle", "radius_km": inf}, "radius_km mayor que 0"),
                 ({"type": "circle", "radius_km": nan}, "radius_km mayor que 0"),
                 ({"type": "circle", "radius_km": 30000}, "radius_km mayor que 0"),
                 ({"type": "ellipse", "radii_km": [inf, 10], "bearing": 5}, "radii_km"),
                 ({"type": "ellipse", "radii_km": [3000, 10], "bearing": 5}, "radii_km"),
                 ({"type": "ellipse", "radii_km": [40, 10], "bearing": 5, "center": {"lat": nan, "lon": 35.0}},
                  "center solo va"),
                 ({"type": "box", "bounds": {"south": 31.8, "west": -inf, "north": 32.2, "east": 35.3}}, "un box"),
                 ({"type": "polygon", "vertices": [[nan, 34.9], [32.1, 34.9], [32.0, 35.2]]}, "vertices[0]")]
        for forma, texto in casos:
            with self.subTest(forma=forma):
                e = errores_forma({**forma, **HECHO})   # sin excepción: un error que se lee
                self.assertTrue(any(texto in x for x in e), e)

    def test_cada_parametro_mal_escrito_es_error(self):
        casos = [({"type": "box", "bounds": {"south": 31.8, "west": 34.8, "north": 32.2, "east": 35.3},
                   "center": {"lat": 32.0, "lon": 35.0}}, "center solo va en circle o ellipse"),
                 ({"type": "circle", "radius_km": 0}, "un circle necesita radius_km"),
                 ({"type": "box", "bounds": {"south": 32.2, "west": 34.8, "north": 31.8, "east": 35.3}}, "south < north"),
                 ({"type": "box", "bounds": {"south": 31.8, "west": 35.3, "north": 32.2, "east": 34.8}}, "west < east"),
                 ({"type": "polygon", "vertices": [[31.9, 34.9], [32.1, 34.9], [32.0, 35.2], [31.9, 34.9]]},
                  "dos vértices caen en el mismo punto")]
        for forma, texto in casos:
            with self.subTest(forma=forma):
                e = errores_forma({**forma, **HECHO})
                self.assertTrue(any(texto in x for x in e), e)

    def test_un_candidato_de_punto_no_lleva_forma(self):
        lugar = {"type": "region", "precision": "zone", "lat": None, "lon": None, "links": [], "status": "pending",
                 "candidates": [{"name": "Punto", "geometry": {"type": "point", "lat": 32.0, "lon": 35.0},
                                 "coord_source": "calculation", "note": "Punto de prueba.", "sources": ["it-x"],
                                 "reason": "Razón de prueba.", "checked_on": "2026-10-02", "status": "favored_level_1",
                                 "shape": self.ELIPSE}]}
        out = []
        validate.validar_lugar(lugar, "data/places/x.yaml", out.append, {}, {})
        self.assertTrue(any("shape solo va en un candidato de geometry.type zone" in x for x in out), out)

    def test_un_vertice_que_no_es_un_lugar_con_punto_es_error(self):
        e = errores_forma({"type": "polygon", "vertices": [[31.9, 34.9], [32.1, 34.9], "sodoma"], **HECHO})
        self.assertTrue(any("'sodoma' no es un lugar con punto exacto" in x for x in e), e)

    def test_un_vertice_no_cuelga_del_punto_de_una_zona(self):
        # validate.py y build.py solo dan a los vértices los lugares con precision: point; un río con punto
        # representativo no entra, aunque tenga lat y lon.
        datos_puntos = {"aqui": (32.0, 35.2)}
        bien = {"type": "polygon", "vertices": [[31.9, 34.9], [32.1, 34.9], "aqui"], **HECHO}
        self.assertEqual(errores_forma(bien, puntos=datos_puntos), [])
        lugares = [{"id": "aqui", "lat": 32.0, "lon": 35.2, "precision": "point"},
                   {"id": "rio", "lat": 32.0, "lon": 35.2, "precision": "zone"}]
        self.assertEqual(set(validate.formas.puntos_de_vertices(lugares)), {"aqui"})

    def test_demasiados_vertices_es_error(self):
        vs = [[32 + 0.1 * __import__("math").sin(k), 35 + 0.1 * __import__("math").cos(k)] for k in range(13)]
        self.assertTrue(any("de 3 a 12" in x for x in errores_forma({"type": "polygon", "vertices": vs, **HECHO})))

    def test_sin_fuente_ni_cuenta_es_error(self):
        e = errores_forma({"type": "ellipse", "radii_km": [40, 10], "bearing": 5, "checked_on": "2026-10-02",
                           "status": "verified"})
        self.assertTrue(any("'sources' vacío" in x for x in e) and any("falta note" in x for x in e), e)

    def test_tipo_fuera_del_vocabulario_y_campos_de_otro_tipo(self):
        self.assertTrue(any("no es uno de" in x for x in errores_forma({"type": "hexagon", **HECHO})))
        e = errores_forma({**self.ELIPSE, "radius_km": 40})
        self.assertTrue(any("campos que no son de un ellipse" in x for x in e), e)
        e = errores_forma({"type": "ellipse", "radii_km": [10, 40], "bearing": 200, **HECHO})
        self.assertEqual(len(e), 2, e)

    def test_un_candidato_no_repite_su_circulo(self):
        e = errores_forma({"type": "circle", "radius_km": 20, **HECHO}, candidato=True)
        self.assertTrue(any("ya es un círculo" in x for x in e), e)

    def test_un_lugar_sin_zona_no_lleva_forma(self):
        lugar = {"type": "city", "precision": "point", "lat": 32.0, "lon": 35.0, "links": [], "status": "pending",
                 "shape": self.ELIPSE}
        out = []
        validate.validar_lugar(lugar, "data/places/x.yaml", out.append, {}, {})
        self.assertTrue(any("shape solo va en un lugar con punto y precision: zone" in x for x in out), out)


def avisos_punto(*lugares):
    out = []
    datos = {"places": [dict(l, _fichero=f"data/places/{l['id']}.yaml") for l in lugares]}
    validate.puntos_compartidos(datos, lambda codigo, texto: out.append((codigo, texto)))
    return out


class PuntoCompartido(unittest.TestCase):
    RIO = {"id": "rio-x", "name": "Río X", "names": [{"name": "Río X"}], "type": "river", "lat": 33.5, "lon": 36.3,
           "coord_note": "Punto representativo."}
    CIUDAD = {"id": "ciudad-y", "name": "Ciudad Y", "names": [{"name": "Ciudad Y"}, {"name": "Yeta"}], "type": "city",
              "lat": 33.502, "lon": 36.3}

    def test_rio_encima_de_una_ciudad_avisa(self):
        a = avisos_punto(self.RIO, self.CIUDAD)
        self.assertEqual([c for c, _ in a], ["shared_point"], a)
        self.assertIn("data/places/rio-x.yaml", a[0][1])
        self.assertIn("ciudad-y", a[0][1])

    def test_valle_y_mar_tambien(self):
        for tipo in ("valley", "sea"):
            with self.subTest(tipo=tipo):
                self.assertEqual(len(avisos_punto(dict(self.RIO, type=tipo), self.CIUDAD)), 1)

    def test_la_nota_que_nombra_al_otro_lugar_lo_quita(self):
        for nota in ("Mismo punto que Ciudad Y.", "Comparte punto con yeta, su otro nombre."):
            with self.subTest(nota=nota):
                self.assertEqual(avisos_punto(dict(self.RIO, coord_note=nota), self.CIUDAD), [])

    def test_un_nombre_corto_dentro_de_otra_palabra_no_lo_quita(self):
        ur = dict(self.CIUDAD, name="Ur", names=[{"name": "Ur"}])
        for nota in ("Punto representativo del curso.", "Punto en la desembocadura."):
            with self.subTest(nota=nota):
                self.assertEqual(len(avisos_punto(dict(self.RIO, coord_note=nota), ur)), 1)
        self.assertEqual(avisos_punto(dict(self.RIO, coord_note="Mismo punto que Ur, a propósito."), ur), [])

    def test_el_name_cuenta_aunque_no_este_en_names(self):
        ciudad = dict(self.CIUDAD, names=[{"name": "Yeta"}])
        self.assertEqual(avisos_punto(dict(self.RIO, coord_note="Mismo punto que Ciudad Y."), ciudad), [])

    def test_los_tipos_que_el_mapa_rotula_aparte_no_cuentan(self):
        # La lista va escrita aquí, no leída de ROTULO_APARTE, para que quitar un tipo de allí se note. Solo cuenta el
        # aviso del río: un valle es también un lugar largo y avisa por su cuenta si el río le cae encima.
        for tipo in ("region", "province", "country", "kingdom", "desert", "plain", "valley"):
            with self.subTest(tipo=tipo):
                a = avisos_punto(self.RIO, dict(self.CIUDAD, type=tipo))
                self.assertEqual([t for _, t in a if t.startswith("data/places/rio-x.yaml")], [])

    def test_justo_por_debajo_de_medio_kilometro_avisa(self):
        self.assertEqual(len(avisos_punto(self.RIO, dict(self.CIUDAD, lat=33.504))), 1)

    def test_a_medio_kilometro_o_mas_no_avisa(self):
        self.assertEqual(avisos_punto(self.RIO, dict(self.CIUDAD, lat=33.5046)), [])

    def test_dos_ciudades_juntas_no_son_cosa_de_esta_regla(self):
        self.assertEqual(avisos_punto(dict(self.RIO, type="city"), self.CIUDAD), [])

    def test_un_lugar_sin_punto_no_rompe(self):
        self.assertEqual(avisos_punto(self.RIO, dict(self.CIUDAD, lat=None, lon=None)), [])


class PuntoCompartidoEnValidate(unittest.TestCase):
    """La regla pasa por validate.main: sale como aviso y cuenta en el resumen."""
    def correr(self, lat_ciudad):
        with tempfile.TemporaryDirectory() as d:
            lugares = Path(d) / "places"
            lugares.mkdir()
            (lugares / "rio-x.yaml").write_text("id: rio-x\nname: Río X\ntype: river\nlat: 33.5\nlon: 36.3\n"
                                                "coord_note: Punto representativo.\n", encoding="utf-8")
            (lugares / "ciudad-y.yaml").write_text(f"id: ciudad-y\nname: Ciudad Y\ntype: city\nlat: {lat_ciudad}\n"
                                                   "lon: 36.3\n", encoding="utf-8")
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                validate.main(["--data", d])
            return out.getvalue()

    def test_sale_como_aviso_y_en_el_resumen(self):
        salida = self.correr(33.502)
        self.assertIn("AVISO [shared_point] data/places/rio-x.yaml", salida)
        self.assertIn("(shared_point 1)", salida)

    def test_lejos_no_sale(self):
        self.assertNotIn("AVISO [shared_point]", self.correr(33.6))


class Presupuesto(unittest.TestCase):
    """El presupuesto de avisos, por validate.main con los datos y los avisos fijados: solo el presupuesto decide el
    código de salida. Un código que pasa de su número falla y escribe sus avisos; por debajo pide bajar el número; un
    fichero mal escrito falla en vez de dejar pasar."""
    AVISOS = [("shared_point", "data/places/rio-x.yaml: su punto está a 0.22 km del de ciudad-y"),
              ("no_reference", "data/people/x.yaml relations[0]: x/lived_in/y no cita ningún pasaje")]

    def correr(self, presupuesto, avisos=AVISOS):
        datos = {t: [] for t in validate.TYPES}
        datos.update(sources={}, books=[], coverage={})
        with tempfile.TemporaryDirectory() as d:
            tope = Path(d) / "presupuesto.txt"
            tope.write_text(presupuesto, encoding="utf-8")
            out = io.StringIO()
            with mock.patch.object(validate, "load", return_value=datos), \
                    mock.patch.object(validate, "old_schema", return_value=[]), \
                    mock.patch.object(validate, "validar", return_value=([], list(avisos))), \
                    contextlib.redirect_stdout(out):
                codigo = validate.main(["--budget", str(tope)])
            return codigo, out.getvalue()

    def test_dentro_del_presupuesto_pasa(self):
        codigo, salida = self.correr("# un comentario\nshared_point 1  # y otro\nno_reference 1\n")
        self.assertEqual(codigo, 0, salida)
        self.assertNotIn("presupuesto", salida.lower())

    def test_pasar_del_presupuesto_falla_y_escribe_sus_avisos(self):
        codigo, salida = self.correr("shared_point 0\nno_reference 1\n")
        self.assertEqual(codigo, 1, salida)
        self.assertIn("PRESUPUESTO [shared_point] 1 avisos y el presupuesto es 0", salida)
        self.assertIn("  AVISO [shared_point] data/places/rio-x.yaml", salida)
        self.assertNotIn("PRESUPUESTO [no_reference]", salida)

    def test_un_codigo_que_no_esta_admite_cero(self):
        codigo, salida = self.correr("no_reference 5\n")
        self.assertEqual(codigo, 1, salida)
        self.assertIn("PRESUPUESTO [shared_point]", salida)

    def test_por_debajo_pide_bajar_el_numero_sin_fallar(self):
        codigo, salida = self.correr("shared_point 3\nno_reference 1\n")
        self.assertEqual(codigo, 0, salida)
        self.assertIn("presupuesto [shared_point]: 1 avisos y el presupuesto es 3; baja el número", salida)

    def test_fichero_mal_escrito_o_ausente_falla(self):
        for malo in ["shared_pont 1\n", "shared_point uno\n", "shared_point 1\nshared_point 2\n", "shared_point\n",
                     "shared_point -1\n"]:
            with self.subTest(malo=malo):
                codigo, salida = self.correr(malo + "no_reference 1\n", avisos=self.AVISOS[1:])
                self.assertEqual(codigo, 1, salida)
                self.assertIn("ERROR presupuesto de avisos", salida)
        self.assertRaises(OSError, validate.leer_presupuesto, "/no/existe/presupuesto.txt")

    def test_un_codigo_que_ya_es_error_no_lleva_presupuesto(self):
        codigo, salida = self.correr("title_type 0\nshared_point 1\nno_reference 1\n")
        self.assertEqual(codigo, 1, salida)
        self.assertIn("«title_type» ya es un error (PROMOTED en validate.py)", salida)

    def test_el_presupuesto_del_repositorio_se_lee(self):
        tope = validate.leer_presupuesto(validate.PRESUPUESTO)
        self.assertTrue(set(tope) <= set(validate.WARNING_CODES) - validate.PROMOTED)


class DeAvisoAError(unittest.TestCase):
    """Un código de PROMOTED sale como error por validate.main, con datos de verdad escritos en una carpeta: una
    ficha rota por cada código, y ninguno sale como aviso (modelo.md, sección 13, «De aviso a error»)."""
    HECHO = "inferred: false\n    sources: [hechos-1]\n    reason: Prueba.\n    checked_on: 2026-10-12\n    status: verified\n"
    ROTOS = {
        "no_office": ("people", "b-rey", "relations:\n  - type: succeeds\n    person: a-rey\n    " + HECHO),
        "no_certainty": ("people", "a-uno", "relations:\n  - type: same_as\n    person: b-otro\n    "
                         + HECHO.replace("inferred: false", "inferred: true")),
        "same_as_owner": ("people", "d-dos", "relations:\n  - type: same_as\n    person: c-dos\n    certainty: probable\n    "
                          + HECHO.replace("inferred: false", "inferred: true")),
        "outside_pending": ("people", "e-uno", "relations:\n  - type: tie\n    person: f-otro\n    caption: texto de prueba\n    "
                            + HECHO),
        "title_type": ("events", "nace-x", "title: Nace X\nsummary: Prueba.\n"),
    }

    def test_cada_codigo_ascendido_sale_como_error(self):
        voc = yaml.safe_load((HERE.parent / "data" / "vocabulary.yaml").read_text(encoding="utf-8"))
        voc["outside"].append({"type": "tie", "caption": "texto de prueba", "inverse_caption": "prueba",
                               "why": "Solo para esta prueba.", "fix": "T1"})
        self.assertEqual(set(self.ROTOS), set(validate.PROMOTED))
        for codigo, (carpeta, fid, cuerpo) in self.ROTOS.items():
            with self.subTest(codigo=codigo), tempfile.TemporaryDirectory() as d:
                (Path(d) / "vocabulary.yaml").write_text(yaml.safe_dump(voc, allow_unicode=True), encoding="utf-8")
                (Path(d) / carpeta).mkdir()
                (Path(d) / carpeta / f"{fid}.yaml").write_text(f"id: {fid}\nname: {fid}\n{cuerpo}", encoding="utf-8")
                out = io.StringIO()
                with contextlib.redirect_stdout(out):
                    salida = validate.main(["--data", d])
                texto = out.getvalue()
                self.assertEqual(salida, 1, texto)
                self.assertIn(f"ERROR [{codigo}] data/{carpeta}/{fid}.yaml", texto)
                self.assertNotIn(f"AVISO [{codigo}]", texto)


class OutsideSinUso(unittest.TestCase):
    """Cada texto de outside lo lleva al menos una relación; uno que no lleva ninguna es un error y se quita. Solo
    cuando el vocabulario es de la misma carpeta que las fichas."""
    VOC = ("types:\n  tie:\n    target: person\n    verb: su trato\n    inverse_verb: '{target} tiene trato'\n"
           "outside:\n  - type: tie\n    caption: usado\n    why: Prueba.\n  - type: tie\n    caption: suelto\n"
           "    why: Prueba.\n")
    FICHA = ("id: a\nname: A\nrelations:\n  - type: tie\n    person: b\n    caption: usado\n    inferred: false\n"
             "    sources: [x]\n    reason: Prueba.\n    checked_on: 2026-10-12\n    status: verified\n")

    def correr(self, con_vocabulario=True):
        with tempfile.TemporaryDirectory() as d:
            if con_vocabulario:
                (Path(d) / "vocabulary.yaml").write_text(self.VOC, encoding="utf-8")
            (Path(d) / "people").mkdir()
            (Path(d) / "people" / "a.yaml").write_text(self.FICHA, encoding="utf-8")
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                validate.main(["--data", d])
            return [l for l in out.getvalue().splitlines() if "outside «" in l]

    def test_el_texto_sin_relacion_es_error_y_el_usado_no(self):
        self.assertEqual(self.correr(), ["ERROR data/vocabulary.yaml: outside «suelto» (tie) no lo lleva ninguna "
                                         "relación; quítalo"])

    def test_sin_vocabulario_en_la_carpeta_no_mira(self):
        self.assertEqual(self.correr(con_vocabulario=False), [])


class Presence(unittest.TestCase):
    """present: nobody stands at an event before being born, after dying, or for decades without the data saying so."""
    def errors(self, year=(-616, -616), people=("ana",), **fields):
        event = {"id": "e", "_fichero": "data/events/e.yaml", "places": ["jerusalen"], "people": list(people),
                 "date": {"from": year[0], "to": year[1], "type": "anchored"}, **fields}
        death = {"id": "d", "_fichero": "data/events/d.yaml", "people": ["ana"], "roles": {"ana": "died"},
                 "date": {"from": -617, "to": -617, "type": "anchored"}}
        born = {"id": "leo", "relations": [{"type": "born_in", "date": {"from": -600, "to": -600, "type": "anchored"}}]}
        out = []
        validate.check_presence({"events": [event, death], "people": [born]}, out.append)
        return out

    def test_after_death_and_before_birth(self):
        self.assertIn("después de su muerte", self.errors()[0])
        self.assertEqual(self.errors((-617, -617)), [], "the year of the death is not after it")
        self.assertEqual(self.errors(present=[]), [], "named, not placed")
        self.assertIn("antes de nacer", self.errors(people=("leo",))[0])
        self.assertEqual(self.errors((-600, -600), people=("leo",)), [])

    def test_an_act_of_several_years_ends_before_the_death_and_starts_after_the_birth(self):
        self.assertIn("después de su muerte", self.errors((-620, -615))[0])
        self.assertIn("antes de nacer", self.errors((-601, -599), people=("leo",))[0])
        for doubt in ({"type": "narrative"}, {"type": "anchored", "approx": True}):
            self.assertEqual(self.errors(date={"from": -620, "to": -615, **doubt}), [], "some year between the two, not all of them")

    def test_the_date_of_the_role_goes_before_the_one_of_the_event(self):
        def errors(date):
            war = {"id": "w", "_fichero": "w", "roles": {"ana": {"role": "died", "date": date}}, "date": {"from": -650, "to": -600}}
            later = {"id": "e", "_fichero": "e", "places": ["jerusalen"], "people": ["ana"], "date": {"from": -616, "to": -616}}
            out = []
            validate.check_presence({"events": [war, later]}, out.append)
            return out
        self.assertIn("después de su muerte", errors({"from": -640, "to": -640, "type": "anchored"})[0])
        self.assertEqual(errors({"from": -640, "to": -640, "type": "derived"}), [], "a date worked out from the account sets no limit")

    def test_decades_need_present(self):
        fleet = {"people": ("salomon", "hiram")}
        self.assertIn("40 años", self.errors((-1036, -997), **fleet)[0])
        self.assertEqual(self.errors((-1036, -997), present=[], **fleet), [])
        self.assertEqual(self.errors((-1036, -1017), **fleet), [], "twenty years, the longest the site takes for one act")
        self.assertIn("21 años", self.errors((-1036, -1016), **fleet)[0])
        self.assertEqual(self.errors((-1036, -997), date={"from": -1036, "to": -997, "type": "narrative"}, **fleet), [])


class Passes(unittest.TestCase):
    """pass_by: no event puts anybody at a place that the journey only passes."""
    BOOKS = [{"slug": s, "abbr": a, "name": n, "chapters": c} for s, a, n, c in (("hch", "Hch", "Hechos", 28), ("flm", "Flm", "Filemón", 1), ("sl", "Sl", "Salmos", 150), ("tit", "Tit", "Tito", 3))]
    FORMS = validate.bible_coverage.Citas(BOOKS).por_forma

    def errors(self, passages=("Hch 27:13-38",), places=("cauda", "creta"), pass_by=True, **fields):
        stop = {"order": 7, "place": "cauda", "reference": "Hch 27:16", **({"pass_by": True} if pass_by else {})}
        event = {"id": "e", "_fichero": "e", "places": list(places), "people": ["pablo"], "passages": list(passages), **fields}
        out = []
        validate.check_passes({"books": self.BOOKS, "journeys": [{"id": "v", "stops": [stop]}], "events": [event]}, out.append)
        return out

    def test_an_event_that_tells_the_pass_places_nobody_there(self):
        self.assertEqual(self.errors(), [], "the site knows that it is only a pass")
        self.assertIn("solo pasa junto a ese lugar", self.errors(present=["pablo"])[0])
        self.assertEqual(len(self.errors(roles={"pablo": "spoke"})), 1, "a role with no place takes the first one of the event")
        self.assertEqual(self.errors(roles={"pablo": {"role": "spoke", "place": "malta"}}), [])

    def test_no_role_names_the_place_that_is_only_passed(self):
        there = {"pablo": {"role": "spoke", "place": "cauda"}}
        self.assertEqual(len(self.errors(roles=there)), 1)
        self.assertEqual(len(self.errors(roles=there, places=("creta", "cauda"))), 1, "also when it is not the first place of the event")
        self.assertEqual(self.errors(roles=there, passages=("Hch 28:1-6",)), [], "an event that tells something else")
        self.assertEqual(self.errors(roles=there, pass_by=False), [])

    def test_a_passage_in_any_form_that_check_passages_allows(self):
        for told in ("Hechos 27:13-38", "Hch 27", "Hechos 26-28", "hch. 27:16", "Hch 26:32; 27:16", "Hch 27:1, 13-38", "Hch 26:30-27:20"):
            self.assertEqual(len(self.errors(passages=(told,), present=["pablo"])), 1, told)
        for told in ("Hechos 27:17-38", "Hch 28", "Hechos 1-26", "Hch 27:1, 17", "Hch 2:27, 16", "Flm 16", "Sl 27"):
            self.assertEqual(self.errors(passages=(told,), present=["pablo"]), [], told)
        self.assertEqual(validate._verses("Flm 10-12, 18; Sl 34", self.FORMS), [("flm", 1010, 1012), ("flm", 1018, 1018), ("sl", 34000, 34999)])

    def test_another_event_or_a_real_stop_may(self):
        for other in ({"passages": ("Hch 28:1-6",)}, {"passages": ("Hch 27:1-15; 28:1",)}, {"passages": ("Tit 27:16",)},
                      {"places": ("creta", "cauda")}, {"pass_by": False}):
            self.assertEqual(self.errors(present=["pablo"], **other), [], other)
        self.assertEqual(len(self.errors(passages=("Hch 26:30–27:20",), present=["pablo"])), 1, "a range over two chapters")


class Transcurrido(unittest.TestCase):
    """narrative_order.elapsed: lo que validate.py deja escribir es lo que el sitio sabe dibujar (be-64b.15)."""
    def suceso(self, sid, orden, elapsed=None, desde=-1449, hasta=-1399, detalle=None):
        n = {"series": "s", "order": orden}
        if elapsed is not None:
            n["elapsed"] = elapsed
        f = {"from": desde, "to": hasta}
        if detalle:
            f["detail"] = detalle
        return {"id": sid, "_fichero": f"data/events/{sid}.yaml", "narrative_order": n, "date": f}

    def errores(self, *sucesos):
        out = []
        validate.validar_transcurrido({"events": list(sucesos)}, out.append)
        return out

    def test_validos(self):
        a = self.suceso("a", 1)
        self.assertEqual(self.errores(a, self.suceso("b", 2, {"days": 4, "reason": "Jue 19:8."})), [])
        self.assertEqual(self.errores(a, self.suceso("b", 2, {"reason": "Sin plazo en el texto."})), [])
        # «Nueve meses y veinte días» (2Sa 24:8): los meses y los días van juntos y se suman.
        self.assertEqual(self.errores(a, self.suceso("b", 2, {"months": 9, "days": 20, "reason": "x"})), [])
        self.assertEqual(len(self.errores(self.suceso("a", 1, desde=-100, hasta=-100), self.suceso("b", 2, {"months": 12, "days": 20, "reason": "x"}, desde=-100, hasta=-100))), 1)
        self.assertEqual(self.errores(a, self.suceso("b", 2, {"days": 40, "travel": True, "reason": "1Re 19:8."})), [])
        self.assertEqual(self.errores(a, self.suceso("b", 2, {"days": 4, "estimated": True, "reason": "2Sa 20:5."})), [])
        # since a la cabeza, con sucesos sin elapsed en medio: se reparten entre los dos (Asdod, Gat y Ecrón).
        self.assertEqual(self.errores(a, self.suceso("b", 2, {"reason": "x"}), self.suceso("c", 3),
                                      self.suceso("d", 4, {"since": "a", "months": 4, "reason": "x"})), [])
        # since a uno atado de la cadena.
        self.assertEqual(self.errores(a, self.suceso("b", 2, {"days": 1, "reason": "x"}), self.suceso("c", 3, {"days": 0, "reason": "x"}),
                                      self.suceso("d", 4, {"since": "b", "days": 1, "reason": "x"})), [])

    def test_errores_de_forma(self):
        a = self.suceso("a", 1)
        casos = {
            "sin reason": {"days": 1},
            "dos cifras": {"months": 1, "years": 2, "reason": "x"},
            "negativa": {"years": -1, "reason": "x"},
            "no es número": {"days": "uno", "reason": "x"},
            "nan": {"days": float("nan"), "reason": "x"},
            "infinita": {"years": float("inf"), "reason": "x"},
            "clave de más": {"days": 1, "reason": "x", "note": "y"},
            "camino sin cifra": {"travel": True, "reason": "x"},
            "estimado sin cifra": {"estimated": True, "reason": "x"},
            "camino que no es true": {"days": 1, "travel": "sí", "reason": "x"},
            "since posterior": {"since": "c", "reason": "x"},
            "since que no existe": {"since": "z", "reason": "x"},
        }
        for nombre, el in casos.items():
            with self.subTest(nombre):
                self.assertEqual(len(self.errores(a, self.suceso("b", 2, el), self.suceso("c", 3))), 1)

    def test_since_a_un_suceso_sin_atar_entre_dos_atados(self):
        # Revisión del motor, caso 1: since a Gat, que no lleva elapsed, dibujaba la devolución 65 meses después de Gat.
        e = self.errores(self.suceso("captura", 1), self.suceso("dagon", 2, {"reason": "x"}), self.suceso("gat", 3),
                         self.suceso("devolucion", 4, {"since": "gat", "months": 1, "reason": "x"}))
        self.assertEqual(len(e), 1)
        self.assertIn("no es la cabeza ni un suceso atado", e[0])

    def test_since_anterior_a_la_cabeza(self):
        # Caso 2: since a un suceso de antes de la cabeza de la cadena.
        e = self.errores(self.suceso("antes", 1), self.suceso("cabeza", 2), self.suceso("b", 3, {"reason": "x"}),
                         self.suceso("c", 4, {"since": "antes", "months": 1, "reason": "x"}))
        self.assertEqual(len(e), 1)
        self.assertIn("no es la cabeza ni un suceso atado", e[0])

    def test_un_ancla_a_un_lado_del_plazo(self):
        # Caso 3: «tres días después» de un suceso con mes y día: el sitio lo dibujaba un día después, sin avisar.
        ancla = self.suceso("templo", 1, desde=-1033, hasta=-1033, detalle={"month": "ziv", "day": 2})
        e = self.errores(ancla, self.suceso("b", 2, {"days": 3, "reason": "x"}, -1033, -1033))
        self.assertEqual(len(e), 1)
        self.assertIn("ancla", e[0])
        e = self.errores(self.suceso("a", 1), self.suceso("b", 2, {"days": 3, "reason": "x"}, -1033, -1033, {"month": "ziv"}))
        self.assertEqual(len(e), 1)
        self.assertIn("ancla", e[0])

    def test_un_bloque_mas_largo_que_sus_fechas(self):
        # Revisión del motor, hallazgo 1: tres años detrás de un nacimiento de un año, y 200 años en un tramo de 56.
        nacimiento = self.suceso("nacimiento", 1, desde=-1179, hasta=-1179)
        e = self.errores(nacimiento, self.suceso("entrega", 2, {"years": 3, "reason": "x"}, -1179, -1116))
        self.assertEqual(len(e), 1)
        self.assertIn("solo dejan 1.00", e[0])
        e = self.errores(self.suceso("a", 1, desde=-1172, hasta=-1116), self.suceso("b", 2, {"years": 200, "reason": "x"}, -1172, -1116))
        self.assertEqual(len(e), 1)
        # The last event lasts a day too: a year after another of the same year does not fit, as the site finds.
        self.assertEqual(len(self.errores(self.suceso("a", 1, desde=-1179, hasta=-1179), self.suceso("b", 2, {"years": 1, "reason": "x"}, -1179, -1179))), 1)
        self.assertEqual(self.errores(self.suceso("a", 1, desde=-1172, hasta=-1116), self.suceso("b", 2, {"years": 20, "reason": "x"}, -1172, -1116)), [])

    def test_un_after_que_da_la_vuelta(self):
        def errores(**tras):
            sucesos = [self.suceso(k, i) for i, k in enumerate("abcd")]
            for o in sucesos:
                if o["id"] in tras:
                    o["narrative_order"]["after"] = tras[o["id"]]
            out = []
            validate.validar_tras({"events": sucesos}, out.append)
            return out
        self.assertEqual(errores(b="a", c="b"), [])
        self.assertEqual(len(errores(a="a")), 1)
        self.assertEqual(len(errores(a="b", b="a", c="a")), 2)

    def test_el_primero_de_la_serie_no_tiene_de_donde_partir(self):
        self.assertEqual(len(self.errores(self.suceso("a", 1, {"days": 1, "reason": "x"}))), 1)

    def test_fechas_que_no_se_tocan(self):
        self.assertEqual(len(self.errores(self.suceso("a", 1), self.suceso("b", 2, {"days": 1, "reason": "x"}, -1300, -1290))), 1)


class Idiomas(unittest.TestCase):
    """validar_idiomas: la ficha se traduce entera, cada fuente que cita tiene su página en ese idioma, y un tipo que
    data/languages.yaml da por completo pide el inglés en cada ficha (docs/ideas/ingles.md)."""

    LIBROS = [{"slug": "hechos", "num": 44, "name": "Hechos", "abbr": "Hch", "chapters": 28,
               "en": {"name": "Acts", "abbr": "Ac", "slug": "acts", "checked_on": "2026-10-03", "status": "verified"}},
              {"slug": "romanos", "num": 45, "name": "Romanos", "abbr": "Ro", "chapters": 16}]
    FUENTES = {"it-x": {"title": "X", "work": "Perspicacia", "url": "https://www.jw.org/es/biblioteca/libros/P/X/", "level": 1,
                        "en": {"title": "X", "work": "Insight on the Scriptures",
                               "url": "https://www.jw.org/en/library/books/Insight-on-the-Scriptures/X/"}},
               "it-y": {"title": "Y", "work": "Perspicacia", "url": "https://www.jw.org/es/biblioteca/libros/P/Y/", "level": 1},
               "hechos-16": {"title": "Hechos 16", "url": "https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/hechos/16/"},
               "romanos-1": {"title": "Romanos 1", "url": "https://www.jw.org/es/biblioteca/biblia/biblia-estudio/libros/romanos/1/"},
               "geo": {"title": "Bible Geocoding Data", "url": "https://github.com/openbibleinfo/Bible-Geocoding-Data", "level": 2}}

    def lugar(self, en=True, **cambios):
        o = {"id": "x", "_fichero": "data/places/x.yaml", "name": "Equis", "names": [{"name": "Equis", "en": {"name": "Ex"}}],
             "summary": "Un lugar.", "reason": "Perspicacia «X».", "sources": ["it-x", "hechos-16", "geo"],
             "links": [{"title": "Perspicacia: «X»", "url": "https://www.jw.org/es/biblioteca/libros/P/X/", "type": "perspicacia",
                        "en": {"title": "Insight: “X”", "url": "https://www.jw.org/en/library/books/Insight-on-the-Scriptures/X/"}}],
             "date": {"from": 49, "to": 49, "text": "c. 50 e.c."},
             "checked_on": "2026-10-03", "status": "verified"}
        if en:
            o["en"] = {"name": "Ex", "summary": "A place.", "reason": "Insight, “X”.", "checked_on": "2026-10-03", "status": "verified"}
        o.update(cambios)
        return o

    def errores(self, *lugares, completos=()):
        datos = {"books": self.LIBROS, "sources": self.FUENTES, "calendar": {}, "_origen_fuentes": {},
                 "languages": {"en": {"complete": list(completos)}}, "places": list(lugares)}
        out = []
        cuenta = validate.validar_idiomas(datos, out.append)
        return out, cuenta

    def test_una_ficha_entera_vale(self):
        e, cuenta = self.errores(self.lugar())
        self.assertEqual(e, [])
        self.assertEqual(cuenta["places"], 1)

    def test_sin_ingles_no_pide_nada(self):
        o = self.lugar(en=False)
        o["names"] = [{"name": "Equis"}]
        o["links"][0].pop("en")
        self.assertEqual(self.errores(o)[0], [])

    def test_falta_una_pareja(self):
        o = self.lugar()
        del o["en"]["summary"]
        e, _ = self.errores(o)
        self.assertEqual(len(e), 1)
        self.assertIn("x.yaml.summary: le falta su pareja", e[0])
        o = self.lugar()
        del o["names"][0]["en"]
        self.assertIn("names[0].name: le falta su pareja", self.errores(o)[0][0])

    def test_cada_parte_lleva_su_pareja(self):
        o = self.lugar(parts=[{"name": "Puerta", "note": "Una puerta.", "en": {"name": "Gate", "note": "A gate."}}])
        self.assertEqual(self.errores(o)[0], [])
        del o["parts"][0]["en"]["note"]
        e, _ = self.errores(o)
        self.assertEqual(len(e), 1)
        self.assertIn("parts[0].note: le falta su pareja", e[0])

    def test_un_bloque_dentro_sin_el_de_arriba_es_una_ficha_a_medias(self):
        e, _ = self.errores(self.lugar(en=False))
        self.assertEqual(len(e), 1)
        self.assertIn("la ficha se traduce entera", e[0])

    def test_la_fecha_que_se_escribe_sola_no_pide_pareja_y_la_otra_si(self):
        self.assertEqual(self.errores(self.lugar(date={"from": 49, "to": 49, "text": "c. 50 e.c."}))[0], [])
        e, _ = self.errores(self.lugar(date={"from": 49, "to": 49, "text": "primavera de 50 e.c."}))
        self.assertEqual(len(e), 1)
        self.assertIn("date.text: le falta su pareja", e[0])

    def test_una_fuente_sin_pagina_en_ingles(self):
        e, _ = self.errores(self.lugar(sources=["it-x", "it-y"]))
        self.assertEqual(len(e), 1)
        self.assertIn("'it-y' no tiene su página en 'en'", e[0])
        # Un capítulo se escribe solo si su libro ya tiene el slug en inglés.
        self.assertEqual(self.errores(self.lugar(sources=["hechos-16"]))[0], [])
        self.assertIn("'romanos-1' no tiene su página", self.errores(self.lugar(sources=["romanos-1"]))[0][0])

    def test_lo_que_no_es_pareja_ni_texto(self):
        o = self.lugar()
        o["en"]["disambiguation"] = "No es la otra."
        self.assertIn("no tiene disambiguation en español", self.errores(o)[0][0])
        o = self.lugar()
        o["en"]["lat"] = 1
        self.assertIn("no es un texto", self.errores(o)[0][0])
        o = self.lugar()
        o["names"][0]["en"]["status"] = "verified"
        self.assertIn("solo el bloque del primer nivel", self.errores(o)[0][0])

    def test_sello_y_direccion(self):
        o = self.lugar()
        del o["en"]["checked_on"]
        self.assertIn("falta checked_on", self.errores(o)[0][0])
        o = self.lugar()
        o["links"][0]["en"]["url"] = "https://www.jw.org/es/biblioteca/libros/P/X/"
        self.assertIn("no es una página de jw.org en ese idioma", self.errores(o)[0][0])

    def test_una_url_de_wol_solo_vale_si_la_espanola_tambien_es_de_wol(self):
        o = self.lugar()
        o["links"][0]["en"]["url"] = "https://wol.jw.org/en/wol/d/r1/lp-e/1200003467"
        e, _ = self.errores(o)
        self.assertEqual(len(e), 1)
        self.assertIn("es de wol.jw.org y la española es de www.jw.org", e[0])
        # Una nota de estudio vive en wol.jw.org en los dos idiomas: vale.
        o["links"][0]["url"] = "https://wol.jw.org/es/wol/d/r4/lp-s/1200003467"
        self.assertEqual(self.errores(o)[0], [])

    def test_una_abreviatura_inglesa_repetida_entre_libros(self):
        self.LIBROS = [self.LIBROS[0], dict(self.LIBROS[1], en={"name": "Romans", "abbr": "Ro", "slug": "romans",
                                                                 "checked_on": "2026-10-03", "status": "verified"})]
        self.assertEqual(self.errores(self.lugar())[0], [])
        self.LIBROS[1]["en"]["abbr"] = "Ac"
        e, _ = self.errores(self.lugar())
        self.assertEqual(len(e), 1)
        self.assertIn("la abreviatura 'Ac' en 'en' ya es de hechos", e[0])

    def test_el_slug_ingles_tiene_la_forma_del_espanol(self):
        self.LIBROS = [dict(self.LIBROS[0], en=dict(self.LIBROS[0]["en"], slug='acts/"x')), self.LIBROS[1]]
        e, _ = self.errores(self.lugar())
        self.assertTrue(any("slug 'acts/\"x' en 'en' no es un slug ASCII" in x for x in e), e)

    def test_una_lista_con_otro_largo(self):
        o = self.lugar(not_claimed=["Uno.", "Dos."])
        o["en"]["not_claimed"] = ["One."]
        self.assertIn("una lista de 2 frases", self.errores(o)[0][0])

    def test_un_tipo_completo_pide_cada_ficha(self):
        otro = self.lugar(en=False, id="y", _fichero="data/places/y.yaml")
        otro["names"] = [{"name": "Ye"}]
        otro["links"][0].pop("en")
        self.assertEqual(self.errores(self.lugar(), otro)[0], [])
        e, _ = self.errores(self.lugar(), otro, completos=["places"])
        self.assertEqual(len(e), 1)
        self.assertIn("data/places/y.yaml: data/languages.yaml da 'places' por completo", e[0])


class CargoDePeriodo(unittest.TestCase):
    """Un cargo que da un periodo con person lo deriva build.py: escrito además a mano en la persona sale dos veces."""
    @classmethod
    def setUpClass(cls):
        cls.datos = validate.load(HERE.parent / "data")

    def errores(self, rel):
        herodes = next(o for o in self.datos["people"] if o.get("id") == "herodes-el-grande")
        antes = list(herodes.get("relations") or [])
        herodes["relations"] = antes + ([rel] if rel else [])
        try:
            out = []
            validate.check_relations(self.datos, out.append, lambda *a: None)
            return [e for e in out if "ya da este cargo" in e]
        finally:
            herodes["relations"] = antes

    REY = {"type": "holds_office", "place": "judea", "office": "king", "inferred": False, "sources": ["lucas-1"],
           "reason": "Lu 1:5.", "checked_on": "2026-10-19", "status": "verified"}

    def test_sin_copia_no_hay_error(self):
        self.assertEqual(self.errores(None), [])

    def test_el_cargo_del_periodo_escrito_a_mano_es_error(self):
        e = self.errores(self.REY)
        self.assertEqual(len(e), 1, e)
        self.assertIn("el periodo herodes-el-grande ya da este cargo", e[0])

    def test_otro_cargo_u_otro_lugar_vale(self):
        for cambio in ({"place": "jerusalen"}, {"office": "governor"}):
            with self.subTest(cambio=cambio):
                self.assertEqual(self.errores(dict(self.REY, **cambio)), [])


def reading(monday, book, first, last):
    return {"monday": monday, "book": book, "first": first, "last": last}


class LecturaSemanal(unittest.TestCase):
    """data/weekly-reading.yaml: qué capítulos tocan cada semana."""
    REAL = yaml.safe_load((HERE.parent / "data" / "weekly-reading.yaml").read_text(encoding="utf-8"))
    # Las tres últimas semanas de 2027, que acaban Zacarías y dejan la lista en fin de año.
    END = [reading("2027-12-13", "zacarias", 9, 11), reading("2027-12-20", "zacarias", 12, 14),
           reading("2027-12-27", "malaquias", 1, 4)]

    def datos(self, weeks, **campos):
        s = {"sources": ["f"], "reason": "La tabla.", "checked_on": "2026-12-22", "status": "verified", "weeks": weeks}
        return {"books": LIBROS, "sources": {"f": {}}, "weekly_reading": {"schedules": [{**s, **campos}]}}

    def errores(self, weeks, **campos):
        out = []
        validate.check_weekly_reading(self.datos(weeks, **campos), out.append)
        return out

    def test_la_lista_de_verdad_vale_y_cubre_de_diciembre_de_2026_a_todo_2027(self):
        datos = {"books": LIBROS, "sources": {}, "weekly_reading": self.REAL}
        out = []
        validate.check_weekly_reading(datos, out.append)
        self.assertEqual(out, [])
        weeks = validate._weeks(datos)
        self.assertEqual((weeks[0]["monday"], weeks[-1]["monday"], len(weeks)), ("2026-12-21", "2027-12-27", 54))
        self.assertEqual([w["monday"] for w in weeks if "no_reading" in w], ["2027-03-22"])

    def test_una_lista_correcta_vale(self):
        self.assertEqual(self.errores(self.END), [])

    def test_cada_fallo_es_un_error(self):
        a, b, c = self.END
        for name, weeks, text in [
            ("falta una semana", [a, c], "lunes siguiente"),
            ("semana repetida", [a, a, b, c], "lunes siguiente"),
            ("un martes", [dict(a, monday="2027-12-14"), b, c], "debe ser un lunes"),
            ("un libro que no existe", [a, b, dict(c, book="malakias")], "no existe"),
            ("un capítulo que no existe", [a, b, dict(c, last=5)], "no existe"),
            ("capítulos al revés", [a, b, dict(c, first=4, last=1)], "no existe"),
            ("se salta un capítulo", [a, dict(b, first=13), c], "no sigue"),
            ("se salta un libro", [a, dict(b, book="malaquias", first=1, last=4), c], "no sigue"),
            ("no llega a fin de año", [a, b], "fin de año"),
            ("un motivo que no es de la lista", [a, b, {"monday": "2027-12-27", "no_reading": "fiesta"}], "sin lectura"),
            ("sin lectura y con capítulos", [a, b, dict(c, no_reading="memorial")], "sin lectura"),
        ]:
            with self.subTest(name):
                e = self.errores(weeks)
                self.assertTrue(e and any(text in x for x in e), e)

    def test_tras_una_semana_sin_lectura_el_orden_sigue(self):
        a, b, c = self.END
        sin = {"monday": "2027-12-20", "no_reading": "memorial"}
        self.assertEqual(self.errores([a, sin, dict(b, monday="2027-12-27")]), [])
        self.assertTrue(any("no sigue" in x for x in self.errores([a, sin, c])))

    def test_sin_fuente_es_error(self):
        self.assertTrue(any("sources" in x for x in self.errores(self.END, sources=[])))

    def test_una_tabla_sin_semanas_es_error_aunque_otra_las_tenga(self):
        for weeks in ([], None, "x"):
            datos = self.datos(self.END)
            datos["weekly_reading"]["schedules"].append({**datos["weekly_reading"]["schedules"][0], "weeks": weeks})
            out = []
            validate.check_weekly_reading(datos, out.append)
            self.assertTrue(any("weeks es una lista" in x for x in out), weeks)

    def test_avisa_con_menos_de_60_dias_y_nunca_es_un_error(self):
        datos, day = self.datos(self.END), validate.datetime.date   # la lista cubre hasta el 2 de enero de 2028
        self.assertIsNone(validate.weekly_reading_notice(datos, day(2027, 11, 4)))   # quedan 60
        self.assertIn("quedan 59 días", validate.weekly_reading_notice(datos, day(2027, 11, 5)))
        self.assertIn("quedan 0 días", validate.weekly_reading_notice(datos, day(2028, 6, 1)))
        self.assertNotIn("weekly_reading", validate.WARNING_CODES)


class ReglasTextoYFechas(unittest.TestCase):
    """Reglas nuevas de texto y fechas: límite de 40 palabras en campos extra, sin códigos internos,
    sin año cero ni fechas imposibles, ambos extremos en tramos mixtos, cálculo propio pendiente y
    sin nombrar a la comunidad salvo títulos oficiales de vídeos."""

    def _fecha(self, **kw):
        f = {"from": 33, "to": 33, "precision": "year", "approx": False,
             "type": "anchored", "chronology": "tnm", "text": "33 e.c."}
        f.update(kw)
        return f

    def test_limite_40_palabras_campos_nuevos(self):
        largo = " ".join(["palabra"] * 41)
        corto = " ".join(["palabra"] * 40)
        for campo in ("coord_note", "context_origin", "context_destination", "title", "question", "answer"):
            with self.subTest(campo=campo):
                err_largo, err_corto = [], []
                validate.textos_largos({campo: largo}, "ficha", err_largo.append)
                validate.textos_largos({campo: corto}, "ficha", err_corto.append)
                self.assertEqual(len(err_largo), 1, f"{campo} con 41 palabras debe fallar")
                self.assertEqual(err_corto, [], f"{campo} con 40 palabras debe pasar")

    def test_rechaza_anio_cero(self):
        for texto in ("0 e.c.", "0 a.e.c.", "c. 0 e.c."):
            with self.subTest(texto=texto):
                err = []
                validate.validar_fecha({
                    "from": 0, "to": 0, "precision": "year", "approx": False,
                    "type": "anchored", "chronology": "tnm", "text": texto,
                }, "ficha", err.append)
                self.assertTrue(any("año 0" in e for e in err), err)

    def test_rechaza_fechas_imposibles(self):
        for malo in ("2026-02-31", "2025-02-29", "2026-13-01", "2026-04-31"):
            with self.subTest(fecha=malo):
                err = []
                validate.validar_comun(
                    {"sources": ["mateo-1"], "reason": "Mt 1:1.", "status": "verified", "checked_on": malo},
                    "ficha", err.append, {},
                )
                self.assertTrue(any("checked_on" in e for e in err), err)
        err_ok = []
        validate.validar_comun(
            {"sources": ["mateo-1"], "reason": "Mt 1:1.", "status": "verified", "checked_on": "2026-02-28"},
            "ficha", err_ok.append, {},
        )
        self.assertEqual(err_ok, [])

    def test_varios_dias_seguidos(self):
        for detalle, vale in (({"month": "nisan", "day": 14, "to_day": 15}, True), ({"month": "nisan", "day": 14, "to_day": 14}, False),
                              ({"month": "nisan", "day": 14, "to_day": 31}, False), ({"month": "nisan", "to_day": 15}, False)):
            with self.subTest(detalle=detalle):
                err = []
                validate.validar_fecha(self._fecha(detail=detalle), "ficha", err.append, {"nisan"})
                self.assertEqual(not any("to_day" in e for e in err), vale, err)

    def test_tramo_mixto_comprueba_ambos_extremos(self):
        err_mal = []
        validate.validar_fecha(
            {"from": -30, "to": 14, "precision": "range", "approx": False,
             "type": "anchored", "chronology": "tnm", "text": "31 a.e.c.-15 e.c."},
            "ficha", err_mal.append,
        )
        self.assertTrue(any("15" in e for e in err_mal), err_mal)
        err_ok = []
        validate.validar_fecha(
            {"from": -30, "to": 14, "precision": "range", "approx": False,
             "type": "anchored", "chronology": "tnm", "text": "31 a.e.c.-14 e.c."},
            "ficha", err_ok.append,
        )
        self.assertEqual(err_ok, [])

    def test_fecha_con_cuenta_nuestra_no_puede_ser_verified(self):
        f = self._fecha(type="narrative", note="Cuenta nuestra: doce meses después.")
        err_v = []
        validate.validar_fecha(f, "data/events/otro.yaml", err_v.append, estado="verified")
        self.assertTrue(any("cálculo nuestro" in e for e in err_v), err_v)
        err_p = []
        validate.validar_fecha(f, "data/events/otro.yaml", err_p.append, estado="pending")
        self.assertEqual(err_p, [])

    def test_acepta_ids_y_codigos_conocidos_y_rechaza_desconocidos(self):
        ids_conocidos = {"david-se-refugia-con-akis", "monte-moria", "lucas-2"}
        # Conocidos: deben pasar (build.py los expande al publicar).
        for texto in (
            "Suceso ancla: david-se-refugia-con-akis.",
            "Fecha del suceso david-se-refugia-con-akis (tabla A7-G y estudio 3).",
            "El libro jy (cap. 40) y la lámina B12-A.",
            "La puerta va en monte-moria.",
            "Fecha del suceso anterior.",
            "Según el estudio  3.",
        ):
            with self.subTest(conocido=texto):
                err = []
                validate.validar_texto_visible({"reason": texto}, "ficha", err.append, ids_conocidos)
                self.assertEqual(err, [], f"Debía aceptar: {texto}")
        # Desconocidos: deben fallar.
        for texto in (
            "Suceso ancla: suceso-que-no-existe.",
            "Fecha del suceso otro-suceso-inventado.",
            "Referencia a la tabla A99.",
            "Según el estudio 99.",
            "Ver id-fantasma-inexistente en el relato.",
            "La puerta va en monte-moira.",
        ):
            with self.subTest(desconocido=texto):
                err = []
                validate.validar_texto_visible({"reason": texto}, "ficha", err.append, ids_conocidos)
                self.assertEqual(len(err), 1, f"Debía rechazar: {texto}")
        # Lo que build.py también expande: el historial y lo que no afirmamos.
        for ficha in ({"history": [{"change": "Suceso ancla: suceso-que-no-existe."}]}, {"not_claimed": ["Ver la tabla A99."]}):
            err = []
            validate.validar_texto_visible(ficha, "ficha", err.append, ids_conocidos)
            self.assertEqual(len(err), 1, ficha)

    def test_el_titulo_de_un_enlace_no_lleva_codigos(self):
        # build.py no expande los enlaces: el código llegaría a quien lee.
        for titulo, fallos in (("B3 El éxodo de Egipto", 1), ("Mapa de monte-moria", 1), ("El éxodo de Egipto", 0)):
            err = []
            validate.validar_texto_visible({"links": [{"type": "bible", "title": titulo}]}, "ficha", err.append, {"monte-moria"})
            self.assertEqual(len(err), fallos, err)

    def test_rechaza_nombres_de_campo_en_la_prosa(self):
        for texto, fallos in (
            ("El texto no dice dónde: present vacío.", 1),
            ("Sin narrative_order: no tiene fecha propia.", 1),
            ("La relación pasa a inferred: false y va en lived_in.", 2),
            ("build.py ordena por serie.", 1),
            ("Ni el sitio ni validate.py leen esa forma.", 1),
            ("Fecha: cuenta nuestra en date.note.", 1),
            ("Van en dos fichas con mismo_que pendiente; same_as, born_in, buried_in y checked_on siguen.", 5),
            ("Present queda vacío.", 1),
            ("Narrative_order no cambia.", 1),
            ("El niño no tiene ficha, así que roles va vacío.", 1),
            ("Quien muere no va en roles.", 1),
            ("El campo roles está vacío.", 1),
            ("Sin roles: no actuó en el suceso.", 1),
            ("En la ficha, roles: ninguno.", 1),
            ("Cumplió varios roles en el templo.", 0),
            ("Tuvo a la vez los roles de rey y de juez.", 0),
            ("Se presentó ante el rey; el reasonable no es español, pero no es un campo.", 0),
            ("El texto no dice dónde estaba.", 0),
            ("Ver https://example.org/places/present?after=1.", 0),
        ):
            for ficha in ({"reason": texto}, {"history": [{"change": texto}]}):
                with self.subTest(ficha=ficha):
                    err = []
                    validate.validar_texto_visible(ficha, "ficha", err.append, set())
                    self.assertEqual(len(err), fallos, err)
        # Las notas de la cobertura no se publican.
        err = []
        validate.validar_texto_visible({"note": "Sus ciudades van en mentions."}, "data/coverage/x.yaml", err.append, set())
        self.assertEqual(err, [])

    def test_rechaza_nombre_comunidad_salvo_videos_oficiales(self):
        for texto in (
            "Según los testigos de Jehová en su revista.",
            "Índice de las publicaciones Watch Tower 1986-2026",
        ):
            with self.subTest(texto=texto):
                err = []
                validate.validar_sin_comunidad({"reason": texto}, "ficha", err.append)
                self.assertEqual(len(err), 1, f"Debía rechazar: {texto}")
        for ficha in ({"not_claimed": ["Que los testigos de Jehová lo afirmen."]}, {"quiz": [{"options": ["Los testigos de Jehová"]}]}):
            err = []
            validate.validar_sin_comunidad(ficha, "ficha", err.append)
            self.assertEqual(len(err), 1, ficha)
        # Frase bíblica singular (Is 43:10) pasa.
        err_bib = []
        validate.validar_sin_comunidad(
            {"note": "Israel, su siervo, es testigo de Jehová."},
            "data/coverage/isaias.yaml", err_bib.append,
        )
        self.assertEqual(err_bib, [])
        # El título oficial de un vídeo pasa en su enlace; en cualquier otro enlace, no.
        for tipo, fallos in (("video", 0), ("external", 1)):
            err_v = []
            validate.validar_sin_comunidad({"links": [{"type": tipo, "title": "Los testigos de Jehová: una historia de fe viva"}]},
                                           "ficha", err_v.append)
            self.assertEqual(len(err_v), fallos, tipo)


class PruebaEnlaces(unittest.TestCase):
    def comprobar(self, respuestas):
        with mock.patch.object(validate.time, "sleep"), \
                mock.patch.object(validate, "estado_enlace", side_effect=lambda u: respuestas[u].pop(0)):
            return validate.comprobar_enlaces(list(respuestas))

    def test_un_corte_de_un_momento_no_es_un_enlace_roto(self):
        self.assertEqual(self.comprobar({"a": [200], "b": ["URLError: reset", 200]}), [])

    def test_un_enlace_que_falla_dos_veces_esta_roto(self):
        self.assertEqual(self.comprobar({"a": [404, 404], "b": [200]}), ["a -> 404"])


if __name__ == "__main__":
    unittest.main()
