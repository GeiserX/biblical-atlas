# Desarrollo

Cómo compilar, validar y proponer un cambio. Las reglas de la casa, completas, están en [CONTRIBUTING.md](https://github.com/GeiserX/biblical-atlas/blob/main/CONTRIBUTING.md); aquí va lo que se ejecuta.

## Compilar y comprobar

Python 3.12 o más nuevo y PyYAML:

```bash
pip install -r requirements.txt
python3 scripts/build.py          # data/ -> site/data.json, site/data.js, los dos trozos, site/stats.json, site/sw-manifest.js, dist/ y docs/investigacion/registro/
python3 scripts/validate.py       # esquema, fuentes, fechas, calendario; 0 errores y avisos dentro del presupuesto
python3 scripts/validate.py --links   # y además cada URL (lento: medio segundo por petición)
python3 scripts/review.py --fail  # lo que lleva más de un año sin releer
python3 -m http.server -d site    # y abrir http://localhost:8000
```

Los avisos (`AVISO [código]`) señalan lo que pide leer el texto y no bloquean, pero tienen un presupuesto: [`scripts/avisos-presupuesto.txt`](https://github.com/GeiserX/biblical-atlas/blob/main/scripts/avisos-presupuesto.txt) dice cuántos admite cada código. `validate.py` lo aplica siempre, en local y en el CI: si un código pasa de su número sale con 1 y escribe los avisos de ese código para encontrar el nuevo; si se queda por debajo, pide bajar el número. Quien arregla un aviso baja su número en el mismo cambio; el número nunca se sube para dejar pasar uno nuevo. Un código que no está en el fichero admite 0. Un código que ya es error (`PROMOTED` en `validate.py`) no va en el fichero: `validate.py` lo rechaza. `--budget FICHERO` lee otro presupuesto.

Las pruebas de los scripts:

```bash
python3 scripts/test_build.py
python3 scripts/test_publish.py
python3 scripts/test_apply.py
python3 scripts/test_validate.py
python3 scripts/migration/test_migrate.py
python3 scripts/test_video_lists.py
python3 scripts/bible_coverage.py
```

Las pruebas del sitio (`tests/site/`) abren el sitio en un Chromium de verdad. En cada PR y en cada push a `main` las corre `sitio.yml` en los runners de GitHub, sobre una sola compilación: un trabajo compila, prepara lo que se publica ([Lo que se publica](#lo-que-se-publica)) y lo sube entero, y once lo bajan y se reparten las pruebas por su duración, escrita en [`site-ci.mjs`](https://github.com/GeiserX/biblical-atlas/blob/main/.github/scripts/site-ci.mjs) (`seconds`). Un fichero de prueba nuevo se añade ahí con sus segundos; sin ellos, el CI falla. Si el contenido es el mismo que el de una ejecución completa y en verde de `main`, solo corre una prueba de humo; lanzada a mano corre siempre entera. Si una prueba falla, se repite para guardar sus trazas, pero el trabajo sigue en rojo, y las trazas de Playwright quedan en el artefacto `trazas-<n>-<intento>` del trabajo que falló (n, su número en la matriz), y se abren con `npx playwright-core show-trace <fichero>.zip`. Llevan capturas de pantalla, porque el mapa se pinta en un canvas que las instantáneas del DOM no guardan: las de `timeline-marks` pueden pasar de 1 GB. Para correrlas en local, tras `build.py`:

```bash
npm install --prefix /tmp/pw playwright-core@1.63.0 @axe-core/playwright@4.13.0 axe-core@4.13.0
node /tmp/pw/node_modules/playwright-core/cli.js install --only-shell chromium
export PLAYWRIGHT_CORE=/tmp/pw/node_modules/playwright-core PLAYWRIGHT_MODULE_DIR=/tmp/pw/node_modules
node --test --test-concurrency=1 --import ./tests/site/content-types.mjs tests/site/notes.test.mjs   # un fichero; tests/site/*.test.mjs, todos
```

Así corren contra `site/`, tal como está. `first-load.test.mjs` cuenta lo que baja la primera visita y necesita lo publicado: prepáralo con `publish.py` y pon su carpeta en `BE_SITE_DIR`.

[`accesibilidad.test.mjs`](https://github.com/GeiserX/biblical-atlas/blob/main/tests/site/accesibilidad.test.mjs) pasa axe-core, con las reglas de WCAG 2.2 A y AA, por cada vista del sitio: la portada, las fichas, la línea, el grafo, «El capítulo en el mapa», un recorrido, la búsqueda, un pasaje sin coincidencias, el aviso de un enlace a un pasaje que no se lee, un lugar de sitio incierto, el calendario y «Acerca de», a 1440 × 900 y a 430 × 932, en claro, con el navegador pidiendo un tema oscuro y en el modo reunión. Falla con cualquier hallazgo que no esté en su lista `ALLOW`, y cada entrada de esa lista dice por qué está y qué comprueba la página antes de dejarlo pasar. Mide también el contraste que axe no decide, el de las tarjetas que flotan sobre el mapa, y el de las marcas que no son letras pero dicen algo (`MARKS`: el «·» de una celda vacía del calendario), contra 3:1. Si una regla de axe se rompe en un elemento (target-size lo hace con una marca que otras tapan del todo), ese elemento cuenta como hallazgo y la regla se repite sin él: una regla rota no deja la vista sin mirar. La excepción de las marcas del mapa tapadas guarda su tamaño, no que dos zonas se pisen; axe acepta una diana pequeña con 24 px libres alrededor, así que otra prueba mide cada marca que recibe clics contra 24 × 24. `BE_AXE_REPORT=<fichero>` escribe cada hallazgo, permitido o no, para revisarlos.

[`tema-oscuro.test.mjs`](https://github.com/GeiserX/biblical-atlas/blob/main/tests/site/tema-oscuro.test.mjs) recorre en el modo reunión cada superficie del sitio, de la portada al aviso de versión nueva, a 1440 y a 430 de ancho. Lee cada elemento dos veces en la misma página, en oscuro y en claro, y falla si en oscuro queda claro un fondo que ya era claro en claro (el mismo valor o una variable cuyo valor oscuro sigue siendo claro), salvo un relleno claro con letra oscura a 4,5:1; si queda un borde o un halo con el valor claro; si un texto baja de 4,5:1 (3:1 el grande), también el de una píldora o una caja sobre el mapa; o si una forma se funde con el fondo. Bajo un filtro `brightness()` mide los colores tal como se pintan. Los colores que cambian con el tema son variables de `site/kit/tokens.css`, con su valor oscuro en el bloque `.be-reunion` del mismo fichero: un color nuevo va ahí, no en una regla suelta. `BE_TEMA_SHOTS=<carpeta>` guarda una captura de cada superficie en oscuro y en claro; `BE_TEMA_REPORT=<fichero>`, cada hallazgo.

`content-types.mjs` da a los servidores de las pruebas el tipo de los `.mjs` y del manifiesto; sin él, el navegador rechaza el módulo de MapLibre y el sitio abre sin mapa.

El sitio aloja MapLibre GL JS 6.11.2 en `site/vendor/maplibre-gl/` junto a su licencia (`LICENSE.txt`); ni el sitio ni las pruebas usan un CDN. Desde `file://` el navegador no deja cargar módulos, así que `js/maplibre-load.js` pide allí `maplibre-gl-file.js`, la misma biblioteca como script clásico. La escribe [`scripts/bundle-maplibre.mjs`](https://github.com/GeiserX/biblical-atlas/blob/main/scripts/bundle-maplibre.mjs).

Un fichero detrás de otro: cada uno abre su navegador. Todas juntas tardan unos 50 minutos en una sola máquina. Los presupuestos de tiempo de `timeline-marks` se midieron en un Mac mini; en una máquina más lenta, `BE_TIME_SCALE_PINTADO=<n>` multiplica el de pintar los carriles y `BE_TIME_SCALE_ARRASTRE=<n>` el de un fotograma de arrastre. `BE_TIME_SCALE=<n>` es el valor de los dos cuando no se dan. El CI usa 3 para pintar y 4 para arrastrar.

`build.py --out DIR` escribe en otra carpeta sin tocar `site/`, `dist/` ni `docs/`; `build.py --data DIR` y `validate.py --data DIR` leen otra copia de `data/`. El sitio carga esa copia con `index.html?datos=_local/<nombre>/data.json`. Cada script está explicado en [`scripts/README.md`](https://github.com/GeiserX/biblical-atlas/blob/main/scripts/README.md).

## Lo que se publica

`site/` funciona tal cual, con un servidor local o desde `file://`, sin ningún paso más que `build.py`. Lo que se publica pasa antes por [`scripts/publish.py`](https://github.com/GeiserX/biblical-atlas/blob/main/scripts/publish.py), que copia `site/` a otra carpeta y cambia dos cosas:

- **Un CSS y un JS.** Los estilos y los scripts que nombra la cabecera de `index.html` van juntos, en el mismo orden, en `css/app.<huella>.css` y `js/app.<huella>.js`, minimizados con esbuild. Los que corren antes de pintar van escritos dentro de `index.html`, y la página solo admite ese código en línea: lleva su huella SHA-256 en la política de seguridad. Eran 45 ficheros, y en el teléfono los datos les quitaban la línea. La huella sale del contenido: una página nunca corre con el código de otra versión que el navegador tenía guardado.
- **Una ficha, un fichero.** `cards/<tipo>-<id>.json` lleva los textos que lee la ficha de una persona, un lugar o un suceso: los suyos, los de quien la nombra o nombra ella y los de sus fuentes. La mitad pesa menos de 3 KB. Un enlace a una ficha pide el suyo a la vez que el núcleo, y una ficha que se abre antes de que llegue el detalle, por ejemplo con un toque en la portada, pide el suyo al abrirse. Si no llega en 8 segundos, sus textos vienen con el detalle. El detalle entero baja después del mapa.

```bash
npm install --ignore-scripts --prefix /tmp/esbuild esbuild@0.28.2
python3 scripts/publish.py --esbuild /tmp/esbuild/node_modules/.bin/esbuild --out /tmp/publicado
```

`sitio.yml` prueba esa copia y `pages.yml` publica esos mismos ficheros, sin hacer otra. `publish.py` rechaza cualquier otra versión de esbuild. Un script o un estilo nuevo se añade a la cabecera de `index.html`, y entra solo. Los estilos no pueden llevar `@import`.

**Un despliegue a mitad de una visita.** El navegador puede guardar la página diez minutos. Si sus ficheros con huella ya no están, o si el detalle de los datos es de otra versión que el núcleo, `js/fresh.js` carga la página otra vez: una sola vez cada diez minutos y por pestaña. Guarda antes la dirección y lo que se estaba escribiendo. Si sigue igual, la página lo dice y deja el botón «Volver a intentarlo» hasta que una carga salga bien, también cuando lo que falta son los estilos.

**Lo que baja al abrir.** `js/data-preload.js` pide el núcleo de los datos desde la cabecera, con prioridad baja, sin esperar a la aplicación, que va con prioridad alta. La portada contesta sin el mapa: `js/maplibre-load.js` trae MapLibre cuando el mapa va a verse, `videos.json` llega con la primera ficha de un lugar y cada relieve cuando se dibuja. Lo que se toca, se escribe o se busca en la portada antes de que llegue la aplicación no se pierde: `js/early.js` cambia la dirección en el acto, como un enlace, y dice «Abriendo el mapa…». La aplicación abre la dirección que encuentra al arrancar, así que Atrás y recargar funcionan también antes. Una búsqueda va en `#q=<texto>`. Las letras propias bajan después de los datos (`js/fonts.js`); hasta entonces el texto sale en una letra del sistema ajustada al mismo ancho (`kit/tokens.css`). Quien mide un texto al arrancar pasa por `BE.conLetra`, que lo mide otra vez con la letra puesta. Si la biblioteca del mapa no llega en 30 segundos, el sitio lo dice y pone un botón. El mapa antiguo no espera al estilo de OpenFreeMap, que solo se pide con el mapa actual o la cortina. [`first-load.test.mjs`](https://github.com/GeiserX/biblical-atlas/blob/main/tests/site/first-load.test.mjs) cuenta peticiones y KB en la portada y en un enlace a una ficha, con un tope para cada uno, y comprueba que la ficha pintada con su fichero es la que pinta el detalle entero.

## Los trozos de los datos

`build.py` escribe los datos enteros en `data.json` y, para el sitio, partidos en dos trozos. `data.json` no cambia: lo leen el servidor MCP y quien quiera los datos. El sitio no lo descarga. Abre con el núcleo y pide el detalle cuando hace falta ([`site/js/data-chunks.js`](https://github.com/GeiserX/biblical-atlas/blob/main/site/js/data-chunks.js)).

| Fichero | Qué lleva | Cuándo lo pide el sitio |
|---|---|---|
| `data.core.json` | Lo que pintan el mapa, la línea de tiempo y la portada. Los lugares con sus puntos, candidatos y formas. Las personas con sus nombres, fechas y relaciones, de cada relación solo `tipo`, `persona`, `lugar`, `fecha`, `deducido` y `estado`, y nada de las que no llevan lugar ni fecha. Los viajes con sus paradas. Los sucesos con sus fechas, lugares y personas. Los periodos, las cartas, los hallazgos, los recorridos, los libros, el calendario y la cobertura, enteros. De cada fuente, `nivel`, y también `titulo` y `obra` de las que proponen la zona de un lugar desconocido (`according_to`), que nombran la leyenda y las etiquetas del mapa. Y tres claves que `data.json` no tiene: `cifras`, las dos cifras de las fuentes de la portada, ya contadas; `version`, la huella de los datos, que va también en el detalle; y `first_book` de cada persona, el primer libro que la nombra, con el que el cursor va a la misma fecha antes y después del detalle. | Al arrancar. |
| `data.detail.json` | Los textos de las fichas: `razon`, `historial`, `enlaces`, `consultado` y `checked_on`. De las personas, también `resumen`, `desambiguacion`, `no_confundir_con`, `no_afirmamos`, `perspicacia`, `offices` y `fuentes`. De los sucesos, `resumen`. De los lugares, la nota de cada nombre, `resumen`, `no_afirmamos` y las coordenadas citadas (`coord_nota`, `coord_url`, `coord_fuente`). De los viajes, `resumen`. El resto de cada relación: verbos, referencia, palabra y razón. El resto de cada fuente: título, obra, enlace y fechas, salvo lo que el núcleo guarda para el mapa. | A la vez que el núcleo si la dirección ya abre el grafo, la conexión, un pasaje (`#p=`) o una ficha sin fichero propio en `cards/`, y entonces el sitio arranca con los dos, o con el núcleo solo si el detalle tarda más de un segundo tras él, y la ficha dice «Cargando…»: si el mapa arrancara antes, sus descargas se repartirían la línea con el detalle y la ficha tardaría más. Si no, la primera vez que lo necesita una ficha, el grafo, la conexión o la búsqueda, al entrar en una caja de búsqueda o, tras el arranque, con lo primero que pase: el mapa termina de cargar su estilo, queda quieto o pasan tres segundos desde que llegó MapLibre (en la portada, desde el arranque). Un mapa que no para de moverse nunca queda quieto, pero carga; uno cuyo estilo no llega no hace ninguna de las dos cosas, y para ese está el tope. Una sola vez. |

La ficha de `cards/` solo se usa si su `version` es la del núcleo; si no, o si no llega en un segundo, el mapa arranca sin ella y la ficha dice «Cargando…» hasta que llega una de las dos cosas, su fichero o el detalle. Con el detalle ya guardado por el service worker no se pide. Una ficha, el grafo o la conexión dicen «Cargando…» mientras llega el detalle. «Mientras tanto» sale sin su resumen y lo añade. «Ahora mismo», sin nada elegido, no espera: se pinta con el núcleo y otra vez cuando llega el detalle. La búsqueda no espera: contesta con el núcleo y rehace la lista al llegar el detalle, que añade la línea que distingue dos filas del mismo nombre. El detalle se une sobre los mismos objetos del núcleo: un objeto clave a clave, una lista posición a posición, y un `null` del detalle no aporta nada.

**Un campo nuevo.** Va al núcleo sin hacer nada, y el sitio lo tiene desde el arranque. Va al detalle si se añade a `DETAIL_KEYS` en `scripts/build.py`, que dice qué claves de cada colección se mueven, a cualquier profundidad. En una relación o una fuente es al revés: va al detalle salvo que se añada a `RELATION_CORE_KEYS` o a `SOURCE_CORE_KEYS`, y en un nombre de un lugar, a `PLACE_NAME_CORE_KEYS`. Solo puede ir al detalle lo que leen las fichas, el grafo, la conexión o la búsqueda. Lo que lee el mapa, la línea o la portada se queda en el núcleo, también de las fuentes: el mapa nombra la que propone una zona («según Perspicacia «Estrella»»), así que su título y su obra (`SOURCE_MAP_KEYS`) se quedan en el núcleo.

Tres comprobaciones lo vigilan. `build.py` no escribe nada si el núcleo y el detalle unidos no dan `data.json`, o si el núcleo comprimido pasa de `CORE_MAX_GZ`: es lo que se espera antes de poder tocar nada (`scripts/test_build.py`, clase `Chunks`). Y [`tests/site/data-chunks.test.mjs`](https://github.com/GeiserX/biblical-atlas/blob/main/tests/site/data-chunks.test.mjs) compara el mapa con su leyenda, la línea, «Mientras tanto», «Ahora mismo» y la portada pintados con el núcleo solo y con `data.json` entero, en el escritorio y en el teléfono. «Ahora mismo» en una parada lee también textos del detalle: se pinta con el núcleo y otra vez al llegar el detalle, y la prueba mira que entonces es el de `data.json`.

**Desde `file://` y con `?datos=`.** Desde `file://` el sitio carga `data.js`, que sigue siendo `data.json` entero, así que no pide nada después. Con `?datos=_local/<nombre>/data.json` busca `data.core.json` y `data.detail.json` en esa carpeta y, si no hay núcleo, carga su `data.json` entero.

**El calendario.** `calendario.html` carga los datos con el mismo `data-chunks.js`, sin `base.js`, y acepta `?datos=` como `index.html`. Pide el núcleo y el detalle a la vez. Su explicación y su tabla van en el núcleo: pinta con él en cuanto llega y otra vez cuando llega el detalle, que trae el título, la obra y el enlace de sus fuentes. Mientras tanto, la lista de fuentes dice que se están cargando, y si el detalle no llega, que no se pudieron cargar. No descarga `data.json`.

## Sin conexión

Publicado por https, el sitio abre sin conexión después de una visita con red. Lo hace un service worker, [`site/sw.js`](https://github.com/GeiserX/biblical-atlas/blob/main/site/sw.js), que registra [`site/js/offline.js`](https://github.com/GeiserX/biblical-atlas/blob/main/site/js/offline.js) desde las tres páginas.

| Qué guarda | Cuándo |
|---|---|
| `index.html` con su CSS y su JS, `data.core.json`, el manifiesto y los iconos de la página (`SHELL`) | Al instalarse, en la primera visita. Sale de la caché del navegador, donde lo dejó la propia visita: no se descarga otra vez. |
| `data.detail.json`, MapLibre 6.11.2 (`vendor/maplibre-gl/`), los relieves antiguos, «Acerca de», el calendario, las letras y las tres listas de vídeos (`REST`) | Después, sin prisa y de dos en dos: la página se lo pide al worker cuando ya tiene el detalle y el mapa está quieto, o a los 30 segundos. Si la visita acaba antes, sigue en la siguiente, en cualquiera de las tres páginas. |
| `data.en.json`, `i18n/` y el resto de los mapas de fondo | La primera vez que el sitio los pide. Lo que la primera visita pidió antes de que el worker tomara la página se guarda al tomarla, desde la caché del navegador. |
| El estilo, las teselas y los iconos del mapa actual (OpenFreeMap) | Cuando se ven, en otra caché. Las teselas tienen un tope de 600 y salen primero las más antiguas; el estilo, el TileJSON, los sprites y los glifos no cuentan para el tope y no salen. Con red van siempre a la red; sin red, salen de lo ya visto. |

Nada más se descarga por adelantado. Las fichas sueltas de `cards/` no se guardan: sus textos están en el detalle. `stats.json` tampoco: el sitio no lo pide, lo leen las insignias del README.

**Versiones.** `build.py` escribe `site/sw-manifest.js`, que no va a git: la huella SHA-256 de cada fichero publicado de `site/` (salvo `docs/`, `_local/`, `cards/`, los `.md` y el propio worker), los ficheros que nombra la cabecera de `index.html` y una versión que resume esas huellas y `sw.js`. La caché lleva el nombre de la versión. Un despliegue que cambia un fichero del sitio cambia la versión; uno que solo cambia la documentación, no, aunque se haga otro día: el campo `generado` de los datos (la portada dice «Datos del…») es la fecha del último commit que tocó `data/`, no la de compilación. Por eso `sitio.yml` baja la historia entera. Con cambios sin commit en `data/`, o fuera de git, `generado` es la fecha del día.

- El navegador compara `sw.js` y `sw-manifest.js` con los publicados al abrir una página, al volver la red y al volver a la pestaña (como mucho una vez cada diez minutos). Si cambiaron, instala la versión nueva sin molestar: copia de la anterior lo que conserva su huella y descarga lo que falta de `SHELL`, de `REST` y de lo que la anterior tenía guardado al pedirlo (los datos en inglés, `i18n/`, los mapas). Solo entonces espera. Si un fichero no llega, la instalación falla entera, su caché se borra y el sitio sigue con la versión anterior, completa: una versión nueva nunca deja sin abrir sin conexión lo que antes abría.
- Mientras espera, la página sigue entera con su versión y un aviso dice «Hay una versión nueva del atlas», con «Recargar». Solo al pulsarlo se activa la nueva, se borra la caché anterior y la página recarga. Lo que la anterior guardó al pedirlo mientras la nueva esperaba, y cambió, queda apuntado en la caché hasta que se baja, aunque el navegador pare el worker. Las otras pestañas abiertas recargan también, porque su worker ya es el nuevo. Si se cierran todas sin pulsar, la visita siguiente abre con la nueva.
- Todo se sirve de la caché de la versión, con red o sin ella, así que el código, el núcleo y el detalle de una pestaña son siempre de la misma versión. Lo que aún no está se pide a la red y solo se guarda si su huella es la del manifiesto. Si no lo es, el servidor ya tiene otra versión: el worker responde 503 (la ficha dice que no pudo cargarse) y busca la nueva, que avisa. Un detalle nuevo nunca se une a un núcleo viejo.

**Lo que no funciona sin conexión.** Las teselas del mapa actual que no se vieron; si ni siquiera se guardó su estilo, el mapa pasa a nuestro relieve, como cuando OpenFreeMap no responde. Los vídeos y los enlaces a jw.org y wol.jw.org. Mientras no hay conexión, el sitio muestra una línea discreta avisando de que el mapa actual y los enlaces a jw.org no están disponibles. Y lo que no dio tiempo a guardar: tras una primera visita de pocos segundos el sitio abre, pero sin el detalle las fichas no abren y el calendario sale sin los enlaces a sus fuentes. La visita siguiente con red lo completa.

**En local y desde `file://`.** El worker solo se registra por https. Con `python3 -m http.server` no hay worker: un cambio se ve al recargar y las pruebas del sitio no tienen nada entre ellas y la red. Para probarlo en local, `localStorage.setItem('biblical-atlas:sin-conexion', '1')` en la consola, `build.py` y recargar; para quitarlo, «Unregister» en las herramientas del navegador (Aplicación, Service workers). Desde `file://` no puede haber worker y el sitio abre como siempre.

**Un fichero nuevo.** Si lo nombra la cabecera de `index.html`, no hay que hacer nada. Si otra página lo pide al abrir, o la aplicación lo necesita sin conexión, se añade a `REST` en `site/sw.js`; una versión nueva de MapLibre se copia en `site/vendor/maplibre-gl/` y se vuelve a correr `scripts/bundle-maplibre.mjs`. Si el sitio lo pide después, no hay que hacer nada: entra en el manifiesto y se guarda la primera vez. La versión no se toca a mano. [`tests/site/offline.test.mjs`](https://github.com/GeiserX/biblical-atlas/blob/main/tests/site/offline.test.mjs) abre las tres páginas y falla si piden algo que no está en `SHELL`, en `REST` ni entre lo que se guarda al pedirlo; también prueba que la lista entera acaba guardada y que una visita cortada se completa en la siguiente, la carga sin red, el detalle sin red, el detalle de otra versión, el aviso y `file://`. [`tests/site/sw-teselas.test.mjs`](https://github.com/GeiserX/biblical-atlas/blob/main/tests/site/sw-teselas.test.mjs) comprueba, sin navegador, que la caché de teselas no pasa de su tope aunque el navegador pare el worker cada pocas teselas, y que el estilo, los sprites y los glifos siguen ahí después de cientos de teselas.

## Esta documentación

Es un sitio [Zensical](https://zensical.org/) que se publica en `/docs/` del mismo artefacto que la aplicación. `zensical.toml` fija `site_dir` en `site/docs`, y Zensical vacía solo esa carpeta, así que una compilación suelta nunca borra la aplicación.

```bash
pip install -r docs/requirements-docs.txt
python3 scripts/build.py                           # el registro de investigación lo escribe build.py
python -m zensical build --clean --strict          # escribe site/docs/; un enlace roto falla
python -I .github/scripts/site-check.py site/docs  # lo que la compilación no comprueba
python -m zensical serve                           # http://127.0.0.1:8000/docs/
```

`site-check.py` falla con una página que no está en el menú, una entrada del menú sin fichero, una imagen que falta o un enlace que empieza por `/`: Zensical no comprueba nada de eso.

Las páginas del registro (`docs/investigacion/registro/`) las genera `build.py`: para cambiarlas se cambia el YAML o `build.py`, nunca el `.md`. El esquema, el protocolo de lectura y las notas de trabajo (`docs/investigacion/modelo.md`, `versiculos.md`, `entre-libros.md`, `videos-jw.md`, `docs/ideas/`, `docs/logo/`, `docs/verde/`) se leen en GitHub y no se publican en el sitio.

## Contribuir

Lo que más ayuda es corregir o ampliar datos con su fuente. Lo segundo, mejorar el sitio.

1. Los datos viven en `data/`, un YAML por entidad. Las claves y los valores cerrados van en inglés; los nombres, los textos y los ids, en español con tildes.
2. Cada hecho lleva `sources`, `reason`, `checked_on` y `status`, y cada hecho anidado también. Una fuente externa solo entra si jw.org la ha usado, marcada `level: 2` y junto a la de nivel 1 que la cita.
3. Resúmenes cortos, con tus palabras: la validación rechaza más de 40 palabras y la revisión comprueba que no hay ocho palabras seguidas de la fuente.
4. Un lugar sin ubicación segura lleva `candidates`, no un punto. Una fecha calculada lleva `type: derived`, la cuenta en `note` y `status: pending`.
5. Antes del PR: `build.py`, `validate.py --links` y las pruebas de arriba. En cada PR el CI compila, valida el esquema, corre las pruebas del sitio en un navegador y construye esta documentación en modo estricto; los enlaces se comprueban en `main` y cada semana.

Lo que no entra: texto, mapas o imágenes copiados de jw.org; subtítulos de vídeos; datos de otras confesiones; fechas sin fuente; nombres de personas reales, direcciones o rutas de máquinas. Los commits siguen Conventional Commits y explican el porqué. Antes de proponer algo que contradiga lo decidido, lee [Decisiones](decisiones.md); lo que queda por hacer está en la [Hoja de ruta](hoja-de-ruta.md).

## Publicar

`pages.yml` corre cuando `sitio.yml` acaba en verde en un push a `main`, y solo si ese commit sigue siendo el último; si las pruebas fallan, no se publica nada. A mano solo sirve si la última ejecución de `sitio.yml` para ese commit está en verde. Instala las dependencias, compila los datos para el registro de la documentación, baja la copia del sitio que probó esa ejecución de `sitio.yml` (se guarda 14 días), construye la documentación con `python -m zensical build --clean --strict` y la revisa con `site-check.py`, comprueba que cada fichero de `site/` sigue en su sitio, también `sw-manifest.js`, y que `site/docs/index.html` existe, y sube `site/` a GitHub Pages. `validar.yml` corre en cada PR, en `main` y cada lunes (con `--links` y `review.py --fail`). `docs.yml` corre en cada PR, construye la documentación en modo estricto y pasa `site-check.py`. `sitio.yml` corre en cada PR y en `main` las pruebas de `tests/site/` en Chromium.
