# Veinte idiomas sin veinte veces el trabajo

Diseño del 22 de diciembre de 2026. Cambia de [ingles.md](ingles.md) dónde viven las traducciones, qué se traduce y la clave de las cadenas.

**Propuesta.** Los 20 idiomas reciben interfaz, nombres, fechas, citas y líneas escritas a partir de los datos: unas 9.500 palabras por idioma, más los nombres. Títulos y resúmenes llegan después. Las razones no se traducen: cada idioma enseña sus fuentes con enlace.

## 1. Los idiomas

Abrimos en cada idioma la lista de libros de la Biblia, un artículo de Perspicacia («Lidia»), el glosario bíblico y la lectura de esta semana. Los hablantes son de Ethnologue 2026 según [Wikipedia](https://en.wikipedia.org/wiki/List_of_languages_by_total_number_of_speakers).

Idioma | Millones | Escritura | Biblia
---|---|---|---
1. español | 561 | latina | estudio
2. inglés | 1.493 | latina | estudio
3. árabe | 335 | árabe | normal
4. hindi | 611 | devanagari | estudio
5. chino simplificado | 1.183 | china | estudio
6. ruso | 210 | cirílica | estudio
7. portugués | 269 | latina | estudio
8. francés | 334 | latina | estudio
9. indonesio | 255 | latina | estudio
10. alemán | 133 | latina | estudio
11. japonés | 126 | japonesa | estudio
12. tagalo | 87 | latina | estudio
13. tamil | 86 | tamil | estudio
14. vietnamita | 97 | latina | normal
15. telugu | 96 | telugu | normal
16. maratí | 99 | devanagari | normal
17. suajili | 95 | latina | normal
18. turco | 94 | latina | normal
19. urdu | 246 | árabe | normal
20. bengalí | 274 | bengalí | normal

- Los 20 tienen la lectura. Perspicacia falta en nueve: hindi, tamil y del vietnamita al bengalí. El glosario no aparece en árabe, urdu ni bengalí bajo el número de documento de los demás. En bengalí faltan Éxodo, Levítico y Números.
- Con más hablantes que el tamil quedan fuera pidgin nigeriano (sin Biblia en línea), hausa (27 libros), panyabí occidental (jw.org usa otra escritura) y árabe egipcio (cubierto por el estándar).
- Después va el coreano (82, con todo). Adelanta al bengalí si su Biblia sigue incompleta.
- Los puestos 2 a 6 prueban cada uno una dificultad: idioma de reserva, dirección, falta de Perspicacia, texto sin espacios, y declinaciones con varios plurales.

**El español sigue siendo el original.** Hay 617.716 palabras cotejadas con páginas en español. Pasar al inglés obligaría a cotejarlas otra vez. Cada idioma se escribe desde el español y se coteja con su propia página, nunca a través del inglés.

## 2. Qué hay que traducir

Clase | Palabras | Qué se hace
---|---|---
Fechas y términos de búsqueda | 18.017 | Los escribe el código
Historial de cambios | 30.863 | Queda en español, con enlace a GitHub
Nombres y títulos de fuentes | 44.317 | Se toman de jw.org
Frases que salen de los datos | 102.498 | Las sustituye una línea generada
Títulos | 16.154 | Se traducen
Resúmenes | 164.439 | Se traduce la mayoría
Razones con prosa | 147.494 | No se traducen
Notas, desambiguaciones, calendario y resto | 93.934 | Solo calendario y vocabulario (2.664)

La clase generada suma:

- 65.901 palabras de razones (6.815 de 12.871) que solo citan o repiten la relación.
- 29.409 palabras de 1.493 desambiguaciones. Un padre, un cargo o un lugar ya distingue a la persona de sus homónimos.
- 7.188 palabras de 525 resúmenes de personas.

Es una estimación: con plantillas literales salen menos. La línea generada usa etiquetas, sin género ni casos que acertar: «Padre: Nacor · Madre: Reumá · Gé 22:24».

### Los nombres

El número de documento de un artículo es el mismo en todos los idiomas. Tienen artículo con su mismo título en español 2.712 de 3.062 personas y 771 de 1.028 lugares. Existe también en inglés (2.709 y 770), francés (2.690 y 769), chino (2.699 y 768) y árabe (2.667 y 756). Citan un versículo 3.010 personas y 1.006 lugares.

**Manda el versículo, no el artículo.** De 86 nombres de 11 capítulos, la grafía de Perspicacia estaba en el versículo de la Biblia actual en 84 casos en árabe, 83 en chino y solo 40 en francés («Yiphtah» y «Jephté»). En español pasa igual («Qohat» y «Cohat»).

Sin Perspicacia, comparar consonantes en el versículo acertó 70 de 86 en hindi y 80 en suajili. Los fallos parecían aciertos («Amasías» salió «Moisés»): un modelo debe leer cada propuesta en su versículo.

Los versículos están en 466 capítulos. El ancla del versículo es la misma en árabe, hindi y suajili (`v44016014`). El nombre del libro en la dirección sale de la lista de libros de cada idioma.

### Los niveles

Nivel | Quien lee recibe | Palabras por idioma
---|---|---
1 | Interfaz, nombres, fechas, citas, relaciones y fuentes | 9.500 y los nombres
2 | Además, títulos y resúmenes | 158.000
3 (sin planificar) | Además, razones y notas | 237.000

- El nivel 2 excluye los resúmenes de 1.547 personas que no salen en sucesos ni viajes. De ellas, 1.188 tienen relaciones para su línea generada. Las demás enseñan nombre y versículo.
- El nivel 1 en 19 idiomas son 180.000 palabras. Con el nivel 2 en seis son 1,1 millones, frente a 11,7 si se traduce todo.

**Cuando falta un texto** sale la línea generada en el idioma de quien lee. Un botón aparte, «Explicación en español», abre el bloque entero, marcado con su idioma. Un suceso sin título enseña personas, lugar, fecha y pasaje. Ninguna frase mezcla idiomas.

## 3. Cómo se mantiene barato

**Dónde viven.** En `translations/<idioma>/`: `names.yaml`, `interface.yaml`, `glossary.yaml` y un fichero por tipo para títulos y resúmenes. Con 19 bloques en cada ficha, cada corrección chocaría con ellos. El diseño anterior temía que en ficheros aparte cambiaran las posiciones y no se viera el retraso. Ahora solo se traducen textos del primer nivel, y la huella enseña el retraso:

```yaml
filipos.summary:
  of: 3f9a1c07be42      # huella del texto español
  shape: 81d0e2aa94c1   # la misma, con las cifras en blanco
  text: ...
  names: {Филиппах: filipos}
  checked: {page: 1200003467, on: 2027-01-15}
  status: reviewed      # draft, reviewed o native
```

**La huella** se calcula sin tildes, puntuación ni mayúsculas, y con cada nombre propio cambiado por su id. Corregir una errata o la grafía española de un nombre no envejece nada.

**Cuando cambia el español:**

1. La compilación compara huellas y marca solo las traducciones de ese texto.
2. Si coincide `shape`, solo cambiaron cifras: el programa las cambia si cada una aparece una vez, y deja el texto para revisar.
3. En otro caso la traducción deja de mostrarse y sale la línea generada.

**Una versión nunca espera a un idioma.** Un texto atrasado da aviso, nunca fallo.

- En cada PR, sin modelos ni jw.org: huellas, glosario, cifras, nombres, marcadores, plurales y tabla de atrasos.
- Cada mes, desde el repositorio privado: traducir lo pendiente, revisarlo, comprobar una doceava parte de los nombres y abrir un PR por idioma, que se aprueba a mano.

**Una cadena nueva** entra en el catálogo español con clave fija, texto y nota de contexto. El encargo mensual, o uno a petición, la lleva a todos los idiomas. Mientras falte una, su panel entero sale en inglés, o en español si tampoco lo hay.

**El coste de una corrección.** En 37 cambios de datos desde el 5 de octubre se tocaron 22 resúmenes y 3 títulos, frente a 89 razones y 304 notas. Corregir una fecha, relación, coordenada, fuente o razón cuesta cero palabras. Reescribir un resumen de suceso (34 de media) cuesta unas 650 en 19 idiomas.

## 4. Cómo se evita una enseñanza equivocada

**Glosario por idioma.** Tiene los 66 libros, los nombres, las eras y unos 60 términos doctrinales, con sus alternativas prohibidas. La edición de estudio tiene un artículo por término, casi siempre con el mismo número. «Congregación» es 会众 en chino y मंडली en hindi, y «iglesia» queda prohibida. En las normales se lee el glosario de la Biblia. En árabe, urdu y bengalí cada término sale de versículos y artículos, y lo aprueba un hablante antes de abrir el idioma.

**Comprobaciones automáticas.** Si el español contiene un término, la traducción lleva su forma aprobada y ninguna prohibida. Cada nombre tiene una forma admitida. Cifras y citas coinciden.

**Segundo modelo.** Es de otro proveedor. Lee primero la traducción y la página de jw.org en ese idioma, sin ver el español. Escribe qué afirma cada frase y dónde lo dice la página. Después compara con el español. Un texto con una afirmación sin apoyo no se publica.

**Sin Perspicacia**, un resumen solo se traduce si el pasaje de esa Biblia apoya cada afirmación. Falta medir cuántos pasan.

**No copiar.** La regla de 8 palabras se aplica contra las páginas de ese idioma. En chino y japonés proponemos 16 caracteres, por calibrar.

**Solo se enlaza, nunca se traduce:** el texto bíblico, las notas de estudio, las explicaciones de profecías o doctrina y cualquier cita.

**Un hablante revisa** el glosario, la interfaz, las eras y 50 fichas al azar. Hasta entonces el pie dice «Traducción automática sin revisar». «Proponer una corrección» abre en GitHub un formulario con ficha, idioma, texto actual, texto propuesto y enlace a jw.org. La corrección aceptada queda como `native` y la máquina no la sustituye mientras no cambie el español.

## 5. El sitio

- **Elegir.** Un menú con cada idioma en su propio nombre. Mandan la dirección (`?lang=ar`), la elección guardada y el navegador. Si no, inglés. La vista del `#` es la misma en todos.
- **Derecha a izquierda** (árabe y urdu). `dir` en la página y propiedades CSS lógicas. Hoy hay unas 180 líneas físicas y ninguna lógica. El mapa y la línea de tiempo no se giran. Citas y fechas van en `<bdi>`.
- **Letras.** El espaciado (54 usos) rompe la escritura árabe y se apaga, igual que las mayúsculas (29). El urdu y las escrituras indias piden más altura de línea.
- **Plurales y fechas.** `Intl.PluralRules`, con todas las formas (seis en árabe). Las eras salen de jw.org en ese idioma. También las cifras: en árabe y bengalí usa las propias.
- **Buscar.** `norm` de [base.js](../../site/js/base.js) solo quita tildes latinas. Hay que quitar también las vocales árabes, unir las formas del álif y borrar los caracteres invisibles del hindi. En chino y japonés se busca por trozos. El nombre español sigue valiendo.
- **Fuentes.** Árabe, devanagari, bengalí, tamil y telugu pesan entre 15 y 50 KB cada una en Noto y se cargan solo en su idioma. Chino y japonés usan la letra del sistema.
- **Descarga.** Comprimidos, los datos sin textos ocupan unos 700 KB de los 1.800 actuales. Los nombres suman 41 KB, los títulos 52 y los resúmenes 349. Con el español en su propia capa, el nivel 1 baja unos 1.000 KB menos que hoy.
- **Sin conexión.** Se guarda solo el idioma elegido. Para `file://`, cada capa tiene su copia `.js`.
- **MCP.** Un argumento `lang`. Cada texto dice su idioma y si está revisado.

## 6. Los términos de jw.org

Los [términos de uso](https://www.jw.org/en/terms-of-use/) permiten descargar para uso personal no comercial y compartir enlaces. Prohíben publicar sus textos, distribuirlos en una aplicación, crear para distribuir herramientas que extraigan datos del sitio y acceder por métodos no previstos.

- Todo programa que lea jw.org vive en el repositorio privado, y su caché se borra. Aquí solo entran: un nombre por ficha, su enlace y nuestras palabras. Nunca un índice ni definiciones.
- Tenerlo en privado resuelve la distribución. Queda sin aclarar si leer cientos de páginas con un programa es un acceso previsto. Vamos a una petición por segundo y paramos si lo piden.

## 7. El plan

Paso | Qué da por sí solo | Tamaño por idioma | Prueba
---|---|---|---
1. Claves fijas y catálogo español | Textos del sitio revisables en un fichero | 1.200 cadenas, 6.800 palabras, 250 con huecos | Con un idioma inventado, lo que no cambia está sin envolver
2. Huellas y `translations/` | El inglés actual, sin bloques en las fichas | 3 fichas | Cambiar una palabra envejece una traducción. Una tilde, ninguna
3. Inglés, nivel 1 | Primer idioma completo | 9.500 palabras, unas 470 peticiones | Ninguna palabra española fuera de su bloque
4. Árabe e hindi | Derecha a izquierda y nombres sin Perspicacia | Igual | Capturas y búsqueda sin vocales
5. Chino y ruso | Sin espacios, plurales y casos | Igual | Capturas y plurales
6. Portugués, el séptimo, y los demás | Un idioma sin tocar código | Igual | El PR solo toca `translations/`, la tabla de idiomas y, si acaso, una fuente
7. Nivel 2: títulos, sucesos, lugares, viajes y personas | Relato en ese idioma | 158.000 palabras y hasta 3.400 páginas | Glosario, segundo modelo y copia

**El séptimo idioma es rutina** si el paso 6 cumple su prueba. El nivel 1 de los 19 son unas 8.900 peticiones, dos horas y media de descarga. El nivel 2 empieza en inglés, tras revisar el español.

**Lo que el código debe dejar de hacer ya:**

- Usar el texto español como clave de `BE.t` ([en.js](../../site/i18n/en.js)). Corregir una coma perdería 19 traducciones.
- Pegar trozos como `' · fecha estimada'` y escribir eras o `'es'` en el código (`fmtAnio`, `toLocaleString('es')`).
- Añadir bloques `en` a más fichas, y exigir la ficha entera como hace [languages.py](../../scripts/languages.py).
- Fundir listas por posición, y añadir CSS con `left` o `right` donde vale `inline-start`.
- Añadir prosa a las fechas, como «(tiempo narrativo: …)», que ya llevan 1.704.
- Publicar `translation_size.py --hreflang`, que lee jw.org: pasa al repositorio privado.

## 8. Tres intentos de romperlo

**Se corrige la fecha de un suceso.** Todos los idiomas escriben la fecha nueva. Solo 57 de 1.779 resúmenes y 3 títulos llevan un año, y ahí actúa el cambio de cifras. Falla el español: 483 resúmenes de personas llevan un año sin atar a ningún suceso. La compilación debe listar los textos enlazados que aún digan el año viejo.

**Una publicación nueva cambia el nombre de una persona.** Si solo cambia en español, las huellas no se mueven. Si cambia en otro idioma, se corrige `names.yaml` y falta la prosa. Un hueco `{cohat}` no sirve, porque el ruso declina los nombres. Por eso cada traducción anota la forma escrita y su id. Donde el nombre no varía, el programa lo sustituye. En los demás idiomas vuelven a la cola esos textos: 23 para Cohat, 412 para Pablo, 2 de mediana.

**Una función nueva trae 40 cadenas.** Son unas 225 palabras, 4.300 en 19 idiomas. Se publica ese día, y hasta el encargo el panel sale entero en inglés. Si salen funciones cada semana, ese encargo pasa a semanal.

## Lo que decide el dueño

1. Qué idiomas reciben el nivel 2 tras el inglés. Proponemos portugués y francés.
2. Si un idioma se abre sin hablante. Proponemos que sí en el nivel 1, con su aviso, salvo árabe, urdu y bengalí.
3. Si se pregunta a jw.org antes del cuarto idioma.
