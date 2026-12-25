# Sitio web

El sitio de biblical-atlas: un mapa, una línea de tiempo de 4026 a.e.c. al año 100 y una ficha, gobernados por un solo cursor de tiempo. Encima van las vistas de estudio: grafo de personas, conexión entre dos, «El capítulo en el mapa», recorridos guiados, portada, «Ahora mismo» y sincronía.

Al lado hay dos páginas sueltas. [`acerca.html`](acerca.html) explica el proyecto, cómo se lee y cómo tratamos las fuentes, y da las gracias, con su licencia, a quienes ponen los datos y los enlaces. [`calendario.html`](calendario.html) explica los meses de la Biblia con los hechos de `data/calendar.yaml`. Las dos enlazan de vuelta al mapa, a la vista desde la que se llegó, y abren igual con servidor que desde `file://`. El mapa les pasa esa vista al pulsar el enlace: al calendario en `#desde=…` y a «Acerca de» en `?desde=…`, porque su `#` es la sección (`#gracias`). Desde el mapa, y no desde la portada, añade `volver=atras`: si el mapa está justo detrás en la pestaña, «Volver al mapa» vuelve con Atrás a esa misma entrada ([`js/volver.js`](js/volver.js)), y si no, es el enlace a la vista. La página apunta la marca en su entrada y la quita de la dirección: una dirección copiada o guardada no la lleva.

Es un sitio estático. No hay framework, y en local no hace falta compilar la aplicación: `index.html`, `acerca.html`, `calendario.html`, los scripts de `js/` y las hojas de `css/` se abren tal cual. Lo que se publica es una copia que prepara [`scripts/publish.py`](../scripts/publish.py): une y minimiza los scripts y los estilos de `index.html` ([Desarrollo](../docs/development.md#lo-que-se-publica)).

## Abrirlo en local

Con un servidor local (la forma recomendada):

```bash
cd site
python3 -m http.server 8000
```

y abre <http://localhost:8000>.

También funciona abriendo `site/index.html` con doble clic, desde `file://`, con tres límites. El navegador no deja a MapLibre leer ficheros locales, así que el relieve antiguo va como imagen bajo el mapa. La cortina no está disponible. Las fichas no muestran vídeos, ni de lugares, ni de personas, ni de capítulos.

La primera vez hace falta conexión. Publicado por https, después abre también sin ella: [`sw.js`](sw.js) guarda el sitio, los relieves antiguos y MapLibre GL JS 6.11.2 (alojado en `vendor/maplibre-gl/`), y avisa cuando hay una versión nueva ([Desarrollo](../docs/development.md#sin-conexión)). En local y desde `file://` no hay worker. El mapa actual usa las teselas de [OpenFreeMap](https://openfreemap.org/) con el estilo Positron, que no pide clave. Si ese estilo no responde, el mapa actual pasa a `maps/mediterraneo-actual.webp`.

El mapa lleva solo la atribución que piden las licencias (OpenBible.info, el relieve y, en el mapa actual, OpenFreeMap, OpenMapTiles y OpenStreetMap, que añade MapLibre) y un enlace «Créditos» a `acerca.html#gracias`, donde está la lista entera con cada licencia. En el móvil se pliega en un botón (i) bajo los botones del mapa, porque abajo la taparía la hoja de la ficha. Lo que se añada de fuera va también a esa lista.

## De dónde salen los datos

- `data.json`: lo escribe [`scripts/build.py`](../scripts/build.py) a partir de los YAML de [`data/`](../data/). No se edita a mano: para cambiar un dato, edita el YAML y vuelve a compilar. El formato es `biblical-atlas/v0` y está descrito en [`docs/ideas/modelo-de-datos.md`](../docs/ideas/modelo-de-datos.md).
- `data.core.json` y `data.detail.json`: `data.json` en dos trozos, que también escribe `scripts/build.py`. El sitio abre con el núcleo, lo que pintan el mapa, la línea y la portada, y pide el detalle (los textos de las fichas, las relaciones entre personas y las fuentes) una sola vez, cuando hace falta ([`js/data-chunks.js`](js/data-chunks.js)). Qué va en cada uno y la regla para un campo nuevo: [Desarrollo](../docs/development.md#los-trozos-de-los-datos). `data.json` sigue entero para el servidor MCP y quien lo lea de fuera.
- `data.js`: el mismo contenido que `data.json`, envuelto en `window.BIBLICAL_ATLAS_DATA = …;`. Solo se usa al abrir el sitio desde `file://`, donde `fetch` no funciona: trae los datos enteros y no hay nada que pedir después. También lo escribe `scripts/build.py`, así que nunca se queda atrás.
- `data.en.json` y `data.en.js`: los textos en inglés de las fichas que ya lo tienen, con las claves de `data.json`. Solo los carga `js/language.js` cuando se lee en inglés. También los escribe `scripts/build.py`.
- `stats.json`: cuántas fichas hay de cada tipo, con `fuentes` (las escritas que algún dato cita) y `capitulos` (los capítulos de la Biblia que añade la compilación), las mismas cifras que `cifrasFuentes` pinta en la portada. También lo escribe `scripts/build.py`; el README del repositorio lo lee para sus insignias.
- `videos.json`: vídeos de jw.org que nombran cada lugar, con la forma `{ "<id de lugar>": [ { "titulo", "url", "publicado", "menciones" } ] }`. Si falta, la ficha de lugar no enseña esa sección.
- `videos-pasajes.json`: vídeos que citan cada capítulo, con la forma `{ "<libro>": { "serie": [ … ], "capitulos": { "16": [ … ] } } }`. Lo lee «El capítulo en el mapa». Si falta, la sección no sale.
- `videos-personas.json`: vídeos que nombran cada persona, con la misma forma que `videos.json`. Lo lee la ficha de persona. Si falta, o desde `file://`, la sección no sale.

Las tres listas de vídeos se generan fuera de este repositorio. Qué lleva cada una está en [`docs/investigacion/videos-jw.md`](../docs/investigacion/videos-jw.md).

No copiamos ni incrustamos texto de jw.org. La ficha enlaza cada pasaje a su capítulo en jw.org, con los versículos citados resaltados, y cada dato a su fuente. La fecha de consulta queda en los YAML, en la SQLite y en el registro, no en la ficha.

## Mapas base

`maps/` tiene el relieve propio del [kit de maquetas](../docs/ideas/mockups/kit/build/README.md), hecho con Natural Earth y datos de elevación abiertos, en cuatro extensiones, cada una en versión antigua y actual. Los créditos están en [`CREDITS.md`](../docs/ideas/mockups/kit/maps/CREDITS.md).

| Extensión | Longitud | Latitud | Tamaño | Bytes (antiguo / actual) |
|---|---|---|---|---|
| `mundo` | −20 a 100 | −40 a 58 | 4096 × 3935 px | 530.802 / 739.158 |
| `mediterraneo` | 10 a 44 | 28 a 44 | 4096 × 2399 px | 393.250 / 461.794 |
| `israel` | 33,9 a 36,9 | 29,4 a 33,7 | 2000 × 3365 px | 139.326 / 182.566 |
| `jerusalen` | 35,10 a 35,36 | 31,68 a 31,86 | 2400 × 1954 px | 86.510 / 92.712 |

El mapa las pone una encima de otra, de menos a más detalle: el mundo siempre, el Mediterráneo a partir del zoom 4,3, la tierra de Israel a partir del 6,7 y Jerusalén con sus alrededores (Betania, Betfagué, el monte de los Olivos, Belén) a partir del 10, cada una fundida con la de debajo. Los bordes del Mediterráneo, de Israel y de Jerusalén se funden a transparente (70, 90 y 120 px) para que no se vea la costura.

Cada imagen se pide la primera vez que el mapa la dibuja, nunca antes (`cargarFondos` en `js/mapa.js`): cuando el zoom pasa de donde empieza a fundirse, su extensión toca lo que se ve y ninguna imagen más fina, ya opaca a ese zoom, tapa todo el encuadre (con un 6 % de margen para su borde fundido). Al acercarse, la imagen nueva empieza transparente, así que llega mientras se funde. Un gesto (la rueda, el arrastre, las teclas) pide lo que enseña mientras se mueve; un movimiento que pide el sitio (`easeTo`, `flyTo`, `fitBounds`, que `crearMapa` marca como vuelo) no pide nada hasta pararse, porque lo de en medio solo se ve un instante. Las antiguas se piden en el mapa antiguo; las actuales, solo con el estilo de reserva, en el mapa actual y en la cortina. Al abrir, el mapa pide una sola imagen, la del mundo: a 1440 × 900 abre en el zoom 4,2 y en el teléfono no pasa de 4,2 (`ZOOM_MOVIL`), antes de que el Mediterráneo empiece a fundirse en el 4,3. Un enlace a Getsemaní pide solo la de Jerusalén. Cuando el mapa queda quieto por primera vez pide también las más gruesas que la más fina a la vista, y desde entonces, con cada imagen nueva, las de debajo: en el escritorio, el mundo; tras el enlace a Getsemaní, Israel, el Mediterráneo y el mundo. Al alejarse o al salir de una extensión, la imagen gruesa hace falta opaca y de golpe, y sin ella el mapa quedaba en papel liso mientras llegaba. Las más finas siguen esperando a verse. La cortina pide las cuatro antiguas al ponerse, porque las pinta en sus lienzos. Una imagen pedida se queda. La prueba es [`fondos.test.mjs`](../tests/site/fondos.test.mjs).

`maps/portada-relieve.webp` (1280 × 720 px, 27.294 bytes) es el fondo de la portada: una captura de nuestro propio mapa en su estilo antiguo, sin interfaz ni capas de datos, de 22,2 a 50,2 E y de 24,4 a 37,9 N (centro en 36,2 E y 31,4 N, 28° de longitud a lo ancho, zoom 6,0, con el mundo y el Mediterráneo). Se captura a 2560 × 1440 con [`render-backdrops.mjs`](../docs/ideas/mockups/portada/assets/render-backdrops.mjs) (encuadre `bible-lands`, forma `wide`), se reduce a 1280 × 720 con Lanczos y se comprime con `cwebp -q 60 -m 6 -sharp_yuv`: va lavada y desaturada, así que la calidad 60 no se nota. Si cambia el dibujo o la extensión del mundo o del Mediterráneo, hay que volver a capturarla. Recomprimir la misma imagen no cuenta: la captura va lavada y a calidad 60, así que el paso de calidad 82 a 70 no cambia lo que se ve en la portada.

El mundo cubre todos los lugares y zonas candidatas de los datos con al menos 10° de margen (de Tarsis en la península ibérica a la zona de Ofir en la India, y hasta la zona de Ofir en Somalia por el sur). Por el sur llega hasta 40° S: en el móvil, con la hoja de la ficha abierta, lo que cae bajo la hoja también tiene que ser relieve, y así las tres zonas de Ofir caben por encima de ella. Si un lugar nuevo cae cerca del borde, hay que ampliar la extensión y regenerar las dos imágenes del mundo. El mapa no deja salir de esa extensión, así que nunca se ve el borde del relieve.

El relieve de Jerusalén sale de teselas Terrarium al zoom 14 (unos 10 m por píxel). El dato de origen es SRTM de 30 m, así que a partir del zoom 13 el relieve se ve suave, sin píxeles.

Al encuadrar una selección, el mapa no se acerca más de lo que aguanta el relieve más fino de esa zona (`topeRelieve` en `js/mapa.js`): zoom 14 en Jerusalén, 10 en la tierra de Israel, 8 en el Mediterráneo y 7,5 en el resto. Si ya estaba más cerca, se aleja hasta ese tope. Sin selección, un salto grande en el tiempo (una fecha escrita, un año buscado, un clic lejano en la pista) reencuadra a Pablo o, si los datos no lo sitúan, la época.

El mapa abre con la región entera, de Cerdeña a Mesopotamia y de Egipto al mar Negro (`ENCUADRE_INICIAL`), no solo el Egeo. Una persona, un periodo o una época se encuadran con aire alrededor (`conAire`): la caja de sus lugares se ensancha hasta 1,8 veces (1,4 en el teléfono), menos cuanto más grande es, y nada a partir de 3000 km de diagonal, como Ofir y la India en tiempos de Salomón. Así Pedro en el año 30 se ve con Damasco y Gaza, no con Galilea y Judea pegadas a los bordes. Un lugar, un viaje y un recorrido se encuadran como antes. La prueba está en [`map-frame.test.mjs`](../tests/site/map-frame.test.mjs). Reproducir o arrastrar el cursor poco a poco no reencuadra, por muchos años que recorra.

La leyenda se pliega (`montarLeyenda` en `js/mapa.js`): plegada es una fila con su título y una flecha, y el título es un botón (`aria-expanded`) que la despliega; abajo, otra flecha la vuelve a plegar y devuelve el foco al título. Abre plegada salvo que tenga tres filas o menos, y lo que se elija vale para toda la pestaña (`sessionStorage`). En el teléfono la abre el botón «Leyenda» de la hoja, siempre desplegada, y sus dos flechas la cierran. Con el dedo, el título y la flecha miden 44 px de alto. Las filas siguen en la página aunque esté plegada. La prueba está en [`map-legend.test.mjs`](../tests/site/map-legend.test.mjs).

Lo encuadrado nunca queda bajo lo que tapa el mapa: la leyenda, «Mientras tanto», «Ahora mismo», los botones de arriba a la derecha, los modos del mapa y, en el móvil, la fila del suceso, el botón «Leyenda» y la hoja inferior (`loQueTapa` y `rellenoEncuadre` en `js/mapa.js`; los rótulos usan la misma lista). Cada tarjeta se deja libre por su lado o por encima o debajo, y gana la manera que deja más grande lo encuadrado. Antes de medir se pintan la leyenda y «Mientras tanto» de lo nuevo; si el mapa aún no había cargado, al cargar se encuadra otra vez. Un recorrido abre con todas sus paradas a la vista, salvo un lugar de ubicación desconocida (sus candidatos) que no es de la primera parada: los tres candidatos de Emaús alejaban de Jerusalén «La última semana». Se encuadran al llegar a su parada o a la de al lado. Cada parada siguiente se encuadra con la anterior y la siguiente. Con la línea subida a mano en una pantalla de 1440 × 900, el mapa mide 282 px de alto: lo encuadrado cabe entre las tarjetas, pero se ve de lejos.

Un nombre de lugar va a la derecha de su punto. Si ahí se saldría del mapa o caería bajo una tarjeta o un botón, va a la izquierda (`rotulo-izq`), siempre que allí no toque un nombre, un número, una burbuja ni el punto de otro lugar, de un candidato o de un hallazgo, aunque ese punto quede a medias bajo una tarjeta; si tampoco cabe, se esconde como antes. El reparto por zoom cuenta siempre el nombre a la derecha, así que el cambio de lado no mueve a los demás. En un recorrido guiado, y con un viaje de Pablo elegido, la parada actual, la de antes y la de después se nombran antes que todo lo demás, también antes que los números de las otras paradas (`vecinosEnFoco` en `js/mapa.js`): a zoom bajo en el móvil los nombres de una ruta entera se pisan, y ceden los de las otras paradas. Si uno de los tres choca, se prueba a la derecha y a la izquierda contra lo que se dibuja de verdad, y lo que no es de la ruta (otro nombre, el número de otra parada, el nombre de un viajero) se quita para dejarle sitio. Solo queda sin nombre si choca con otro de los tres o con sus números. Esto vale para los nombres de lugar: una región o un mar de la ruta se nombra con su prioridad de siempre. Una parada en foco aparta a otro nombre solo si chocan al zoom que se ve, y entre lo que no es de la ruta se guarda el orden de siempre: Pablo y los números de las otras paradas van antes que los demás viajeros. Fuera de una ruta el reparto no cambia. El diseño y las cifras están en [rotulos-movil.md](../docs/ideas/rotulos-movil.md); las pruebas, en [`map-labels.test.mjs`](../tests/site/map-labels.test.mjs) y [`tour-focus.test.mjs`](../tests/site/tour-focus.test.mjs).

El kit dibuja en proyección equirrectangular. Aquí las imágenes están reproyectadas a Web Mercator (EPSG:3857) para que MapLibre las ponga como `image source` con las esquinas exactas. La reproyección es un remuestreo por filas, porque en las dos proyecciones la longitud es lineal en x:

```python
# python3 reproyectar.py <kit.png> <salida.png> <oeste> <este> <sur> <norte> <ancho> [--borde=N]
import sys, numpy as np
from PIL import Image
args = [a for a in sys.argv[1:] if not a.startswith('--borde=')]
borde = next((int(a.split('=')[1]) for a in sys.argv[1:] if a.startswith('--borde=')), 0)
src, dst = args[0], args[1]
O, E, S, N, W = (float(x) for x in args[2:7]); W = int(W)
my = lambda lat: np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))
H = round(W * (my(N) - my(S)) / np.radians(E - O))
im = np.asarray(Image.open(src).convert('RGB'))
h0, w0 = im.shape[:2]
lat = np.degrees(2 * np.arctan(np.exp(my(N) - (np.arange(H) + .5) / H * (my(N) - my(S)))) - np.pi / 2)
fil = np.clip(((N - lat) / (N - S) * h0 - .5).round().astype(int), 0, h0 - 1)
col = np.clip(((np.arange(W) + .5) / W * w0 - .5).round().astype(int), 0, w0 - 1)
out = im[fil][:, col]
if borde:
    y = np.minimum(np.arange(H), H - 1 - np.arange(H))[:, None]
    x = np.minimum(np.arange(W), W - 1 - np.arange(W))[None, :]
    a = np.clip(np.minimum(y, x) / borde, 0, 1)
    a = (a * a * (3 - 2 * a) * 255).astype(np.uint8)
    Image.fromarray(np.dstack([out, a]), 'RGBA').save(dst)
else:
    Image.fromarray(out).save(dst)
```

Órdenes usadas, para `antiguo` y `actual`: `mundo -20 100 -40 58 4096`, `mediterraneo 10 44 28 44 4096 --borde=70`, `israel 33.9 36.9 29.4 33.7 2000 --borde=90` y `jerusalen 35.10 35.36 31.68 31.86 2400 --borde=120`. El mundo y Jerusalén usan las extensiones propias del sitio que describe el [README del kit](../docs/ideas/mockups/kit/build/README.md#extensiones-del-sitio).

La entrada es el PNG sin comprimir del kit (`map_<extensión>_<estilo>.png` del paso 6, o `relief_jerusalen_<estilo>.png`), nunca su WebP de calidad 82, y la salida es otro PNG. La única pérdida es el último paso, que no se salta: cwebp 1.6.0, que da los mismos bytes cada vez.

```sh
cwebp -quiet -q 70 -m 6 -sharp_yuv -alpha_q 60 salida.png -o maps/<extensión>-<estilo>.webp   # las dos del mundo llevan además -noalpha
```

Para comprobar la alineación, Corinto (37,9058 N, 22,8787 E) debe caer en la costa del istmo y no tierra adentro.

Los ocho ficheros de hoy no salieron así, sino de pasar esa orden de cwebp sobre los de antes, que el script guardaba ya en WebP de calidad 82 (los de `maps/` en el commit 6c7e51f0). Una regeneración con los pasos de arriba comprime una sola vez.

Pasaron de 3.996.900 a 2.626.118 bytes. A la escala a la que el mapa las dibuja, la calidad 70 no se distingue de la 82: en las capturas de 1440 y 430 px de ancho, en los dos estilos y en el modo reunión, el SSIM contra las de antes no baja de 0,99. No se reducen de tamaño porque ninguna se dibuja nunca por debajo de su resolución: en el zoom más cercano al que el mapa las encuadra (7,5 el mundo, 8 el Mediterráneo, 10 Israel y 14 Jerusalén) cada píxel de imagen ocupa entre 2,2 y 7,5 px de CSS.

## Cómo situamos a Pablo

- Una parada **anclada** va en su fecha. Si la fuente nombra la estación («primavera de 47», «Pascua de 56»), la usamos para situarla dentro del año.
- Las paradas en **tiempo narrativo**, de las que sabemos el orden pero no la fecha, se reparten por igual entre las dos anclas que las rodean.
- Los momentos de las paradas salen de una sola cuenta (`ajustarPasos`): cada parada tiene que estar alcanzada cuando empieza el suceso que la cuenta y no acaba antes que él, y entre dos paradas van los días de camino, a unos 30 km por día. Donde no caben, cede el camino. Un suceso, a su vez, acaba a tiempo para que cualquiera de los que estaban allí ande hasta su suceso siguiente, tenga o no viajes, y donde no basta el siguiente empieza un poco después (`pasosDe`). Todo eso se calcula por persona y solo cuando se pregunta: para saber quién está dónde en una fecha, se miran las personas que tienen algún dato cerca de ella (`personasCerca`). Un suceso sin lugar no cuenta. Quien muere en un viaje muere donde pasa el suceso de su muerte, y las paradas de su entierro quedan fuera de la línea de tiempo. Las cuatro reglas que esto cumple están en `tests/site/presence-rules.test.mjs`, con la lista de los tramos que el propio texto pone en un día y la de los viajes que caen dentro de un suceso largo.
- Los sucesos que el texto ata con un plazo (`narrative_order.elapsed`: «al día siguiente», «cuatro meses», «veinte años») forman un bloque tan largo como dice el texto, en medio del trozo que el reparto por igual daba a esos sucesos, así que nada de fuera se mueve, salvo que el plazo no quepa ahí: entonces los demás de la serie le hacen sitio; un paso sin cifra en el texto se dibuja de un día, y dos sucesos del mismo día van con seis horas entre ellos, o menos si son muchos: entre el primero y el último no pasan más de dieciocho. Si el bloque no cabe en su trozo, sus sucesos se quedan con el reparto y `BE.bloquesSinSitio()` lo apunta. Sus marcas son estimadas; la ficha de cada suceso atado enseña la razón de su plazo, y el texto emergente de la fecha de arriba dice «Fecha estimada» cuando el cursor cae en un suceso que coloca el orden del relato.
- Los sucesos seguidos de una serie con la misma fecha de un día o de un mes se la reparten en el orden del relato: la cena, Getsemaní y el Gólgota caben en el 14 de nisán uno tras otro. Su fecha sigue siendo exacta.
- Si el relato vuelve atrás o se adelanta (la cojera de Mefibóset, Esaú en Seír), ese suceso va en su fecha y no deshace el orden de los de alrededor.
- Un acto que la fuente solo fecha dentro de más de 20 años ocupa un año estimado, no todo el tramo: el tramo es la duda, no lo que dura.
- Un suceso sitúa a las personas en su primer lugar. Una parada de la que otro suceso solo dice el nombre no toma su fecha: Jonás no está en Nínive hasta que predica allí.
- «Vivió en» con fecha de años empieza cuando la persona llega, si ese año el relato la pone antes en otro sitio (Jeremías en Mizpá).
- Un enlace con un suceso y una fecha que cae fuera de donde la línea pone ese suceso (los de antes de atar los relatos) lleva el cursor al suceso (`aplicarHash`, en `base.js`).
- Una parada con fecha anclada no sale de ella aunque la cuente un suceso de tiempo narrativo más largo: Epafras sale de Colosas c. 59-61, no desde 33.
- Entre dos paradas el marcador avanza en línea recta. Si una de las dos es narrativa, el marcador lleva un halo discontinuo, el rótulo «posición estimada» y la línea de tiempo raya el tramo que no sabemos fechar.
- Fuera de las fechas de los datos, la ficha dice que no sabemos dónde estaba y ofrece las paradas más cercanas. Nunca se inventa una posición.
- El mapa dibuja un solo viaje de Pablo, el que recorre en esa fecha, cada uno en su color: lo hecho en firme, lo que falta punteado y la región sin ruta conocida a trazos. Sus otros viajes no se dibujan. Sus ocho viajes van seguidos, de 34 a 65: mientras se queda en la última parada de uno, como Antioquía o Roma, se ve ese viaje entero. Antes de 34 y después de 65 no se dibuja nada de Pablo, igual que con cualquier otra persona fuera de las fechas de sus viajes.
- Un viaje seleccionado se ve solo, entero y en su color, aunque la fecha caiga fuera de él. Seleccionar a una persona no añade rutas: se ve lo mismo que sin nada elegido, el viaje que recorre en esa fecha. La excepción es quien viaja con Pablo en alguna parada de sus viajes (Timoteo, Silas, Bernabé): elegida, el mapa dibuja su propio recorrido en su color, firme hasta la fecha y de puntos lo que le queda, con un punto en cada lugar. Es el camino que hace su marcador: con Pablo, sus paradas; sin él, sus viajes, los sucesos que la nombran y dónde vivió. Todos sus viajes están en su carril de la línea de tiempo.
- Quien va con Pablo no lleva marcador propio mientras viaja con él: el de Pablo marca dónde están, y así no aparece y desaparece en cada parada al reproducir. La persona elegida sí lo lleva, encima del de Pablo, con su nombre siempre a la vista y «con Pablo» debajo mientras van juntos. Al reproducir, el mapa la sigue a ella y no a Pablo, y si los datos no la sitúan en esa fecha se queda quieto. Los acompañantes de una parada de Pablo (`companions` del viaje) la sitúan: Erasto en Éfeso (tercer viaje, parada 4) está donde está Pablo aunque `BE.donde` no lo sitúe, porque `BE.donde` no lee los acompañantes. Las pruebas están en [`playback-companions.test.mjs`](../tests/site/playback-companions.test.mjs).
- Un viaje con `repeats: yearly` lleva «↻ cada año» sobre su ruta, y la leyenda lo nombra en la fila «Se repite cada año».
- El viaje de cualquier otra persona, o de un grupo como el Arca, se dibuja solo mientras duran sus paradas, en la ventana que les da la línea de tiempo, y un año más en gris. No se dibuja toda la fecha del viaje.
- El tramo que llega a una parada pendiente de verificar o sale de ella va de puntos, y la leyenda lo dice. Casi todas son deducciones; unas pocas son lugares del texto con la fecha por confirmar.
- Un área desconocida (una parada con `unknown_area`: de dónde viene o adónde va el viaje cuando la fuente no lo sitúa) no se dibuja: ni zona, ni óvalo, ni «?». La línea del viaje se desvanece junto a la parada conocida, hacia el rumbo que da la fuente o, sin él, hacia la zona que propone una publicación; sin ninguno de los dos, termina ahí. La ficha dice «zona probable» o «zona posible» y según quién. Un área de origen es la parada 0 y una de destino la siguiente a la última, así que las paradas con lugar conservan su número; la ficha dice «Origen del viaje» o «Destino del viaje» y «Parada 1 de N» cuenta solo las paradas con lugar. Elegir el viaje o su área deja el cursor dentro de la fecha del viaje. Mientras el viaje está en un área, `BE.donde` no da posición. En el tiempo, el área va un tramo de camino (0,04 años) antes de la llegada o después de la salida (`colocarAreas`, `js/trayectorias.js`) y alarga la ventana en que se dibuja el viaje. En «El capítulo en el mapa» es un pasaje propio que no mueve el mapa si la vecina ya se ve.
- Un lugar de sitio desconocido no se dibuja. Al abrirlo, o al abrir el viaje, el pasaje, el suceso, la carta o la parada de recorrido que pasa por él, sale un «?» pequeño y hueco en el candidato que prefiere la fuente; los demás candidatos, solo con el propio lugar elegido. Una región conocida conserva su nombre. Un lugar con un solo punto propuesto, pero no seguro, lleva siempre un punto pequeño, hueco y a trazos.

## Dirección de la página

La dirección guarda la vista para poder compartirla:

```
#t=50.3000&v=40&sel=carta:1-tesalonicenses&mapa=antiguo
```

- `t`: año con decimales, en numeración astronómica, donde 1 a.e.c. es 0. Lleva cuatro decimales, así que a escala de días vuelve al mismo día.
- `v`: años que abarca la línea de tiempo, con cuatro cifras significativas (`0.25` es un trimestre). Una dirección sin `v` conserva la escala que había.
- `sel`: `lugar:<id>`, `persona:<id>`, `carta:<id>`, `viaje:<id>`, `parada:<viaje>/<orden>`, `periodo:<id>`, `evento:<id>`, `hallazgo:<id>`, `recorrido:<id>`, `libro:<slug>` o `pasaje:<libro>-<capítulo>`, como `pasaje:hch-16`. Un capítulo no tiene ficha: elegirlo, también con un enlace de antes, abre su lectura (`leer`).
- `mapa`: `antiguo`, `actual` o `cortina`.

Los demás parámetros solo aparecen cuando no valen lo de siempre:

| Parámetro | Valores | Qué hace |
|---|---|---|
| `ocultas` | lista de `viajes,cartas,hallazgos,pendientes` | Capas apagadas en el menú de capas |
| `nombres` | `antiguos`, `actuales` | Nombres del mapa; sin él, los dos donde ayuda |
| `nivel` | `1` | Filtro «Solo fuentes principales» |
| `cartas` | `todas` | Dibuja todas las cartas; sin él, las cercanas a la fecha. No tiene botón: lo lleva la pregunta de la portada. `hasta` y `personas`, de enlaces de antes, valen lo mismo |
| `carriles` | lista de ids de carril o de persona | Carriles fijados en la línea de tiempo. El carril «Viajes de Pablo» conserva el id `pablo`, el mismo que tenía cuando se llamaba «Pablo» |
| `solo` | `fijadas` | «Solo lo fijado», del menú «Filas»: con filas fijadas, no se ve ninguna otra. «Ver todas las filas», al pie, lo quita |
| `secular` | `0` | Oculta las fechas seculares |
| `pausa` | `0` | No se para en los sucesos al reproducir. No tiene botón: vale para los enlaces de antes |
| `regla`, `bucle` | `a~b` | Regla entre dos fechas; tramo que se repite al reproducir |
| `linea` | `normal`, `grande` | Alto de la línea de tiempo cuando no es el de siempre: en la pantalla ancha de 1000 px de alto o más abre alta y `normal` la baja; en una pantalla más baja `grande` la sube, y en el móvil la abre sin cambiar lo que ese teléfono recuerda. El móvil no hace caso de `normal` ni lo escribe |
| `meses` | `ambos`, `nuestros`, `hebreos` | Filas de meses de la línea a escala de meses y de días, y qué fecha va primero arriba. Sin él, ambos |
| `ahora`, `sinc` | `1`; `<lugar>~<periodo>` | Vista «Ahora mismo»; sincronía de un lugar en un periodo. Cada una tiene su entrada de historial |
| `grafo`, `gvista`, `gtodo` | ids unidos por `.`; una persona va por su id y lo demás con su tipo (`pablo.lugar:listra.evento:concilio-de-jerusalen-49`); `lista` o `grafo`; `1` | Grafo (el último es el centro; cualquier selección puede serlo, y con el grafo abierto lo seleccionado pasa al centro), su vista y si enseña todas las fechas |
| `vel` | `1-hora` … `2-dias` … `3-meses` … `1-anio` … `250-anios` | Velocidad de reproducción elegida a mano, en tiempo por segundo. Sin él, la de la escala. Al cambiar de escala, sigue igual de lejos de la suya |
| `conexion`, `camino` | `<tipo>:<id>~<tipo>:<id>`; número | Conexión entre dos y el camino elegido |
| `deducciones` | `0` | Conexión sin las relaciones que se deducen. Sin él, entran |
| `compartidos` | `1` | Conexión también por los lugares que comparten. Sin él, no entran |
| `leer`, `pas` | `<libro>-<capítulo>` o, para varios capítulos seguidos, `<libro>-<primero>-<último>` (`eze-7-8`); número | «El capítulo en el mapa» y pasaje |
| `foco` | `1` | «El capítulo en el mapa» con «Solo lectura y mapa»: sin la línea, la ficha, «Mientras tanto» ni la leyenda. Solo se escribe con la lectura abierta |
| `paso` | número | Parada del recorrido guiado |
| `cerca` | `<lugar>`, varios unidos por `~` | Sin nada elegido, el mapa se abre sobre esos lugares y no sobre toda la época. Se pierde al elegir algo o al cambiar la fecha |
| `portada` | `1` | Portada, con su propia entrada de historial. Sin nada en la dirección, el sitio abre en ella |
| `p` | un pasaje: `Hch16:1`, `2Re17:6`, `Génesis12`, `Hch16:1-5` | Abre lo que cita el pasaje (lo explica «Enlace a un pasaje», más abajo). Mientras la ficha sigue siendo una de las que lo citan, la dirección lo conserva junto a `sel` |

## Teclado

| Tecla | Qué hace |
|---|---|
| Tabulador, al entrar | «Ir a la ficha», «Ir al mapa» e «Ir a la línea de tiempo», que saltan los puntos del mapa. Se ven al recibir el foco |
| `/` | Ir a la búsqueda |
| Espacio | Reproducir o pausar |
| ← → | Mover el cursor un paso (depende del zoom de la línea). Con el foco en una marca de la línea, ir a la marca de al lado sin mover el cursor |
| ↑ ↓, Inicio, Fin | Con el foco en una marca de la línea: a la fila de arriba o de abajo, a la primera o a la última de su fila |
| Intro, Espacio | Con el foco en una marca de la línea: elegirla; el cursor entra en ella por el punto más cercano. Si es la misma marca que se eligió la última vez, soltarla, igual que un segundo clic |
| Mayúsculas + ← → | Con la ficha de un suceso abierta, abre la del suceso anterior o la del siguiente; si no, salta a la parada o la carta anterior o siguiente. Igual que los botones «Suceso anterior» y «Suceso siguiente» |
| ← → en la barra de lo que sigues, o en la parada de un recorrido | El paso anterior o el siguiente, sin mover la fecha a mano. Con el foco fuera de ellas, mueven la fecha |
| Esc | Borrar la búsqueda y la selección |
| Alt + ← →; ⌘ + ← →, ⌘ + [ ] en el Mac | Atrás y adelante del navegador. El sitio no toma las flechas con Alt, ⌘ o Ctrl: tampoco en la presentación, el separador de la ficha, la cortina, «Meses» ni el panel de la fecha |
| `T` | Ampliar o reducir la línea de tiempo |
| Alt + arrastrar sobre la línea | Regla entre dos fechas |

Las marcas de la línea son una sola parada del tabulador. La rueda sobre los carriles los recorre de arriba abajo y se para en una fila entera; también la barra de desplazamiento y arrastrar en vertical. La rueda sobre la regla cambia la escala en el puntero, de milenios a días, igual que Ctrl o ⌘ con la rueda y la pinza del trackpad en cualquier sitio de la línea, y que la rueda sola sobre los carriles cuando caben todos; con Mayúsculas, o con un gesto horizontal en el trackpad, desplaza la vista. La barra se queda aunque los carriles quepan, así que cambiar de escala no la quita ni mueve las marcas de lado ([`timeline-scrollbar.test.mjs`](../tests/site/timeline-scrollbar.test.mjs)). Arrastrar los carriles de lado mueve el tiempo; pulsar o arrastrar en la regla mueve el cursor.

Al reproducir, la línea se para un momento en cada suceso (con una persona elegida, en los suyos), salvo en un enlace con `pausa=0`. A escala de años, meses y días se para en cada uno 1,5 s. A escala de décadas, siglos y milenios una parada se gana: solo llega tras 3 s de reproducción desde la anterior o desde que se pulsó reproducir, y dura 2,5 s. Los sucesos de en medio no la paran: el aviso de abajo los va nombrando al pasar y su marca lleva fondo dorado (`.de-paso`) hasta que pasa el siguiente tras una parada. La regla está en `playStop` de `js/linea-filas.js`; la prueban [`timeline-playstop.test.mjs`](../tests/site/timeline-playstop.test.mjs), sin navegador, y [`timeline-playback.test.mjs`](../tests/site/timeline-playback.test.mjs), en Chromium. El fin de un periodo elegido sigue parando siempre. Los demás sucesos de un día en que ya se paró no paran, por despacio que vaya, pero se nombran, y ninguno se pierde cuando un paso acaba un día y empieza el siguiente.

Mientras se reproduce, la línea no se mueve bajo quien la lee. La franja se desliza: el cursor que pasa de un tercio desde la izquierda arrastra la vista con él, y si está más a la derecha se acerca a ese tercio poco a poco, en unos 2 s (`seguirCursor` en `js/base.js`). Antes, al llegar al borde derecho, la vista saltaba casi una pantalla de golpe. Las filas se congelan como al arrastrar (`hold`, desde las que se veían al pulsar reproducir): ninguna marca cambia de fila salvo para no quedar encima de otra, ningún carril encoge y lo que aparece toma una fila nueva. Siguen congeladas en la parada de un suceso, que sigue sola, y se vuelven a repartir al parar de verdad. La reproducción no baja ni sube los carriles por su cuenta. Al cambiar de escala, el carril que se leía arriba del panel se queda en su sitio: al pasar a «Meses» las filas de los meses salen arriba sin empujar lo que se leía; con los carriles arriba del todo no se ancla y lo nuevo se ve.

El carril «Viajes de Pablo» enseña solo los viajes de Pablo: un tramo por viaje y, debajo, sus paradas. Las demás personas no tienen carril propio hasta que se eligen o se fijan desde el menú de la línea. Entonces sale uno con su nombre (la persona elegida, justo antes de «Viajes de Pablo»; la fijada, arriba). Si la persona viaja, su carril lleva sus viajes igual que el de Pablo, un tramo por viaje en su color del mapa y sus paradas debajo, y después, en filas propias, los sucesos que la sitúan y dónde vivió. Pulsar una marca de ese carril no lo quita. Si la persona se elige fuera de la franja (la búsqueda, una ficha, el grafo, la dirección), los carriles bajan hasta el suyo, que va debajo de los de gobernantes y en el móvil quedaba fuera de la vista. Con algo elegido, mientras su marca se vea, las demás marcas se atenúan sin perder su forma ni su color: las barras, lavadas hacia el fondo al 45 % y con su nombre en tinta; los puntos, al 60 %, así que los casi negros quedan grises. Sin nada elegido, todas tienen su color entero. Un viaje que se repetía cada año dice «↻ cada año» tras su nombre. Cuando un nombre de carril no cabe en una línea (en el móvil, con el carril fijado o con «Letra grande»), va en las líneas que necesite (hasta cuatro en el móvil con «Letra grande») y el carril crece hasta él, para no cortarse.

## Ficheros

| Fichero | Contenido |
|---|---|
| `index.html` | Estructura de la página, puntos de montaje de las vistas y carga de los scripts. Al publicar, [`publish.py`](../scripts/publish.py) los une en un CSS y un JS ([Desarrollo](../docs/development.md#lo-que-se-publica)) |
| `acerca.html` | Qué es el proyecto, cómo se lee, cómo tratamos las fuentes, gracias con cada licencia y cómo proponer una corrección. Su único script apunta «Volver al mapa» a la vista de `?desde=…` |
| `calendario.html` | «El calendario de la Biblia»: los hechos de `explicacion` y la tabla de los trece meses, leídos de `data.core.json` con [`js/data-chunks.js`](js/data-chunks.js) (o de `data.js` desde `file://`), y los enlaces a sus fuentes, de `data.detail.json` cuando llega. Acepta `?datos=_local/…` como `index.html` |
| [`js/`](js/) | La aplicación, partida en módulos (ver abajo) |
| [`css/`](css/) | Estilos propios: `base.css`, `mapa.css`, `linea.css`, `estudio.css` y `tactil.css` (el último: pantallas táctiles), y `acerca.css` y `calendario.css` para las dos páginas sueltas |
| `kit/` | Tokens, componentes y fuentes copiados del kit de maquetas. Las fuentes tienen licencia SIL OFL 1.1 |
| `maps/` | Relieve antiguo y actual en Web Mercator |
| `_local/` | Datos de prueba. No va a git |
| `sw.js` | El service worker: guarda cada versión del sitio y la sirve con red o sin ella ([Desarrollo](../docs/development.md#sin-conexión)) |
| `sw-manifest.js` | La versión y la huella de cada fichero que `sw.js` puede servir. Lo escribe `scripts/build.py`. No va a git |

## Módulos

| Fichero | Qué hace |
|---|---|
| `js/fundir-claves.js` | Script clásico sin `defer` y sin efectos: define `fundirClaves`, la regla para juntar dos juegos de claves guardadas. Lo de aquí manda, las notas se juntan por ficha y marcadores y capítulos leídos se unen. La usa `migrar-claves.js` |
| `js/migrar-claves.js` | Script clásico sin `defer`, antes que ningún otro que lea el almacenamiento: junta las claves guardadas con el prefijo anterior con las del nuevo, `biblical-atlas:`, con `fundirClaves`. Nunca borra ni pisa. La marca `biblical-atlas:migrado` guarda una huella de cada clave antigua ya juntada: solo vuelve a juntar una que haya cambiado desde entonces, y de las notas (`notes:each`), solo la nota que cambió. Unas notas de una versión que no conoce no se tocan: las antiguas se apartan enteras. De una nota que aquí existe, otra versión se aparta y no cambia la de aquí. Una nota borrada deja en su sitio la fecha del borrado, en la misma escritura, y no vuelve por sí sola: vuelve solo si una pestaña con la versión anterior del sitio la guarda otra vez después del borrado. Otra versión guardada antes del borrado se aparta. Define también `claveLibre`, que da a cada copia apartada un nombre que no pisa otra |
| `js/base.js` | Utilidades, estado, registro de tipos, selección, cursor, reproducción, dirección, bucle de pintado, teclado y arranque |
| `js/data-chunks.js` | La carga de los datos (`BE.chunks`): el núcleo al arrancar, el detalle una sola vez cuando una ficha, el grafo, la conexión o la búsqueda lo piden, o al cargar el mapa y como mucho a los tres segundos, la ficha suelta de la dirección (`cards/`), `?datos=` y `file://`. También lo carga `calendario.html` |
| `js/language.js` | El idioma de quien lee (prototipo de [`docs/ideas/ingles.md`](../docs/ideas/ingles.md)): `?lang=`, lo guardado y, tras el lanzamiento, el navegador; el botón de la barra y la entrada del menú Estudio; la capa `data.<idioma>.json` sobre los datos y `BE.t`, las cadenas de la interfaz con el catálogo de `i18n/<idioma>.js` |
| `js/mapa.js` | MapLibre, relieve en cuatro extensiones, cortina, rutas, arcos de cartas, el «?» de los lugares desconocidos, hallazgos, etiquetas, capas, leyenda y «Mientras tanto» |
| `js/ficha.js` | Piezas comunes de las fichas: citas, fuentes y su marca (punto o aro), estado, «Por qué lo decimos», historial, «Proponer una corrección», nombres y vídeos |
| `js/trayectorias.js` | Dónde está cada persona en cada momento (quien tiene un cargo con fecha y vivió en ese mismo lugar está allí, como posición estimada, mientras nada más lo sitúa), ventanas de fecha de cartas y sucesos, y el calendario hebreo: meses de luna nueva a luna nueva, Veadar y nombres por época |
| `js/linea-filas.js` | Filas de la línea de tiempo, sin DOM: cada marca reserva el sitio de su dibujo y de su nombre entero, la primera fila libre de su carril se la queda, y ningún nombre se tapa ni se corta. También dónde entra el cursor al pulsar una marca, la certeza de una fecha y el orden del relato de los sucesos del mismo día (`BE.filas`) |
| `js/linea.js` | Línea de tiempo en seis escalas: carriles que crecen en filas, una marca por botón, filas de nuestros meses, meses hebreos y fiestas, selector «Meses», regla, bucle y marcadores |
| `js/datepicker.js` | El panel de la fecha de arriba: qué quiere decir esta fecha, sucesos cercanos y momentos clave, y elegir era, año, mes hebreo y día sin escribir |
| `js/ahora.js` | «Ahora mismo» y la sincronía por lugar |
| `js/visit-history.js` | Reglas de «Atrás» y «Adelante», sin DOM: el número y el nombre de cada entrada, si hay algo detrás o delante, los rótulos de los botones, el nombre de cada vista y el título de la pestaña (`BE.visitHistory`) |
| `js/buscar.js` | Búsqueda, preguntas de forma fija, años y atrás y adelante (`BE.historia`) |
| `js/grafo.js` | Grafo de personas y conexión entre dos |
| `js/lectura.js` | «El capítulo en el mapa»: la lectura de cualquier capítulo con datos. Es la única pantalla de un capítulo: todo enlace a uno la abre, y termina con «Aparece en», lo demás del atlas que lo cita. En lo ancho, mientras no se pulsa nada de él, la columna de la ficha es del mapa (`fichaFuera` en `js/base.js`). Un libro o un capítulo elegidos en la búsqueda lo abren (`BE.lectura.leerSel`, salvo con el grafo o la conexión abiertos): el libro en el capítulo de la última lectura si era de ese libro, si no en el 1, y sigue elegido con su ficha y su fecha ([`buscar-lectura.test.mjs`](../tests/site/buscar-lectura.test.mjs)) |
| `js/week.js`, `css/week.css` | «La lectura de la semana»: su fila en la portada, sus filas en el menú Estudio, la barra de la semana, «En esos mismos años» y la hoja para imprimir de la lectura. Lee `weekly_reading` de los datos y abre los capítulos con `BE.lectura.abrirTramo`. Las reglas puras van en `BE.week.rules` ([`week-rules.test.mjs`](../tests/site/week-rules.test.mjs), [`week.test.mjs`](../tests/site/week.test.mjs)) |
| `js/follow.js` | La barra de lo que sigues (`#follow`): un viaje, un capítulo o un recorrido. Anterior, el nombre con la posición (abre la lista), siguiente y avanzar solo, en el mismo sitio para los tres. Lo que se sigue sale de la vista, no de un estado propio: lo dan `BE.recorridos.followed`, `BE.lectura.followed` y `BE.followedJourney`. Con la ficha de un lugar, una persona o un suceso de lo que se seguía, el nombre es el camino de vuelta (`BE.historia.from`) ([`follow.test.mjs`](../tests/site/follow.test.mjs)) |
| `js/recorridos.js` | Recorridos guiados, preguntas de repaso, hoja de impresión, modo presentación, modo reunión y letra grande |
| `js/fresh.js`, `js/early.js`, `js/fonts.js` | Tres scripts cortos de la cabecera, que corren antes que la aplicación; al publicar van escritos dentro de `index.html`. `fresh.js` vuelve a cargar la página, una sola vez, si un despliegue la dejó a medias (`atlasRefresh`), sin perder lo escrito (`atlasTyped`), y pone «Volver a intentarlo» (`atlasFail`). `early.js` contesta en la portada a lo que se toca hasta que llegan los datos: cambia la dirección como un enlace (`atlasEarly`). `fonts.js` pide las letras después de los datos (`atlasFonts`) |
| `js/maplibre-load.js`, `js/maplibre-init.js` | La carga de MapLibre desde `vendor/maplibre-gl/` cuando el mapa va a verse (`loadMapLibre`): el módulo por http y https, y su copia como script clásico desde `file://` ([`scripts/bundle-maplibre.mjs`](../scripts/bundle-maplibre.mjs)) |
| `js/data-preload.js` | Pide el núcleo de los datos desde la cabecera, con prioridad baja, mientras baja la aplicación |
| `js/pref-init.js` | Antes del primer pintado: modo reunión, letra grande, si se abre en la portada y si el navegador no lleva español entre sus idiomas (la línea en inglés de la portada) |
| `js/shell.js` | El aviso de «Sin conexión» y «Compartir esta vista» en el menú Estudio |
| `js/umami.js` | El contador de visitas, solo en el dominio publicado, con título fijo y sin la consulta ni el `#` |
| `js/offline.js` | Registra `sw.js` (solo por https) y pone el aviso «Hay una versión nueva del atlas» con «Recargar», que es lo único que la activa. Lo cargan las tres páginas, con `css/offline.css` |
| `js/volver.js` | «Volver al mapa» de `acerca.html` y `calendario.html`: Atrás cuando el mapa está justo detrás, el enlace a la vista en los demás casos |
| `js/tema.js` | El modo reunión en `acerca.html` y `calendario.html`: pone `be-reunion` antes del primer pintado si está guardado y mueve la luna de su barra, con la misma clave que el mapa. También pone la letra grande guardada; el calendario tiene su botón «Aa» |
| `js/portada.js` | Portada «Entra por una pregunta»: la caja que contesta, entrar en cada destino, «Seguir donde lo dejaste», épocas y recorridos |
| `js/passage-link.js` | Enlaces a un pasaje (`#p=Hch16:1`): lee el pasaje, busca lo que lo cita con las reglas del servidor MCP del atlas, abre lo primero, lista lo demás en la ficha, abre la lectura del capítulo cuando nada lo cita y la del libro con un libro solo, avisa de lo que no se lee y da el enlace a un pasaje al menú «Compartir» («Compartir o imprimir» en lo que también se imprime) y a la cita (`BE.pasajeEnlace`) |
| `js/tipos/*.js` | Un fichero por tipo de entidad: `lugar`, `persona`, `viaje`, `parada`, `carta`, `evento`, `periodo`, `hallazgo`, `recorrido`, `libro` y `pasaje` |

La aplicación son scripts clásicos con `defer`, no módulos ES. Desde `file://` el navegador bloquea los `import` locales, y el sitio tiene que abrir con doble clic. `index.html` los carga en un orden fijo y todos comparten un solo objeto, `window.BE`. [`js/base.js`](js/base.js) va primero y crea `BE`. El arranque espera a `DOMContentLoaded`, que llega cuando ya se han ejecutado todos los scripts, así que un fichero puede usar cualquier función de otro siempre que la llame a través de `BE` en el momento de usarla.

Tres reglas para escribir un módulo:

- Cada fichero es un IIFE que empieza con `const BE = window.BE;` y publica lo suyo con `Object.assign(BE, { … })`.
- Las utilidades de `base.js` (`esc`, `norm`, `tramo`, `fechaCorta`, `citas`, `E`, `sucio`, `programar`…) se pueden copiar al cargar: `const { esc, tramo } = BE;`.
- Los datos se leen siempre como `BE.D`, `BE.L` (lugares por id), `BE.PERS` (personas por id), `BE.P` (paradas de Pablo) y `BE.VIDEOS`, porque se cargan después. Lo mismo vale para las funciones de otros ficheros, que se llaman como `BE.dondeEsta(t)` y nunca se copian al cargar.

### Registro de tipos

Cada tipo de entidad vive en `js/tipos/<tipo>.js` y se registra así:

```js
BE.tipo('lugar', {
  nodo: 'lugar',                        // icono en la lista de resultados
  existe: (id) => …,                    // ¿vale «lugar:<id>» en la dirección?
  nombre: (id) => …,                    // texto del filtro de arriba
  implicados(id, r) { … },              // añade claves («carta:romanos») a r.claves e ids a r.lugares
  momento: (id) => …,                   // fecha a la que salta el cursor al elegirlo; si falta, la primera de lo implicado
  momentoImplicado: (id) => …,          // su fecha cuando lo implica otra selección; si falta, no cuenta
  ficha: (id) => '<html>',              // la ficha del panel
  buscar: (q, nq, puntuar) => [ … ],    // resultados { grupo, sel, titulo, meta, puntos, parte? }
});
```

Un resultado con `parte` es una parte de un lugar sin ficha propia («Puerta de las Ovejas · en Jerusalén»): su `sel` es la del lugar, pero `resultadosTipos` (`js/buscar.js`) la cuenta como una fila aparte del lugar y de sus otras partes, y las preguntas de forma fija no la toman por una entidad. La ficha del lugar enseña sus partes en `partesHtml` (`js/tipos/lugar.js`).

`BE.tipo('lugar')` devuelve la definición. Registrar dos veces el mismo tipo es un error. `BE.anadirParada(r, parada)` y `BE.anadirCarta(r, carta)` ayudan a rellenar `implicados`.

### Interfaces fijas

| Interfaz | Qué hace hoy |
|---|---|
| `BE.donde(persona, t)` | Para `'pablo'`, lo mismo que `BE.dondeEsta(t)`. Para otra persona, sale de sus viajes, de los sucesos que la nombran con lugar y de sus relaciones fechadas `vivio_en`, `nacio_en` y `murio_en`. `null` si los datos no la sitúan |
| `BE.ventana(persona, fecha, lugares)` | La parte de la fecha en que los datos ponen a la persona en uno de esos lugares |
| `BE.duenoViaje(v)`, `BE.nombreDueno(v)` | Quién hace un viaje: el id de su persona, `grupo:<id del viaje>` si es de un grupo sin ficha, o `'pablo'`; y su nombre |
| `BE.acompanantes(v, orden)` | Los ids de los acompañantes de un viaje; con `orden`, solo los que van en esa parada |
| `BE.mapa.resaltar(ids)` | Resalta esos lugares en el mapa por encima de la selección. `resaltar(null)` vuelve a la selección |
| `BE.mapa.encuadrar(ids)` | Encuadra el mapa en esos lugares, fuera de las tarjetas del mapa y de la hoja inferior en el móvil |
| `BE.pintores` | Lista de funciones que el bucle de pintado llama en cada fotograma, después de las suyas, con las marcas de lo que cambió (`{ mapa, etiquetas, panel, linea, cursor }`) |
| `BE.inicios` | Funciones que se llaman una vez con los datos ya cargados, antes de leer la dirección |
| `BE.parametros` | Parámetros extra de la dirección: `{ nombre, escribir() → texto o null, leer(texto, inicial) }` |

`base.js` lee a través de `BE` estos valores, que su dueño puede cambiar desde su propio fichero sin tocar `base.js`: `BE.T_MIN` y `BE.T_MAX` (rango del cursor), `BE.velocidad()`, `BE.textoVelocidad()` y `BE.hitos()`, que pone `linea.js` (redondea la velocidad a un escalón con nombre, «3 meses por segundo», y deja elegirla con − y +); `BE.urlCapitulo(libro, cap)`, `BE.urlCita(cita)` (el capítulo en jw.org con el versículo o el tramo resaltado) y `BE.ponerLibros(lista)`, que cambia la lista de libros que entienden `citas` y la búsqueda, y que pone `tipos/libro.js`.

`trayectorias.js`, `linea.js` y `ahora.js` publican además `BE.estancias(persona)` (dónde estuvo y cuándo: sus viajes, las paradas de otro en que va con él según `companions`, sus sucesos y sus residencias; un suceso suyo en otro lugar manda sobre la parada compartida), `BE.sucesoEn(persona, t)` (el suceso del que sale el lugar que da `BE.donde`; de ahí sale el de «Mientras tanto»), `BE.presentes(t)`, `BE.edad(persona, t)`, `BE.ventanaFecha(fecha)`, `BE.diaHebreo(t)`, `BE.anioHebreo(y)` (los 12 o 13 meses del año hebreo que empieza en la primavera de `y`), `BE.nombreMes(mes, y)` (el nombre del mes en esa época), `BE.fmtMes(t, fino)` (como `fmtCursor`, con la duración real de nuestros meses), `BE.irA(t, escala)`, `BE.encuadrarTiempo(a, b)`, `BE.inicioPeriodo(p)` (el principio conocido de un periodo: su `desde`; si no tiene, `consta_desde`; si tampoco, el principio del tramo dibujado), `BE.resumenAhora(t)`, y `BE.sincronia.alternar(on, { lugar, periodo })`.

`ficha.js` publica `BE.marcaNivel(n)`, la marca del tipo de fuente que usan las fichas y los carriles (la portada escribe las mismas en su HTML): punto lleno para la Biblia o una publicación que la explica, aro para otra fuente que acompaña. El nombre va en el texto emergente y para los lectores de pantalla.

`window.__be` expone lo necesario para las pruebas en Chrome sin interfaz: `E`, `P`, `D`, `BE`, `dondeEsta`, `donde`, `ventana`, `ventanaCarta`, `ventanaEvento`, `setT`, `seleccionar`, `ponerMapa` y `map`.

### Marcos que cambian de tamaño

Dos separadores (`base.js`, `iniciarMarcos`): `#sep-panel` entre el mapa y la ficha cambia `--panel-w`, y `#sep-linea` entre el mapa y la línea cambia `--timeline-h`. Se arrastran, se mueven con las flechas (20 px; 80 con Mayúsculas; Inicio y Fin, el mínimo y el máximo) y vuelven a su tamaño con doble clic o Intro. En el móvil el asa de la hoja cambia su alto (`--hoja-h`) y, pulsada, la pliega; con la línea abierta, subir la hoja pliega antes la línea. Los tamaños se guardan en la sesión, en `biblical-atlas:marco:panel`, `:linea` y `:hoja`, y se recortan a lo que cabe al cambiar la ventana. En la pantalla ancha la línea abre alta (`min(62vh, 600px)`) si la ventana mide 1000 px de alto o más, para que al mapa le queden unos 400 px; en una pantalla más baja abre con su alto normal y la T, el botón o el separador la suben. Con el grafo o la conexión abiertos, la línea alta de inicio les deja su sitio; pedida con la T, se ve alta también con ellos. Un alto arrastrado en esta sesión gana al recargar.

### Móvil, tableta y dedo

El sitio se prueba a 390 × 844 y 430 × 932 (móvil) y a 768 × 1024 y 1024 × 768 (tableta), con toque. La página no se desplaza nunca: cada marco desplaza lo suyo.

- **Por ancho.** Hasta 760 px la ficha es una hoja inferior sobre el mapa, con su asa arriba y, justo debajo, la fila del suceso de esta fecha y el botón «Leyenda»; las seis escalas de la línea van en un desplegable (`#zoom-select`, `linea.js`). Hasta 900 px los tres mapas y el modo reunión bajan a la esquina del mapa, el grafo y la conexión tapan el mapa entero, y la lectura va encima de la ficha para que el mapa la siga. El grafo y la conexión miden su propia vista (consultas `@container`), no la ventana: estrechos, la cadena va de arriba abajo y el grafo sale en lista salvo que se pida en círculo.
- **La línea en el móvil** (hasta 760 px, última sección de `css/linea.css`). Plegada mide 48 px: reproducir, la regla con sus puntos y la fecha (`#linea-fecha`), que la abre. Lo dice una sola clase en la raíz, `be-linea-plegada`: `js/pref-init.js` la pone antes de pintar, según `biblical-atlas:pref:linea-abierta`, y después la cambia `plegarLinea` (`js/linea.js`). Los puntos salen de `momentosDePuntos`, los mismos sitios a los que van «anterior» y «siguiente», y plegada no se colocan los carriles. Con la barra de lo que se sigue, el botón de reproducir de la línea se va y quedan los puntos y la fecha. Abierta mide media pantalla, más la barra de lo que se sigue si el mapa conserva 120 px, y la ficha se queda en 126 px. «Ahora mismo» la pliega mientras está abierto, también con la sincronía encima, y la devuelve al cerrarse, salvo que quien lee la haya tocado o el teléfono haya girado (`prestarLinea`). Empezar un recorrido, un capítulo o la lectura de la semana y volver a «Inicio» también la pliegan (`BE.foldLine`), sin tocar lo guardado.
- **Con el dedo** (`@media (pointer: coarse)`, `css/tactil.css`). Cada control ofrece una diana de al menos 44 × 44 px: crece, o un `::after` transparente agranda la zona que recibe el toque sin cambiar el dibujo (los puntos del mapa, las píldoras, los enlaces sueltos). La raya de 10 px entre el mapa y la línea se sustituye por un asa de 44 px en la barra de la línea (`#linea-alto`): se arrastra igual y, pulsada, amplía la línea o la devuelve; en el móvil no cambia el alto, solo la pliega, y tirar de la barra hacia abajo también. En la línea las filas miden 44 px y ninguna marca mide menos de 44 de ancho; el nombre largo de una marca va en dos o tres líneas (el de un carril, en las que necesite). Un toque elige la marca que hay bajo el dedo o la de esa fila a menos de 12 px; un arrastre de lado mueve el tiempo aunque empiece encima de una marca, y uno vertical recorre los carriles (`linea.js`).
- `BE.ajustarAyuda(input, ...cortos)` (`buscar.js`) pone en una caja de búsqueda el texto de ayuda más largo que quepa entero, en vez de cortarlo a media palabra.

Lo que queda por debajo de 44 px tiene su equivalente de 44: «Carriles +N» y «¿Qué meses son estos?» están en el menú (…) de la línea. Con ratón, cada punto de lugar, hallazgo, viajero o candidato es un botón de al menos 24 × 24 px: un borde transparente rodea lo que se dibuja y no lo mueve, ni a su nombre (`css/mapa.css`). Los nombres de región, mar y río y el rótulo de un lugar incierto miden 24 de alto, crecidos alrededor de su centro; un nombre escondido de región, mar o río no recibe clics. Las marcas muy juntas se pisan sus zonas: un clic o un toque donde se pisan va a lo que se dibuja ahí, primero lo macizo (un punto, un cuadrado, una burbuja) y después un nombre, cuya caja es casi toda aire entre letras, o, si no hay nada, al punto más cercano (`marcaCercana`, `mapa.js`), y al acercar el mapa se separan. El ratón saca el nombre escondido de un lugar solo sobre su punto, no sobre su zona (la clase `al-raton`). Con el dedo, el toque deja un `:hover` que enseña ese nombre antes del clic; como no se veía al tocar, no cuenta como dibujado y el toque sigue yendo al punto más cercano. La guarda de accesibilidad deja pasar que algo tape en parte o del todo una marca del mapa de 24 o más (una vecina, la hoja o una tarjeta), porque su sitio lo fija el lugar: mira el tamaño de cada marca, no que dos zonas se pisen. axe acepta una diana pequeña con 24 px libres alrededor, así que una prueba aparte mide cada marca que recibe clics y falla si alguna baja de 24 × 24.

### Puntos de montaje

`index.html` trae, vacíos y con `hidden`, los contenedores de las vistas: `#vista-grafo`, `#vista-conexion` y `#vista-ahora` dentro del mapa; `#vista-sincronia` dentro de la línea de tiempo; `#vista-lectura` dentro de `#app`. Las rellenan `grafo.js` (grafo y conexión), `recorridos.js`, `lectura.js` y `ahora.js` («Ahora mismo» y sincronía), cada una desde su fichero. Si necesita otro sitio en la página, su módulo la mueve con JavaScript, sin tocar `index.html`. `#vista-portada` es la excepción: ver «Portada».

### Portada

La portada es la hoja `#vista-portada`, dentro de `#app`, y la mueve [`js/portada.js`](js/portada.js). Su primera pantalla (título, caja, ejemplos, las tres preguntas y «Dos ejemplos más») está escrita en `index.html`, con las formas de cada tipo en un solo `<svg>` (`#f-persona`, `#f-lugar`…), y pinta antes que los guiones y que `data.json`. La enseña la clase `be-con-portada` de `<html>`, que pone el guion de la cabecera cuando la dirección está vacía o lleva `portada=1`; ese guion pone también `be-reunion`, `be-letra-grande` y `be-vuelve` antes del primer pintado. Mientras está puesta, lo demás de `#app` va `inert`. El relieve (`maps/portada-relieve.webp`) solo se descarga cuando la portada sale.

- **Cada control es un enlace** a una dirección que el sitio ya entiende (`#sel=persona:pedro`, `#leer=hch-16`…), así que Ctrl o Cmd lo abren aparte. Un clic normal entra con `BE.historia.entrar(fn)` (`buscar.js`): una sola entrada de historial y la dirección aplicada con `BE.aplicarHash(false)`, como un enlace compartido. No depende del reloj: lo que cambie la vista después (el primer fotograma tarde, con el mapa cargando o en un teléfono lento; la parada de un recorrido, que llega un fotograma más tarde) es parte de la misma entrada hasta que la persona vuelve a pulsar o a teclear. Atrás y Adelante funcionan igual, y el logo pasa por `entrar` para que quitar la selección y abrir la portada sean un solo paso. Un Atrás vuelve a la portada con el foco en lo que se pulsó, el mismo desplazamiento y lo escrito en la caja.
- **La caja** usa la búsqueda del sitio: `BE.buscar`, `BE.filaResultado` (forma, palabra del tipo, título, línea y fecha), `BE.marcar`, `BE.elegirResultado` y `BE.sugerencias`. La lista de la portada es plana y va por puntos (`BE.portada.reglas.ordenPortada`); la de arriba sigue por grupos. En las dos, lo que se llama exactamente así va primero (también el nombre hasta la primera coma: «Juan, el apóstol» es «Juan»), y entre esos el que más hechos implica. La fecha de cada fila va una sola vez, en su píldora. Si dos filas de una lista son del mismo tipo y se llaman igual, cada una lleva detrás del tipo lo que la distingue, sacado de su ficha (`BE.distinguishingLine`: el parentesco si `desambiguacion` o `resumen` empiezan por él o lo dicen justo tras un primer trozo corto, «Acán de Judá, hijo de Carmí»; si no, el primer trozo de `desambiguacion` y, si no hay, el de `resumen`), para que el teléfono no la corte antes. Las palabras del principio que comparte con la línea de otra fila homónima de la misma lista se cambian por «…», así lo que las distingue queda dentro del corte. En la lista de arriba, su «N con este nombre» pasa del título a esa línea, detrás de lo que la distingue, como en la portada.
- **Antes de los datos**, un año ya contesta y un nombre dice «Cargando los nombres…». Un control pulsado cambia la dirección en el acto, con una sola entrada de historial, y deja la portada con «Abriendo el mapa…»; el arranque abre esa dirección. Otro toque la reemplaza, y Atrás o Escape vuelven a la portada. Intro pone `#q=<texto>`, y el arranque abre su primer resultado o, si no hay ninguno, se queda en la portada y lo dice. Si la carga falla, `base.js` llama a `BE.alFallar(err)` y la portada dice «No se ha podido abrir el mapa.» con un botón para volver a intentarlo.
- **«Seguir donde lo dejaste»** lee `biblical-atlas:ultima` (`{ hash, texto }`), que se escribe 400 ms después de cada vista con algo elegido o con «El capítulo en el mapa», con `BE.textoHash()`. «Olvidar esta vista» lo borra y «Deshacer» lo devuelve mientras se siga en la portada.
- **«Aa» y la luna** llaman a `BE.ponerPreferencia(nombre, on)` (`base.js`), la única que escribe `biblical-atlas:pref:letra-grande` y `:reunion`; el menú «Estudio» y la luna de la barra también pasan por ella.
- **Las épocas, los recorridos y las cifras** se pintan con los datos. Cada época abre con el cursor en su principio y la línea con toda la época, así que el mapa se encuadra en su fecha; su línea es la última frase de su resumen que nombra un libro.

[`portada-reglas.test.mjs`](../tests/site/portada-reglas.test.mjs) y [`portada-destinos.test.mjs`](../tests/site/portada-destinos.test.mjs) van sin navegador, también en [`validar.yml`](../.github/workflows/validar.yml). [`landing.test.mjs`](../tests/site/landing.test.mjs) usa Chromium. El encuadre del mapa de cada época se comprueba a mano, con el mapa cargado: «Destierro y regreso» abre sobre Mesopotamia y Judá.

### Atrás y adelante

Dos flechas, «Atrás» y «Adelante», llevan a la vista anterior y a la siguiente de la visita. En el ordenador van en la barra, junto al logo; hasta 760 px de ancho van en la fila de la hoja, a la izquierda de «Leyenda», que se ve también con la hoja plegada. La lectura tapa esa fila en el teléfono, así que lleva su propia pareja junto a «Cerrar» (`BE.historia.pareja()`, una copia ya pintada de la de la hoja). Con el dedo miden 44 × 44 px. La portada las tapa. El diseño, y por qué ahí, está en [atras-adelante.md](../docs/ideas/atras-adelante.md) (opción E).

- **Recorren lo mismo que el navegador**, porque llaman a `history.back()` y `history.forward()`. Las entradas las crea `BE.historia` (`buscar.js`): una ficha abierta o quitada (también al soltar una marca de la línea con un segundo clic), un año buscado, el grafo, la conexión, la lectura y cada pasaje, cada parada de un recorrido, la portada, «Ahora mismo» y la sincronía. Mover o ampliar el mapa, arrastrar la línea, reproducir, las flechas y el mapa base no crean entrada: se quedan en la entrada en la que se está.
- **Cada entrada guarda también lo que la dirección no dice.** El encuadre del mapa, `frame: { lon, lat, zoom }`, que `mapa.js` escribe cada vez que el mapa se para (`moveend`, `BE.historia.encuadre`), y la marca de la línea pulsada la última vez, `mark`, con `lane`, el id de la persona, si se pulsó en su carril. Atrás, Adelante y una recarga ponen el mapa como se dejó (`BE.mapa.ponerMarco`, sin animar) en vez de encuadrar la selección, y la línea recupera la marca, así que un primer clic en ella la suelta. Con `lane` vuelve también el carril de esa persona: solo está mientras ella o una de sus marcas está elegida, y sin él la barra de un viaje de Jesús volvía elegida pero sin carril donde verse. Una entrada nueva empieza sin ninguno de ellos, y un enlace compartido abre como siempre, con el encuadre de su selección.
- **Cada entrada lleva su número y su nombre** en `history.state`: `{ visit, step, name }`, como `{ visit: "mupfuruxcccx", step: 3, name: "Samotracia" }`, y a veces `frame`, `mark` y `lane`. La pestaña guarda en `sessionStorage`, en `biblical-atlas:visitas`, los nombres de cada visita por número: `[[visit, [nombre0, nombre1, …]], …]`, las 8 últimas. «Atrás» se enciende si `step > 0`; «Adelante», si la lista sigue después de `step`. El navegador no dice ni lo uno ni lo otro, y no deja leer las entradas vecinas.
- **Quién escribe el estado.** Solo `BE.historia`: al cargar la página (una recarga o volver desde otra página conservan visita y número; sin estado nuestro empieza una visita, número 0), al crear cada entrada (la lista se corta después del número de ahora, como hace el navegador) y en `sello()`, que `base.js` llama justo antes de escribir la dirección: pone el nombre de la vista, el título de la pestaña y los botones, y crea antes la entrada si la vista cambió sin pintarse todavía. `base.js` y `portada.js` conservan `history.state` al reescribir la dirección.
- **Lo que llega de fuera.** Un enlace con «#» o una dirección escrita a mano crean una entrada sin estado justo después de la nuestra: al llegar, `popstate` le pone el número siguiente y su nombre. Una entrada sin estado a la que se llega yendo atrás o adelante (una pestaña abierta antes de los botones) no es nueva: ahí empieza una visita, con Atrás apagado. Salir por un enlace a otra página tira las entradas de delante, también de la lista. Solo cuenta un clic sencillo en un enlace http(s) que se abre en esta pestaña: un `mailto:`, una pestaña nueva (las citas y fuentes de jw.org), una descarga o un clic con Ctrl, ⌘, Mayúsculas o Alt dejan la página abierta, y lo de delante sigue ahí. Donde existe la Navigation API, `navigation.canGoBack` y `canGoForward` confirman lo que dicen los números (con más de 50 entradas el navegador olvida las primeras), y la entrada vecina tiene que ser de esta misma página: si se fue a otra página del sitio escribiendo su dirección, sin pasar por un enlace, Adelante se apaga y la lista se corta ahí. Sin la API, ese caso enciende Adelante con el nombre de antes y lleva a la otra página. «Volver al mapa» de Acerca de y del calendario vuelve con Atrás a la entrada del mapa de la que se salió, con su visita y su Atrás, si el mapa está justo detrás y se salió del mapa y no de la portada ([`js/volver.js`](js/volver.js)); desde un enlace compartido, una pestaña nueva, otra sección de la página o la portada, es el enlace a la vista y empieza otra visita. Al salir por un enlace, la entrada escribe antes su dirección.
- **La lista vive también en memoria.** Si `sessionStorage` no se deja leer o escribir (almacenamiento bloqueado o lleno) o guarda algo ilegible, los botones usan la copia en memoria mientras la página está abierta. Tras una recarga sin almacenamiento, el número sigue diciendo si hay algo detrás, pero no su nombre ni lo que hay delante.
- **Cada entrada nueva escribe su dirección en el mismo fotograma**, no 250 ms después, y Atrás y Adelante la escriben antes de irse. Así dos vistas elegidas muy seguidas tienen cada una la suya, y Atrás justo después de elegir vuelve a la vista de antes y no a la de dos pasos atrás. Varias pulsaciones seguidas cuentan desde el número al que van las anteriores, aún de camino: nunca pasan de la primera vista ni de la última, y nunca sacan del sitio.
- **Lo que cambia sin tocar nada no crea entrada.** Al cargar la página, al entrar desde la portada y tras Atrás o Adelante, lo que la vista pone después por su cuenta es parte del mismo paso, hasta que la persona pulsa o teclea. Tras entrar desde la portada, solo cuenta una pulsación después de un fotograma pintado: en un equipo lento, tocar mientras se pinta el destino no crea una segunda entrada.
- **Un recorrido es una entrada.** Elegido desde la búsqueda o desde el enlace de una ficha, la dirección ya dice la parada en la que va a abrir (la de la dirección, la guardada o la primera) antes de que el recorrido la ponga, así que el historial no ve el recorrido sin parada como otra vista.
- **El nombre** sale de la vista (`BE.visitHistory.viewName`): la ficha («Samotracia»), «la portada», «Lectura de Hechos 16, pasaje 3», «Grafo de Pablo», «Conexión entre Loida y Pablo», «De Babilonia a Jerusalén, parada 4», «Quién había en Corinto», «Ahora mismo en c. 50 e.c.» o, sin nada elegido, «El mapa en c. 50 e.c.». «Ahora mismo» y «Quién había en un lugar» dan nombre a la vista aunque detrás haya una lectura o un recorrido. Un nombre que diría lo mismo que el de la entrada de detrás lleva la fecha: un año buscado con la ficha de Pedro abierta es «Pedro en c. 607 a.e.c.». Un año buscado con la lectura abierta la cierra, en la misma entrada; Atrás la vuelve a abrir. La fecha es la de la barra, pintada antes de leerla. Antes de un nombre que empieza por «i» o «hi» va «e»: «Conexión entre Abrahán e Isaac». El rótulo de cada botón (`aria-label` y `title`) es «Atrás: Samotracia» o «Adelante: Neápolis»; apagados, «No hay nada atrás» y «No hay nada adelante». El título de la pestaña es «Samotracia · biblical-atlas»; en la portada, el suyo de siempre, también al abrirla con el logo: la portada se decide por la vista, no por la dirección, que aún es la de antes.
- **El foco** se queda en el botón pulsado. Si se apaga (se llegó al principio o al final), pasa al otro, una vez pintados los dos.

[`visit-history.test.mjs`](../tests/site/visit-history.test.mjs) prueba las reglas sin navegador, también en [`validar.yml`](../.github/workflows/validar.yml). [`historia.test.mjs`](../tests/site/historia.test.mjs) usa Chromium: tres fichas, una relación y «Ahora mismo», y Atrás y Adelante del sitio y del navegador llegan a la misma vista. Prueba también el almacenamiento bloqueado, las pulsaciones seguidas, Atrás justo después de elegir, un recorrido compartido, una entrada sin estado, otra página escrita a mano, los enlaces que no cierran la página, una marca de la línea elegida y soltada con un segundo clic, la pareja de la lectura en el teléfono, un toque en un equipo lento al entrar desde la portada, los nombres repetidos, Alt, ⌘ y Ctrl con las flechas en el separador de la ficha, la cortina, «Meses» y el panel de la fecha, un recorrido abierto desde la búsqueda o desde una ficha, «Volver al mapa» (también una dirección copiada sobre la portada, una recarga sin la Navigation API y un clic con Ctrl o ⌘) y, con el mapa cargado, el encuadre que guarda cada entrada: con una selección, en un recorrido, sin selección tras una recarga o un salto en el tiempo, y sin escribir nada al cambiar el tamaño de la ventana. [`timeline-marks.test.mjs`](../tests/site/timeline-marks.test.mjs) prueba que, tras Atrás, una recarga o la vuelta desde «Acerca de», el primer clic en la marca la suelta.

### Enlace a un pasaje

`#p=<pasaje>` abre el atlas en lo que cuenta ese pasaje: `#p=Hch16:1` lleva el cursor a la fecha del suceso que lo cita, encuadra su lugar o su parada y abre su ficha. Las reglas son las de `lookup_passage` del servidor MCP del atlas ([`internal/atlas/reference.go`](https://github.com/GeiserX/biblical-atlas-mcp/blob/main/internal/atlas/reference.go)), escritas otra vez en [`js/passage-link.js`](js/passage-link.js), para que el sitio y el servidor contesten lo mismo.

- **El pasaje.** Un libro y un tramo: un capítulo (`Hch16`), varios (`Hch16-17`), un versículo (`Hch16:1`), versículos de un capítulo (`Hch16:1-5`) o de dos (`Hch13:1-14:28`). Un libro de un solo capítulo se cita por versículo (`Flm10`). Los elementos de una coma que se tocan son un tramo (`Hch16:1,2` queda `Hch16:1-2`); los que no se tocan, como `Hch16:1,5`, tienen su propio aviso. El libro vale con cualquiera de sus formas de `data/books.yaml` (nombre, abreviatura de la TNM, slug, formas de búsqueda y formas habladas), sin contar tildes, mayúsculas, espacios, puntos ni guiones. La dirección lo vuelve a escribir con la abreviatura sin tildes: `#p=Génesis%2012:1` queda `#p=Ge12:1`.
- **Las referencias de los datos** se parten como en el servidor: `;` separa partes, una parte sin libro es del libro de antes, cada elemento de una coma es su propio tramo («Gé 6:1, 2, 4» no cita el versículo 3) y dos elementos que se tocan se juntan.
- **Qué lo cita.** Un dato cita el pasaje cuando alguno de sus tramos comparte un versículo con él. Se busca en este orden: los sucesos, por sus `pasajes` (la misma regla que `lookup_passage`); las paradas de los viajes, las cartas y los viajes, por su `referencia`. Dentro de cada grupo, primero los que lo citan en su pasaje principal (el primero de `pasajes`; en una `referencia`, su primera parte hasta el «;») y después los que lo citan más abajo, cada parte por la fecha que les da la línea de tiempo. Así `#p=Hch13:1-14:28` abre «El espíritu aparta a Bernabé y Saulo en Antioquía» y no «Nace Isaac», que cita Hch 13:17-20 en su segundo pasaje. Las paradas siguen detrás de los sucesos, como en el servidor.
- **Lo que se abre.** El primero. La ficha lleva debajo una tarjeta con el pasaje, el enlace para leerlo en jw.org y, si lo citan varios, la lista de los demás (ocho a la vista y el resto en «Ver las otras N»); elegir otro deja la lista y el pasaje en la dirección, y elegir algo que no lo cita los quita. Un enlace con `p` y `sel` abre esa ficha con la lista.
- **Si nada lo cita**, se abre la lectura de su capítulo (el primero, si el tramo cruza capítulos), y al principio una línea dice que nada del atlas lo cita, con el pasaje enlazado a jw.org en su versículo. La dirección lleva `p` y `sel=pasaje:...`, y elegir otra cosa quita `p`.
- **Un libro solo** (`#p=Rut`, `#p=Génesis`) abre la ficha del libro y se escribe con su abreviatura (`#p=Ge`). Un libro no es un pasaje: su cita no lleva enlace a un pasaje, se llegue como se llegue.
- **Lo que no se lee como un pasaje** no elige nada y tiene su aviso: un libro que no existe, un capítulo o un versículo que su libro no tiene, o dos tramos separados (`#p=Hch16:1,5`). «Cerrar» o Escape quitan el aviso.
- **«Compartir»**, al pie de cada ficha, copia el enlace a esa ficha, o al pasaje que la abrió, y también su cita. En un recorrido y en la lectura de un capítulo se llama «Compartir o imprimir», porque también da la hoja. En la ficha de un suceso, una parada, una carta o un viaje, la cita añade el enlace al pasaje que la abrió o, si no la abrió ninguno, a su primer pasaje («Nace Isaac», abierto con Hechos 13, cita Hechos 13; abierto en el mapa, Génesis 21). Si ese pasaje abriría primero otra ficha, el enlace lleva también `sel`. Un capítulo no tiene ficha: se comparte desde la cabecera de su lectura. Ahí «Copiar enlace» da la dirección de la vista, que abre la misma lectura, y la cita es la del pasaje abierto. Si el capítulo no tiene ninguno, es la del capítulo, y su enlace va sin `sel`: abre lo primero que lo cita o, si nada lo cita, su lectura.
- **Atrás y Adelante.** Un enlace con `#p=` crea su entrada como cualquier enlace con «#»; la dirección se reescribe con `t`, `sel` y `p`, así que Atrás vuelve a la vista de antes y Adelante devuelve la ficha con su lista. `p` cuenta como parte de la vista: un enlace que no abre nada tiene su propia entrada, con el nombre del pasaje («Enlace a Hch16:1,5»).

[`enlaces-pasaje-reglas.test.mjs`](../tests/site/enlaces-pasaje-reglas.test.mjs) prueba las reglas sin navegador y lee cada referencia de los datos, también en [`validar.yml`](../.github/workflows/validar.yml). [`enlaces-pasaje.test.mjs`](../tests/site/enlaces-pasaje.test.mjs) usa Chromium: un pasaje que cita un dato, varios, el pasaje principal antes que el resto, ninguno (la lectura del capítulo), un libro solo, lo que no se lee, un tramo, un libro con tilde, los enlaces de ejemplo, Atrás tras un enlace, con y sin selección, y «Enlace al pasaje».

### Datos de prueba

`index.html?datos=_local/<nombre>/data.json` carga otros datos: el `data.core.json` y el `data.detail.json` de esa carpeta o, si no tiene núcleo, su `data.json` entero. Solo acepta rutas dentro de `_local/` que acaben en `.json`; cualquier otra cosa enseña un error en la ficha. Desde `file://` carga el `data.js` de la misma carpeta. Para compilar ahí sin pisar `site/data.json`:

```bash
python3 scripts/build.py --out site/_local/<nombre>/
```

## Cómo se repartió el trabajo

El sitio está partido en módulos para que varias personas puedan trabajar en él a la vez sin pisarse. Mientras construimos v1 y v2, cada fichero tuvo un solo dueño, y los cambios en `base.js`, `base.css` o `index.html` se pedían por escrito y se aplicaban al integrar. El reparto fue este:

| Ficheros | Trabajo |
|---|---|
| `js/base.js`, `css/base.css`, `index.html` | Congelados |
| `js/mapa.js`, `js/ficha.js`, `js/tipos/lugar.js`, `js/tipos/carta.js`, `js/tipos/hallazgo.js`, `css/mapa.css`, `maps/*` | Mapa |
| `js/trayectorias.js`, `js/linea-filas.js`, `js/linea.js`, `js/ahora.js`, `js/tipos/viaje.js`, `js/tipos/parada.js`, `js/tipos/evento.js`, `js/tipos/periodo.js`, `css/linea.css` | Tiempo |
| `js/buscar.js`, `js/grafo.js`, `js/lectura.js`, `js/recorridos.js`, `js/portada.js`, `js/tipos/persona.js`, `js/tipos/pasaje.js`, `js/tipos/libro.js`, `js/tipos/recorrido.js`, `css/estudio.css` | Estudio |

`data.json`, `data.js`, los dos trozos y los tres índices de vídeos son derivados y nadie los edita a mano.
