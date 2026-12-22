# Hoja de ruta

Construimos por rebanadas completas y publicamos cada una cuando está entera. v0, v1 y v2 están hechas, y con ellas lo que antes estaba en «Más adelante». El orden de lo que queda puede cambiar según lo que se esté leyendo.

## Lo que hay ahora

Las cifras cambian con cada compilación, así que no se copian aquí. La portada del [registro de investigación](investigacion/registro/index.md) cuenta las fichas de cada tipo en cada `python3 scripts/build.py`, y las insignias del README las leen de `stats.json` del sitio. Lo que sigue en `pending` está marcado en la columna «Estado» de cada registro y explicado en [Qué queda](#qué-queda).

## v0: los viajes y las cartas de Pablo (hecha)

- Datos verificados en wol.jw.org: los tres viajes misionales, la visita a Jerusalén del 49, la custodia en Cesarea, el viaje a Roma, las catorce cartas, los compañeros de viaje, los emperadores Claudio y Nerón y el procónsul Galión.
- Mapa antiguo propio y mapa actual, con conmutador.
- Cursor de tiempo único, línea de tiempo con zoom y reproducción, marcador de Pablo interpolado sobre la ruta.
- Cartas como arcos con ficha doble, de origen y de destino.
- Fichas con «Por qué lo decimos», fuentes, fecha de consulta y vídeos de jw.org que mencionan el lugar.
- Búsqueda por nombre y por pasaje, con la cronología de la entidad resaltada.
- Estado en la dirección para compartir una vista.
- Compilación a `data.json` y SQLite, validación y comprobación de enlaces en CI, despliegue en GitHub Pages.

## v1: Pedro y el libro de Hechos completo (hecha)

- **Pedro de punta a punta.** Sus sucesos de Hechos 1 a 12, sus dos cartas escritas en Babilonia y lo que no afirmamos (Pedro en Roma, el año de su muerte). Tiene su recorrido guiado de 16 paradas.
- **Todo Hechos.** 83 sucesos ordenados por capítulo y versículo, con Pablo y sin él: Esteban, Felipe, Cornelio, el concilio de Jerusalén, el motín de Éfeso, el naufragio. Los primeros y los últimos años de Pablo van como dos viajes nuevos.
- **Cartas de otros escritores.** Santiago, 1 y 2 Pedro, 1, 2 y 3 Juan, Judas y Apocalipsis, con su escritor. Las cartas llevan destinatarios, portadores y las personas que nombran.
- **Grafo de personas.** Quién viaja con quién, quién es pariente de quién y quién escribe a quién, siempre en la fecha del cursor. La vista de conexión encuentra hasta tres caminos entre dos personas, por ejemplo de Loida a Pablo.
- **Carriles configurables.** Cada persona puede tener su carril en la línea de tiempo y la selección se guarda en la dirección. Hay también carriles de imperios, emperadores, reyes, gobernadores y sumos sacerdotes.

## v2: la vida de Jesús e Israel bajo medos y persas (hecha)

- **Los cuatro evangelios en armonía.** Cada fila de la tabla A7 de la TNM de estudio, de A7-A a A7-H, tiene al menos un suceso con los pasajes de los cuatro evangelios: 128 en total. La última semana va día a día de nisán, y tiene su recorrido de 18 paradas hasta Pentecostés.
- **Judá bajo los medos y los persas.** De Daniel llevado a Babilonia en 617 a.e.c. a Nehemías en 443: 24 personas, sus reinados y el recorrido «De Babilonia a Jerusalén» en ocho paradas. Con el cursor en 520 a.e.c., Jerusalén da Zorobabel, Josué, Ageo y Zacarías.
- **Babilonia a lo largo de los siglos.** De Nemrod a las ruinas, con Alejandro, los seléucidas, los partos y la colonia judía. La ficha tiene una tira con toda la historia de la ciudad y separa lo que dice la Biblia de lo que dice la historia.
- **Lugares inciertos con candidatos.** Edén, Ararat, Sinaí, el cruce del mar Rojo, Gólgota, Emaús y otros 23 lugares llevan candidatos, cada uno con su estado y su base. En el mapa no se dibujan hasta que se abren, o se abre algo que los usa: entonces sale un «?» pequeño donde lo propone la fuente.
- **Nombres por época.** El nombre que se ve cambia con la fecha: Afec y Antípatris, Luz y Betel.
- **Cortina** entre el mapa antiguo y el actual, también en el móvil.

## Lo que estaba en «Más adelante» (hecho)

- **Reyes de Judá e Israel.** 43 reyes con su reinado, 16 profetas con su época de actividad y la destrucción de 607 a.e.c. con la fecha secular 587/586 como nota. La línea de tiempo los pone en paralelo, y la sincronía responde quién había en un lugar en la época de un rey.
- **Recorridos guiados.** Son cuatro: «De Babilonia a Jerusalén», «La última semana», «Pedro» y «Cartas y ciudades». Cada uno tiene preguntas de repaso, paradas de «no sabemos» y una hoja para imprimir.
- **Modo presentación.** Pantalla completa, letra grande y avance con flechas o con mando, para tablet o televisor. Hay también un modo reunión.
- **El marco.** Nueve eras, de Adán a la congregación cristiana, las seis potencias de Daniel 2 y los once emperadores de Augusto a Domiciano.
- **Vídeos por pasaje y por persona.** Además de los lugares, cada capítulo enlaza a los vídeos de jw.org que lo citan, en su ficha y en el modo lectura. La ficha de persona enseña también los suyos. Qué lleva cada lista está en [videos-jw.md](https://github.com/GeiserX/biblical-atlas/blob/main/docs/investigacion/videos-jw.md).

## La página «Acerca de» y el calendario (hecho)

- **La portada del mapa, sin jerga.** Arriba solo queda lo que hace falta para leer. En el mapa, la atribución que piden las licencias, corta y con un enlace «Créditos». Las marcas «Nivel 1» y «N1» pasan a ser un punto lleno (la Biblia o una publicación que la explica) o un aro (otra fuente que acompaña), con el nombre en el texto emergente. «Cronología TNM» pasa a la ayuda de la fecha. Las fuentes y «Por qué lo decimos» siguen en cada ficha.
- **[`acerca.html`](https://biblical-atlas.geiser.cloud/acerca.html).** Qué es el proyecto y qué no es, cómo se lee, cómo tratamos las fuentes (cada dato enlaza a su fuente y dice por qué, gana la publicación más reciente, lo incierto se ve incierto) y las gracias a quienes ponen los datos y los enlaces: wol.jw.org y jw.org, OpenBible.info, Natural Earth, los datos de elevación, OpenFreeMap, OpenMapTiles, OpenStreetMap, MapLibre y las letras, cada uno con su licencia. Cierra con la licencia GPL-3.0 y cómo proponer una corrección.
- **Nuestros meses y los hebreos, a la vez.** A escala de meses y de días la línea de tiempo enseña dos filas alineadas: nuestros meses (el calendario gregoriano aplicado hacia atrás, solo para orientar) y los meses hebreos, de luna nueva a luna nueva, con Veadar los años que lo llevan. A escala de días hay además una fila de fiestas. Un selector elige «Ambos», «Nuestros» o «Hebreos», y la fecha de arriba da las dos: «c. 14 de nisán de 33 e.c. · marzo-abril».
- **Los nombres de los meses cambian con la época.** Antes del exilio la línea dice Abib, Ziv, Etanim y Bul; después, Nisán, Iyar, Tisri y Hesván. Los meses que la Biblia de antes del exilio solo numera van en cursiva, con la nota.
- **[`calendario.html`](https://biblical-atlas.geiser.cloud/calendario.html).** El mes lunar y Veadar, el año sagrado desde Nisán y el civil desde Tisri, el año antes del éxodo, el día de puesta a puesta de sol, los calendarios juliano y gregoriano, y los de Egipto y Babilonia, que la Biblia nombra. Cada hecho lleva su fuente y «Por qué lo decimos». Una tabla da los trece meses con sus nombres por época, su equivalencia aproximada, sus fiestas y el tiempo del campo.

## Qué queda

### Ideas que dejamos fuera, y por qué

Del [catálogo de ideas](https://github.com/GeiserX/biblical-atlas/blob/main/docs/ideas/catalogo-de-ideas.md), quedaron fuera de esta tanda las que dependen de datos o licencias que no tenemos:

- **jw.org no da el dato.** Fronteras y tinte de imperio (M-04, M-05) y costas antiguas (M-06). Un polígono inventado rompe la regla de no dibujar lo que no sabemos.
- **Dependen de ritmos supuestos o de datos que no tenemos.** Distancias y días de viaje (M-18, M-19, A-13), temporada de navegación (M-21), perfil de altitud (M-22), vista inclinada (M-24) y la lectura semanal (A-03).
- **Licencia sin confirmar.** Las calzadas de Itiner-e (M-08) y las imágenes con crédito (F-13), que piden revisar foto a foto.
- **Piden un tipo o una relación nueva con fuentes delicadas.** Genealogías en árbol (G-08), profecía y cumplimiento (G-13) y congregaciones como nodos (G-15, G-18, G-19).
- **Riesgo de copiar.** El glosario (F-12) son definiciones de texto.
- **GitHub Pages no enruta rutas.** Direcciones y páginas por entidad (B-09, B-13). El `#` ya comparte la vista.
- **Van después.** Juegos y modos para niños y para grupos (A-06, A-07, A-08, A-10, A-14, A-15, A-17), fichas apiladas y comparación (F-15, F-16), QR (B-14), paleta de órdenes (B-16) y búsqueda por rango y región (B-17).

### Trabajo abierto

- **El modelo de relaciones.** El núcleo está en inglés y cada relación tiene su vocabulario, su clave con fecha y su `checked_on`. Quedan avisos en [`scripts/avisos-presupuesto.txt`](https://github.com/GeiserX/biblical-atlas/blob/main/scripts/avisos-presupuesto.txt): 26 relaciones sin pasaje (`no_reference`), 2 compañías sin palabra ni fecha (`bare_company`), 3 `unlisted_caption`, 1 `kin_without_word` y 1 `shared_point`. Los demás códigos están a 0.
- **Idiomas.** El sitio ya tiene la capa de traducción (`js/language.js`, `data.en.json`, `i18n/en.js`), en prototipo; falta completar la traducción de las fichas y de la interfaz antes del lanzamiento. El plan para veinte idiomas está en [idiomas.md](https://github.com/GeiserX/biblical-atlas/blob/main/docs/ideas/idiomas.md).
- **Discursos en su lugar (A-18).** Los discursos ya están tipados en los datos (`type: speech`, papel `spoke`); falta que el sitio los muestre como vista propia.
- **Hallazgos y SQLite.** La ficha de hallazgo aún no enseña `kept_at` (ningún hallazgo lo usa todavía). La base SQLite no guarda todavía los nombres de los meses por época ni los hechos de «El calendario».

### Hechos pendientes

- Tres fechas calculadas por nosotros: Ester reina (489 a.e.c.), el decreto de Hamán (484) y el decreto de Ciro hallado en Ecbátana (c. 520-519).
- La fecha de la inscripción de Poncio Pilato, sacada de su gobierno.
- Perea: Perspicacia no tiene artículo y la zona es un cálculo nuestro.
- Dos paradas de los últimos años de Pablo, Creta y Nicópolis, cuyo orden no es seguro.

### Revisión anual

Una vez al año, lo que [`scripts/review.py`](https://github.com/GeiserX/biblical-atlas/blob/main/scripts/review.py) marque como leído hace más de un año se vuelve a leer, y los índices de vídeos se regeneran con los subtítulos nuevos.
