# Veinte idiomas sin veinte veces el trabajo

Diseño del 22 de diciembre de 2026, revisado ese día. Cambia de [ingles.md](ingles.md) dónde viven las traducciones, qué se traduce y la clave de las cadenas.

**Propuesta.** Los 20 idiomas reciben interfaz, nombres, fechas, citas y líneas escritas con los datos: unas 9.500 palabras cada uno, más los nombres. Títulos y resúmenes llegan después. Las razones no se traducen: cada idioma enseña sus fuentes con enlace.

## 1. Los idiomas

Abrimos en cada uno la lista de libros de la Biblia, un artículo de Perspicacia («Lidia»), el glosario bíblico y la lectura de esta semana. El número delante es el orden y el de detrás, los millones de hablantes (Ethnologue 2026, según [Wikipedia](https://en.wikipedia.org/wiki/List_of_languages_by_total_number_of_speakers)).

En jw.org | Idiomas
---|---
Biblia de estudio y Perspicacia | 1 español 561, 2 inglés 1.493, 5 chino simplificado 1.183, 6 ruso 210, 7 portugués 269, 8 francés 334, 9 indonesio 255, 10 alemán 133, 11 japonés 126, 12 tagalo 87
Biblia normal y Perspicacia | 3 árabe 335
Biblia de estudio | 4 hindi 611, 13 tamil 86
Biblia normal | 14 vietnamita 97, 15 telugu 96, 16 maratí 99, 17 suajili 95, 18 turco 94, 19 urdu 246, 20 bengalí 274

- Los 20 tienen la lectura semanal. El glosario no aparece en árabe, urdu ni bengalí bajo el número de documento de los demás. En bengalí faltan Éxodo, Levítico y Números.
- Con más hablantes que el tamil quedan fuera pidgin nigeriano (sin Biblia en línea), hausa (27 libros), panyabí occidental (jw.org usa otra escritura) y árabe egipcio (cubierto por el estándar). Después va el coreano (82, con todo), que adelanta al bengalí si su Biblia sigue incompleta.
- Los puestos 2 a 6 prueban cada uno una dificultad: idioma de reserva, derecha a izquierda, falta de Perspicacia, texto sin espacios, y declinaciones con varios plurales.

**El español sigue siendo el original.** Sus 617.716 palabras están cotejadas en español. Cada idioma se escribe desde él y se coteja con su propia página, nunca a través del inglés.

## 2. Qué hay que traducir

Clase | Palabras | Qué se hace
---|---|---
Fechas y términos de búsqueda | 18.017 | Los escribe el código
Historial de cambios | 30.863 | Queda en español, en GitHub
Nombres y títulos de fuentes | 44.317 | Se toman de jw.org
Candidatas a línea generada | 102.498 | Ver abajo
Títulos | 16.154 | Se traducen
Resúmenes | 164.439 | Se traduce la mayoría
Razones con prosa | 147.494 | No se traducen
Notas, calendario y resto | 93.934 | Solo calendario y vocabulario (2.664)

**Las candidatas** siguen esta regla. Entran razones y resúmenes de personas si, sin citas, nombres, parentescos, cargos ni palabras vacías, les quedan dos palabras o menos (6.815 y 525). Entran también 1.493 desambiguaciones de personas con una relación que ningún homónimo tiene.

El mínimo estricto son 45.195 palabras: 3.068 razones que solo citan o repiten su propia relación (19.233) y 1.333 desambiguaciones con relaciones verificadas, sin deducir, y combinación única (25.962). El nivel 2 no depende de esta cifra.

**La línea generada** usa etiquetas, sin género ni casos que acertar: «Padre: Nacor · Gé 22:24».

- Omite las relaciones pendientes (34 de 5.158) y las que la ficha niega. Los datos no marcan aún estas últimas: `not_claimed` es prosa.
- Las deducidas (848) y las que llevan `certainty` dicen su grado: «Padre (deducido)».
- Distingue a un homónimo solo si la combinación visible es única en ese idioma. Si no, añade un versículo. Los dos Binuí tienen el mismo padre.

### Los nombres

El número de documento de Perspicacia propone la página. Después se comprueban idioma, obra y acepción. Tienen artículo con su título exacto en español 2.712 de 3.062 personas y 771 de 1.028 lugares. De esos artículos, el 98 % o más existe en inglés, francés, chino y árabe.

**La grafía la decide el versículo.** De 86 nombres, la de Perspicacia estaba en la Biblia actual en 84 casos en árabe, 83 en chino y solo 40 en francés («Yiphtah» y «Jephté»). Sin Perspicacia, comparar consonantes acertó 70 en hindi y 80 en suajili, así que un modelo lee cada propuesta en su versículo.

Los versículos están en 466 capítulos. Las anclas se construyen por separado: `v44016014` en jw.org y `v44-16-14-1` en wol.jw.org. La dirección del libro sale de la lista de cada idioma.

### Los niveles

Nivel | Quien lee recibe | Palabras por idioma
---|---|---
1 | Interfaz, nombres, fechas, citas, relaciones y fuentes | 9.500 y los nombres
2 | Además, títulos y resúmenes | 157.000
3 (sin planificar) | Además, razones y notas | 237.000

El nivel 2 excluye los resúmenes de 1.593 personas que no salen en sucesos ni viajes. De ellas, 1.231 tienen relaciones. Las demás enseñan nombre y versículo. El nivel 1 en 19 idiomas, con el 2 en tres, son 650.000 palabras. Traducirlo todo serían 11,7 millones.

### Cuando falta un texto

- Cada mensaje y cada bloque salen enteros en un solo idioma, con sus datos dentro. Nunca se cambia una palabra suelta ni un panel entero.
- Un mensaje sin traducir sale en inglés o, si falta, en español. Una ficha sin prosa enseña la línea generada y un botón, «Explicación en español».
- El bloque lleva `lang`, `dir` y un aviso visible.
- Con pocos datos no hay línea: «Se empieza la Septuaginta», sin personas, lugares ni pasajes, enseña su nombre y el bloque español.
- Para leer sin conexión se guardan el idioma elegido y los mensajes de reserva. Un bloque español que no se guardó dice que necesita conexión.

## 3. Cómo se mantiene barato

Las traducciones viven en `translations/<idioma>/`, fuera de las fichas: `names.yaml`, `interface.yaml`, `glossary.yaml` y un fichero por tipo. Solo se traducen textos del primer nivel, así que ninguna posición de lista puede moverse.

```yaml
filipos.summary:
  of: 3f9a1c07be42       # huella exacta del español
  near: 81d0e2aa94c1     # huella tolerante, solo ordena la cola
  text: ...
  names: [{form: Филиппах, type: place, id: filipos}]
  sources: {it-filipos: a91c, hch-16: 07fe}
  terms: {congregation: 3}
  status: reviewed       # draft, reviewed o native
```

- **La huella exacta decide qué está vigente.** Conserva tildes, puntuación, mayúsculas y cifras. Solo iguala Unicode y espacios: «No resucitó» y «No, resucitó» son textos distintos.
- **La tolerante solo ordena la cola.** Los retoques pequeños van primero.
- **Las cifras de la prosa nunca se cambian solas.** Solo se actualizan los campos con estructura.
- **Cambiar una fuente o un término devuelve a la cola** los textos que los usan, aunque su español siga igual. Una fuente cambia si lo hacen su obra, su dirección o, en el repaso mensual, su página.
- **Cada nombre lleva tipo e id,** porque 44 ids son a la vez persona y lugar.
- Un texto no vigente deja de verse, aunque solo cambie una coma, y sale la línea generada hasta el lote siguiente.

**Una versión nunca espera a un idioma.** El retraso da aviso, nunca fallo.

- En cada PR, sin modelos ni jw.org: huellas, glosario, nombres, marcadores, plurales y tabla de atrasos.
- Cada mes, desde el repositorio privado: traducir y revisar la cola, y un PR por idioma. El lote dice su commit de partida y se valida otra vez contra `main` antes de fusionar. Lo que ya no está vigente vuelve a la cola, las claves borradas se descartan y una corrección `native` gana siempre al lote. Si cambia su español, el lote parte de ella.

**Lo que cuesta corregir.** Entre el 13 y el 29 de octubre, 70 commits cambiaron fichas. Quitados 24 que añadían libros, quedan 46 correcciones:

- 34 cuestan cero palabras. La media es de 11 por idioma con nivel 2 (33 en los tres previstos), y la mayor, 75.
- 97 fichas cambiaron solo de fuentes: se releen 4.048 palabras, sin traducir.
- De los 109 textos cambiados en los 70 commits, ninguno cambió solo en tildes, puntuación o cifras. La huella exacta no habría costado nada más.

## 4. Cómo se evita una enseñanza equivocada

**Glosario.** Cada idioma tiene los 66 libros, los nombres, las eras y unos 60 términos doctrinales, con formas admitidas según el contexto y formas prohibidas. Salen de los artículos del glosario bíblico: «congregación» es 会众 en chino y मंडली en hindi, nunca «iglesia». En árabe, urdu y bengalí salen de versículos y los aprueba un hablante.

**Segundo modelo.** Es de otro proveedor y lee primero la traducción y la página de jw.org en ese idioma, sin el español. Apunta dónde apoya la página cada afirmación. Después compara con el español quién hace qué, las negaciones, las cantidades y el grado de certeza. Si queda una duda, el texto no se publica y sale la línea generada. No espera a nadie ni frena una versión.

**Sin Perspicacia,** un resumen solo se traduce si el pasaje apoya cada afirmación. Falta medir cuántos pasan.

**Palabras propias.** Los títulos oficiales se escriben como en jw.org, porque nombran la fuente enlazada. Todo lo demás va con nuestras palabras y pasa la regla de 8 contra las páginas de ese idioma. En chino y japonés serán unos 16 caracteres, por calibrar.

**Solo se enlazan** el texto bíblico, las notas de estudio, las explicaciones doctrinales y las citas.

**Un hablante revisa** glosario, interfaz, eras y 50 fichas al azar. Hasta entonces el pie dice «Traducción automática sin revisar». «Proponer una corrección» abre en GitHub un formulario con ficha, idioma, texto propuesto y enlace a jw.org.

## 5. El sitio

- **Elegir.** Mandan la dirección (`?lang=ar`), la elección guardada y el navegador. Si no, inglés. La vista del `#` es la misma en todos.
- **Derecha a izquierda.** CSS lógico: hoy hay unas 180 líneas físicas. El mapa y la línea de tiempo no se giran. Las citas van en `<bdi>`.
- **Letras.** En árabe se apaga el espaciado. El urdu y las escrituras indias piden más altura. Sus fuentes pesan 15 a 50 KB y se cargan solo en su idioma. Chino y japonés usan la del sistema. El ruso y el vietnamita piden su parte de las actuales.
- **Plurales, eras y cifras.** `Intl.PluralRules`, y las eras y cifras que usa jw.org en ese idioma.
- **Buscar.** Entiende las cifras y abreviaturas locales de las citas, que [base.js](../../site/js/base.js) solo lee en letras latinas. Ignora las vocales árabes y encuentra una sola letra china. Al quitar marcas cambian las posiciones: el subrayado de [buscar.js](../../site/js/buscar.js) necesita la correspondencia con el texto original.
- **Descarga.** Comprimidos, los datos sin textos ocupan 700 KB de los 1.800 actuales. Con el español en su capa, el nivel 1 baja unos 1.000 KB menos. Para `file://`, cada capa tiene su copia `.js`.
- **MCP.** Un argumento `lang`. Cada texto dice su idioma y si está revisado.

## 6. Los términos de jw.org

Los [términos de uso](https://www.jw.org/en/terms-of-use/) permiten descargar para uso personal no comercial y compartir enlaces. Prohíben publicar sus textos, distribuirlos en una aplicación, crear para distribuir herramientas que extraigan sus datos y acceder por métodos no previstos.

Todo programa que lea jw.org vive en el repositorio privado, va a una petición por segundo y borra su caché. Aquí solo entran nombres, enlaces y nuestras palabras. Queda sin aclarar si leer cientos de páginas así es un acceso previsto.

## 7. El plan

Paso | Resultado | Tamaño por idioma | Prueba
---|---|---|---
1.&nbsp;Mensajes | Textos del sitio en un catálogo español | 1.200 mensajes, 6.800 palabras | Idioma ficticio alargado y otro de derecha a izquierda
2.&nbsp;Huellas | El inglés actual fuera de las fichas | 3 fichas | Una coma envejece su traducción y ninguna otra
3.&nbsp;Inglés, nivel 1 | Primer idioma | 9.500 palabras, 470 peticiones | Todo español lleva `lang` y aviso
4.&nbsp;Árabe e hindi | Dirección, y nombres sin Perspicacia | Igual | Capturas y búsqueda
5.&nbsp;Chino y ruso | Sin espacios, plurales y casos | Igual | Capturas y plurales
6.&nbsp;Portugués y los demás | Un idioma sin tocar código | Igual | El PR solo toca `translations/`, la tabla de idiomas y una fuente
7.&nbsp;Nivel 2 | Títulos y resúmenes | 157.000 palabras, hasta 3.400 páginas | Las del apartado 4

**Contrato del paso 1.** Cada mensaje tiene clave fija, contexto, argumentos con tipo, plurales y marcado permitido. Cubre HTML, JavaScript, etiquetas accesibles, errores, estados vacíos y páginas secundarias. El español no cambia y las tres fichas inglesas siguen funcionando.

**El séptimo idioma es rutina** si el paso 6 cumple su prueba. El nivel 1 de los 19 son unas 8.900 peticiones, dos horas y media.

**El código debe dejar ya de:**

- Usar el texto español como clave de `BE.t` y pegar trozos como `' · fecha estimada'`.
- Escribir eras o `'es'` en el código (`fmtAnio`, `toLocaleString('es')`).
- Añadir bloques `en` a más fichas, y fundir listas por posición.
- Añadir CSS con `left` o `right` donde vale `inline-start`.
- Añadir prosa a las fechas («tiempo narrativo: …»).
- Publicar `translation_size.py --hreflang`, que lee jw.org.

## 8. Tres intentos de romperlo

**Se corrige la fecha de un suceso.** Todos los idiomas escriben la fecha nueva. En la prosa, 10 resúmenes y 1 título de sucesos llevan un año, y unos 490 resúmenes de personas (424 con su era). Nada los ata al suceso: la compilación debe listar los textos enlazados que aún digan el año viejo. Quien corrige cambia el español, y su traducción vuelve a la cola.

**Una publicación nueva cambia un nombre.** Se corrige `names.yaml` y cambian solos títulos de ficha, relaciones y mapa. La prosa que lo lleva vuelve a la cola: 23 textos para Cohat, 412 para Pablo, 2 de mediana. No hay sustitución automática, porque el ruso declina los nombres.

**Una función nueva trae 40 mensajes.** Son unas 225 palabras, 4.300 en 19 idiomas. Se publica ese día. Hasta el lote, esos mensajes salen enteros en inglés con su aviso, y el resto del panel no cambia.

## 9. Decidido

1. Tras el inglés, reciben el nivel 2 portugués y francés.
2. Un idioma puede abrirse en el nivel 1 sin hablante, con aviso visible, salvo árabe, urdu y bengalí.
3. Sigue abierta la pregunta a jw.org sobre la lectura con programas. Se hace antes del cuarto idioma.
