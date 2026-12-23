# Vídeos de jw.org por lugar, persona y pasaje

El atlas guarda qué vídeos públicos de jw.org hablan de cada lugar, de cada persona y de cada capítulo de la Biblia. Con eso, la ficha de Filipos enseña los vídeos que hablan de Filipos; la de una persona, los suyos; y la de Hechos 16 y su modo lectura, los que citan ese capítulo. Cada uno enlaza a su página en jw.org.

En el repositorio solo hay resultados: título, enlace, fecha y recuentos. No hay ningún texto de los vídeos ni de sus subtítulos, y tampoco la herramienta que hace las listas.

## Las tres listas

Cada una está en dos sitios con el mismo contenido: un YAML por ficha, para revisarlo, y un JSON para la web.

| Lista | YAML | JSON del sitio |
|---|---|---|
| Lugares | `data/videos/<id>.yaml` | `site/videos.json` |
| Personas | `data/videos-people/<id>.yaml` | `site/videos-personas.json` |
| Pasajes | `data/videos-passages/<libro>.yaml` | `site/videos-pasajes.json` |

Son ficheros generados: no se editan a mano. Llevan 12 vídeos como mucho por lugar, persona o capítulo. Un lugar o una persona sin YAML no tiene vídeos en la lista; en el JSON puede salir con una lista vacía.

Cada vídeo lleva:

| YAML | JSON | Qué es |
|---|---|---|
| `docid` | `docid` | Identificador del vídeo en jw.org. |
| `title` | `titulo` | Título del vídeo según jw.org. |
| `url` | `url` | Página pública del vídeo en jw.org. |
| `published` | `publicado` | Día en que se publicó, `AAAA-MM-DD`. |

En lugares y personas, además:

| YAML | JSON | Qué es |
|---|---|---|
| `hits` | `menciones` | Veces que el vídeo nombra el lugar o a la persona. Dos como mínimo. |
| `terms` | `terminos` | Esas veces, repartidas por la forma del nombre: «Filipos», «filipenses». |

En los capítulos, además:

| YAML | JSON | Qué es |
|---|---|---|
| `matched_by` | `por` | Por qué está: el título cita el capítulo (`title`, `titulo`), se cita en el vídeo (`subtitles`, `subtitulos`) o las dos cosas. |
| `citations` | `citas` | Veces que se cita el capítulo en el vídeo. 0 si solo lo cita el título. |

`series` (`serie` en el JSON) es el vídeo de «Información sobre los libros de la Biblia» de ese libro.

## Qué comprueba el repositorio

[`scripts/video_lists.py`](../../scripts/video_lists.py) lee las tres listas, sin red, y falla si:

- un enlace no va a `https://www.jw.org/`;
- un vídeo lleva un campo de más o de menos, o un título de más de 40 palabras;
- un título nombra a la comunidad religiosa: el sitio solo nombra jw.org, y ese vídeo no entra en la lista;
- una fecha no existe, un capítulo no puede ser o un recuento no cuadra: menos de dos menciones, o un vídeo que está por sus subtítulos sin ninguna cita;
- la lista es de un lugar, una persona o un libro que no existe;
- el YAML y el JSON del sitio no dicen lo mismo.

## Qué no dicen las listas

- **Nombrar no es tratar.** Un vídeo de noticias puede nombrar Atenas o Roma sin hablar de la Biblia. El título y los recuentos ayudan a distinguirlo.
- **Los nombres de persona se repiten.** «Pablo» o «Esteban» también son personas de hoy que cuentan su experiencia. Las personas de la Biblia que comparten nombre, como Juan, solo se buscan con su apellido: «Juan el Bautista».
- **Las dos Antioquías.** Cuando el vídeo dice «Antioquía» sin más, se reparte por lo que se dice alrededor y puede fallar.
- **Un título puede llevar el nombre de quien presenta el vídeo.** Así es el título oficial en jw.org, y se copia tal cual. No añadimos nombres de personas de hoy.
- **No están todos.** Falta el vídeo que no tiene subtítulos en español, salvo en su capítulo si el título lo cita, y falta el lugar o la persona que aún no se ha buscado.
