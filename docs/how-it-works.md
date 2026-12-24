# Cómo funciona

La confianza que pide un mapa de la Biblia se gana con dos cosas: saber qué fuente sostiene cada dato y poder comprobarlo. Esta página explica las dos, y cómo está montada la aplicación.

## Cómo tratamos las fuentes

- **Cada dato enlaza a su fuente.** Lleva un resumen corto, escrito con nuestras palabras, y el enlace a la página donde se lee completo.
- **Cada dato dice por qué.** En cada ficha, «Por qué lo decimos» cuenta qué pasaje o qué párrafo lo sostiene.
- **Gana la publicación más reciente.** Si dos publicaciones lo explican de forma distinta, vale la más nueva, y el cambio queda en el historial del dato con la fuente antigua y la nueva.
- **Lo incierto se ve incierto.** Un lugar que nadie sitúa con seguridad lleva sus candidatos, nunca un punto inventado, y el mapa solo lo enseña, con un «?», cuando lo abres o abres un viaje, un capítulo o un suceso que pasa por él. Una fecha calculada por nosotros lo dice y queda pendiente hasta que una fuente la dé.

Cada hecho, y cada hecho anidado (una relación, una parada, un candidato, un nombre), lleva cuatro campos obligatorios: `sources`, `reason` (por qué hacemos esa asociación), `checked_on` (el día en que se leyó la fuente) y `status` (`verified` o `pending`). Un hecho sin ellos no pasa la validación. Todo esto está escrito, dato a dato, en el [registro de investigación](investigacion/registro/index.md); el método completo, las reglas de las fuentes y el esquema de cada tipo están en [`docs/investigacion/README.md`](https://github.com/GeiserX/biblical-atlas/blob/main/docs/investigacion/README.md).

## Del YAML al mapa

```mermaid
flowchart LR
    Y[data/: un YAML por entidad<br/>lugares, personas, viajes, cartas,<br/>sucesos, periodos, hallazgos, recorridos,<br/>fuentes, libros, calendario, cobertura]
    B[scripts/build.py]
    J[site/data.json y data.js]
    S[site/stats.json]
    Q[dist/biblical-atlas.sqlite]
    R[docs/investigacion/registro/]
    A[La aplicación: site/]
    D[Esta documentación: site/docs/]
    P[GitHub Pages]
    Y --> B
    B --> J
    B --> S
    B --> Q
    B --> R
    J --> A
    R --> D
    A --> P
    D --> P
```

- `scripts/build.py` lee `data/`, comprueba que cada id citado existe, crea los capítulos de la Biblia que ninguna fuente escribe (`mateo-26` sale de `data/books.yaml`) y escribe lo derivado. Nada de eso se edita a mano; `data.json`, `data.js` y `stats.json` no se versionan.
- `scripts/validate.py` comprueba el esquema, las fechas, los textos de más de 40 palabras, el vocabulario de las relaciones y la cobertura de la Biblia. Con `--links` pide cada URL una vez. `scripts/review.py` lista lo que lleva más de un año sin releer.
- El sitio se publica en GitHub Pages en cada cambio de `main` (`pages.yml`): compila los datos, prepara con `scripts/publish.py` la copia que se publica, construye esta documentación en su carpeta `docs/` y lo sube todo como un solo artefacto.

## La aplicación

- **Estática.** `index.html`, `acerca.html`, `calendario.html`, los scripts de `js/` y las hojas de `css/` funcionan tal cual en tu ordenador. Al publicar, `scripts/publish.py` une los de `index.html` en un CSS y un JS, y escribe dentro de la página los que corren antes de pintar, para que la primera visita pida menos ficheros. No hay servidor, base de datos en línea ni cuentas.
- **Scripts clásicos que comparten `window.BE`.** No usa módulos ES porque desde `file://` el navegador bloquea los `import` locales, y el sitio tiene que abrir con doble clic. Cada tipo de entidad se registra en su propio fichero (`js/tipos/`).
- **MapLibre GL** dibuja el mapa, y se carga cuando el mapa va a verse, no con la portada. El relieve antiguo es propio, hecho con Natural Earth y datos de elevación abiertos, en cuatro extensiones que se funden al acercarte. El mapa actual usa las teselas de OpenFreeMap con el estilo Positron.
- **Dónde está cada persona en cada momento.** Una parada anclada va en su fecha; las paradas en tiempo narrativo se reparten entre las dos anclas que las rodean, y el marcador lleva entonces un halo discontinuo y el rótulo «posición estimada». Fuera de las fechas de los datos, la ficha dice que no sabemos dónde estaba.
- **Vídeos de jw.org.** Cada lugar, persona y capítulo tiene su lista de vídeos públicos que lo mencionan, con el título, el enlace y el número de menciones.
- **Enlaces a un pasaje.** `#p=Hch16:1` busca lo que cita el pasaje con las reglas de `lookup_passage`, la herramienta del [servidor MCP del atlas](https://github.com/GeiserX/biblical-atlas-mcp), para que los dos encuentren los mismos sucesos. El orden es del sitio: el servidor los devuelve por fecha, sin poner delante el pasaje principal. Un dato lo cita cuando uno de sus tramos comparte un versículo con él, y cada elemento de una coma es su propio tramo: «Gé 6:1, 2, 4» no cita el versículo 3. El orden: los sucesos por sus `pasajes`; después las paradas de los viajes, las cartas y los viajes por su `referencia`. Dentro de cada grupo, primero los que lo citan en su pasaje principal (el primero de `pasajes`, o la primera parte de `referencia` hasta el «;») y después los demás, cada parte por la fecha que les da la línea de tiempo y, con la misma fecha, por el orden del relato: un discurso que repasa la historia no adelanta lo que recuerda. Se abre el primero y la ficha lista los demás. Si nada lo cita, se abre la lectura de su capítulo con una línea que lo dice; un libro solo (`#p=Rut`) abre la ficha del libro.

Los módulos, las interfaces y cómo añadir un tipo están en [`site/README.md`](https://github.com/GeiserX/biblical-atlas/blob/main/site/README.md); las decisiones tomadas, en [Decisiones](decisiones.md).

## Qué no hace

- No explica ni interpreta la Biblia. Sitúa el relato en su lugar y en su tiempo y lleva siempre a leer el pasaje.
- Hoy solo se publica en español. Los demás idiomas están [diseñados](https://github.com/GeiserX/biblical-atlas/blob/main/docs/ideas/idiomas.md), no hechos.
- No hay cuentas ni cookies. En el dominio publicado, un contador de visitas propio (Umami) cuenta las páginas abiertas con un título fijo, sin consulta ni fragmento (`#`), y respeta «No rastrear» (Do Not Track). Cada visita se guarda 12 meses y después se borra. Lo que recuerda (la última vista, tus notas, los capítulos leídos, la letra grande, el modo reunión) vive solo en el almacenamiento de tu navegador.

## Licencia

[GPL-3.0-or-later](https://github.com/GeiserX/biblical-atlas/blob/main/LICENSE) para el código y los datos propios. Las coordenadas de OpenBible.info son CC BY 4.0, Natural Earth es dominio público y el resto de los créditos, con la licencia de cada uno, está en [Acerca de](https://biblical-atlas.geiser.cloud/acerca.html#gracias).
