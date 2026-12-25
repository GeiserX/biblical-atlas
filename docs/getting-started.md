# Primeros pasos

La aplicación vive en [biblical-atlas.geiser.cloud](https://biblical-atlas.geiser.cloud/). No hay nada que instalar ni ninguna cuenta que crear: se abre en el navegador, en el ordenador, en la tablet o en el móvil.

## La portada

La primera vez, el sitio abre en la portada. Arriba están la caja de búsqueda y la lectura de esta semana. Debajo, los cuatro recorridos guiados, unas preguntas con su respuesta y las épocas de la Biblia. Todo lleva al mapa con la fecha ya puesta.

![La portada: la caja que busca una persona, un lugar, un suceso, un capítulo o un año, la lectura de esta semana y los cuatro recorridos guiados](images/screenshots/portada.png)

Con una dirección que ya lleva una vista (por ejemplo, un enlace que te han pasado) el sitio abre directamente en el mapa. Para volver a la portada, pulsa el nombre de arriba a la izquierda.

## Lo que ves en el mapa

Tres marcos gobernados por una sola fecha:

- **El mapa**, arriba a la izquierda. Antiguo, actual o los dos con una cortina. Los puntos son lugares; las líneas, viajes; los arcos, cartas.
- **La ficha**, a la derecha (en el móvil, una hoja inferior). Lo seleccionado, con sus pasajes, sus fuentes y sus vídeos.
- **La línea de tiempo**, abajo. Va de milenios a días. El cursor es la fecha que manda.

Prueba esto en el primer minuto:

1. Escribe «Hch 16» en la búsqueda (o pulsa `/`). El cursor va al año 50, el mapa encuadra los lugares del capítulo y se abre su lectura, con el enlace a jw.org.
2. Arrastra el cursor de la línea de tiempo. Pablo se mueve por su ruta y la ficha de la fecha dice qué pasa.
3. Pulsa «Actual» y luego «Cortina», en la barra de arriba. En una pantalla estrecha solo se ven sus iconos, el segundo y el tercero de tres, arriba o sobre el mapa. Los mismos lugares sobre el mapa de hoy.

Todo lo demás está en [Uso](usage.md).

## Servirla desde tu ordenador

Para trabajar con los datos, o para tenerla sin depender del sitio, hace falta Python 3.12 o más nuevo:

```bash
git clone https://github.com/GeiserX/biblical-atlas.git
cd biblical-atlas
pip install -r requirements.txt
python3 scripts/build.py
cd site && python3 -m http.server 8080
```

Abre <http://localhost:8080>. `scripts/build.py` escribe `site/data.json`, `site/data.js` y `site/stats.json` a partir de `data/`; sin ese paso el mapa no tiene datos.

`site/index.html` también abre con doble clic, desde `file://`, con tres límites: el relieve antiguo va como imagen bajo el mapa (el navegador no deja a MapLibre leer ficheros locales), la cortina no está disponible y las fichas no muestran vídeos.

MapLibre GL JS 6.11.2 está alojado en `site/vendor/maplibre-gl/`, así que el mapa antiguo funciona sin conexión. Solo el mapa actual usa las teselas de [OpenFreeMap](https://openfreemap.org/) con el estilo Positron, sin clave; si ese estilo no responde, pasa a una imagen propia.

## Qué hacer después

- [Recorridos de uso](user-journeys.md): doce cosas que puedes hacer, paso a paso.
- [Uso](usage.md): cada vista, la dirección de la página y el teclado.
- [Cómo funciona](how-it-works.md): cómo tratamos las fuentes y cómo está montada la aplicación.
- [Desarrollo](development.md): compilar, validar y proponer un cambio.
