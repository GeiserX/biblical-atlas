---
hide:
  - navigation
---

# biblical-atlas { .ba-visually-hidden }

<p align="center">
  <img src="images/banner.svg" alt="biblical-atlas: la Biblia en el mapa y en el tiempo" width="100%">
</p>

<p align="center">
  <a href="https://biblical-atlas.geiser.cloud/"><img alt="Sitio" src="https://img.shields.io/website?url=https%3A%2F%2Fbiblical-atlas.geiser.cloud%2F&style=flat-square&label=aplicaci%C3%B3n&labelColor=1f3b30&up_color=4e6d57&up_message=en%20l%C3%ADnea&down_message=ca%C3%ADda"></a>
  <a href="https://github.com/GeiserX/biblical-atlas/actions/workflows/validar.yml"><img alt="Validación de los datos" src="https://img.shields.io/github/actions/workflow/status/GeiserX/biblical-atlas/validar.yml?style=flat-square&label=validar&labelColor=1f3b30"></a>
  <a href="https://github.com/GeiserX/biblical-atlas/stargazers"><img alt="Estrellas en GitHub" src="https://img.shields.io/github/stars/GeiserX/biblical-atlas?style=flat-square&logo=github&label=estrellas&labelColor=1f3b30&color=4e6d57"></a>
  <a href="https://github.com/GeiserX/biblical-atlas/blob/main/LICENSE"><img alt="Licencia GPL-3.0-or-later" src="https://img.shields.io/github/license/GeiserX/biblical-atlas?style=flat-square&label=licencia&labelColor=1f3b30&color=4e6d57"></a>
</p>

---

**biblical-atlas** es un mapa y una línea de tiempo que se mueven con una sola fecha, para estudiar la Biblia en familia. Eliges un año y ves quién vivía, dónde estaba y qué pasaba alrededor, de Adán a Juan en Patmos. Cada dato enlaza a su fuente. La aplicación está en [biblical-atlas.geiser.cloud](https://biblical-atlas.geiser.cloud/); estas páginas explican cómo usarla, de dónde salen los datos y cómo ayudar. Empieza por [Primeros pasos](getting-started.md) y sigue con [Uso](usage.md). Si prefieres ir paso a paso, mira los [recorridos de uso](user-journeys.md).

<div class="grid cards ba-cards" markdown>

-   :material-play-circle-outline: **[Primeros pasos](getting-started.md)**

    ---

    Abre la aplicación, entiende la portada y, si quieres, sírvela desde tu propio ordenador.

-   :material-map-search-outline: **[Uso](usage.md)**

    ---

    El mapa, la línea de tiempo, las fichas, la búsqueda, el grafo, «El capítulo en el mapa» y los recorridos guiados.

-   :material-source-branch: **[Cómo funciona](how-it-works.md)**

    ---

    Un YAML por entidad, una compilación y un sitio estático. Las reglas de las fuentes y lo que no hacemos.

-   :material-table-search: **[Registro de investigación](investigacion/registro/index.md)**

    ---

    Cada afirmación con su fichero, su fuente, el día en que se leyó y por qué la asociamos.

</div>

## La aplicación

![El mapa en el año 50: el segundo viaje misional de Pablo, la ficha de Samotracia con su pasaje, y la línea de tiempo con las eras, el imperio, los emperadores y los reyes](images/screenshots/mapa.png)

<div class="ba-phone-gallery" markdown>
<figure markdown>
![El mapa en el móvil, con la ficha en una hoja inferior y la línea de tiempo plegada en una sola línea al pie](images/screenshots/mapa-mobile.png)
<figcaption>En el móvil</figcaption>
</figure>
<figure markdown>
![La ficha de Filipos en la hoja inferior, bajo el mapa](images/screenshots/ficha-mobile.png)
<figcaption>Una ficha</figcaption>
</figure>
<figure markdown>
![Hechos 16 en «El capítulo en el mapa»: el pasaje que se lee, su lugar en el mapa y la barra para pasar al siguiente](images/screenshots/lectura-mobile.png)
<figcaption>El capítulo en el mapa</figcaption>
</figure>
<figure markdown>
![La tercera parada del recorrido guiado de Pedro, con su barra encima de la línea de tiempo](images/screenshots/recorrido-mobile.png)
<figcaption>Recorrido guiado</figcaption>
</figure>
</div>

Una fecha lo mueve todo: arrastra el cursor o pulsa reproducir y el mapa enseña dónde estaba cada uno. Un lugar, una persona o un suceso abren su ficha, con los pasajes para leer en jw.org y los vídeos de jw.org que lo nombran. La búsqueda entiende nombres, capítulos («Hch 16») y años. Encima van las vistas de estudio: el [grafo de personas](usage.md#grafo-de-personas-y-conexión-entre-dos), [El capítulo en el mapa](usage.md#el-capítulo-en-el-mapa), los cuatro [recorridos guiados](usage.md#recorridos-guiados), el modo presentación para la tablet o el televisor y la página [El calendario de la Biblia](https://biblical-atlas.geiser.cloud/calendario.html).

## Qué cubre

- De Adán a Juan en Patmos: los reyes de Judá e Israel, Judá bajo los medos y los persas, Babilonia a lo largo de los siglos, la vida de Jesús con los cuatro evangelios en armonía, todo Hechos y los viajes y las cartas de Pablo y de Pedro.
- Un lugar de sitio desconocido no se dibuja. Al abrirlo, o al abrir un viaje, un capítulo o un suceso que pasa por él, sale un «?» pequeño donde lo propone la fuente, nunca un punto seguro.
- Cada persona con sus nombres por época, sus relaciones con su verbo y su pasaje, y su posición en cada momento.
- Cuántas fichas hay de cada tipo, al día: la portada del [registro](investigacion/registro/index.md).

## Cómo se hace

- Los datos son un YAML por entidad en `data/`. `scripts/build.py` los compila en el `data.json` que lee la aplicación, en una base SQLite y en el [registro de investigación](investigacion/registro/index.md). Nada se edita a mano dos veces.
- La aplicación es un sitio estático: MapLibre GL para el mapa, mapas propios hechos con datos abiertos, sin servidor y sin cuentas. Su código abre sin compilar, incluso desde `file://`.
- Cada hecho lleva su fuente, su razón, el día en que se leyó y su estado. Una vez al año se vuelve a mirar. Los detalles están en [Cómo funciona](how-it-works.md).

## Qué no hace

- No es un sitio de jw.org ni habla en su nombre. No explica ni interpreta la Biblia: cada ficha lleva al pasaje y a las publicaciones que lo sostienen.
- No entra nada de otras confesiones, ni una fecha sin fuente.

## Privacidad

- Sin cuentas ni cookies. Umami, alojado en un servidor propio (`umami.geiser.cloud`), cuenta las visitas con un título fijo, sin enviar consulta ni fragmento (`#`), y respeta «No rastrear» (Do Not Track). Lo que recuerda (la última vista, tus notas, los capítulos leídos, la letra grande) se guarda solo en tu navegador.
- MapLibre GL está alojado en el propio sitio. Solo el mapa actual pide teselas a OpenFreeMap, y a jw.org solo se va cuando pulsas un enlace.

## Ayuda

- Un dato mal: «Proponer una corrección» en la ficha abre una incidencia en GitHub con el fichero ya puesto. Solo pide qué está mal, qué debería decir y la página que lo sostiene.
- Un cambio tuyo: [Desarrollo](development.md) explica cómo compilar, validar y proponer un PR. Lo decidido está en [Decisiones](decisiones.md) y lo que queda, en la [Hoja de ruta](hoja-de-ruta.md).
- Un problema de seguridad: la [política de seguridad](https://github.com/GeiserX/biblical-atlas/blob/main/SECURITY.md), nunca una incidencia pública.

## Registro, por tipo

[Lugares](investigacion/registro/lugares.md) · [Personas](investigacion/registro/personas.md) · [Viajes y paradas](investigacion/registro/viajes.md) · [Cartas](investigacion/registro/cartas.md) · [Eventos](investigacion/registro/eventos.md) · [Periodos](investigacion/registro/periodos.md) · [Hallazgos](investigacion/registro/hallazgos.md) · [Recorridos](investigacion/registro/recorridos.md) · [Libros y calendario](investigacion/registro/libros.md) · [Cobertura de la Biblia](investigacion/registro/cobertura.md) · [Fuentes](investigacion/registro/fuentes.md) · [Pendiente de verificar](investigacion/registro/pendientes.md)

## Licencia

[GPL-3.0-or-later](https://github.com/GeiserX/biblical-atlas/blob/main/LICENSE) para el código y los datos propios. Los mapas y los datos de terceros conservan cada uno su licencia, listada en [Acerca de](https://biblical-atlas.geiser.cloud/acerca.html#gracias).
