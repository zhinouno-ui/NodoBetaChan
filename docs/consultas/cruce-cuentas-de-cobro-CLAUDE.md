# Cruce de cuentas de cobro · propuesta de Claude (17/12)

Respuesta a `docs/consultas/cruce-cuentas-de-cobro-CONSULTA.md`. Maqueta de todos los estados del cartel:
https://claude.ai/artifact/Vnigfd7u6sKx8dZfz1PkZk

## 1. Resumen

- **La cuenta manda, el nombre ayuda.** Una cuenta a la que ya se le pagó un retiro queda con su nombre
  confirmado; después, si el jugador escribe ese nombre al revés o mal, es la misma cuenta y no se avisa nada.
- Sólo frena el pago lo que nadie revisó todavía: **cuenta de otro usuario**, **mismo titular en otro
  usuario** y **se parece (NODO no está seguro)**. Cada caso se resuelve con un clic y no se vuelve a preguntar.
- Una tabla chica en el servidor (cuentas, quién cobró a cada una, decisiones) reemplaza las búsquedas de hoy
  sobre 60 días de historial: de ~1,5 s y ~245.000 páginas por consulta a una búsqueda por índice.
- Los retiros manuales (25 %) tienen que anotar la cuenta, si no, quedan fuera de todo cruce.
- Lo decidido ("misma persona") hace que la regla de 24 h cuente a esos usuarios juntos.

## 2. Identidad y certeza

| Caso | Ejemplo (inventado) | Certeza | Qué hace NODO |
|---|---|---|---|
| Misma cuenta, mismo usuario | pepe01 vuelve a cobrar a `nombre.ficticio.mp` | segura | Cuenta conocida: no frena |
| Misma cuenta, nombre escrito distinto | «perez juan» en vez de «Juan Pérez» | segura (manda la cuenta) | Lo dice en una línea; no frena |
| Misma cuenta, otro usuario | pepe02 ya cobró a esa cuenta | segura | Frena: "¿Es la misma persona?" |
| Otra cuenta, mismo nombre completo (3+ palabras, cualquier orden, sin tildes) | Juan Carlos Pérez en juanpe77 | casi segura | Frena: "Cobra también en otro usuario" |
| Otra cuenta, mismo nombre de 2 palabras | María González | dudosa (homónimos) | Frena como "se parece" |
| Otra cuenta, nombre que contiene al otro o 1-2 letras distintas | Lucía Gómez Fernández / Lucia Gomez | dudosa | Frena como "se parece", con la diferencia marcada |
| Alias y CBU de la misma cuenta | `juan.mp` y `0000003…` | no se puede saber sin la app | Se unen cuando el cajero anota los dos en la cuenta nueva (opcional) o por el nombre |

Normalización del nombre: minúsculas, sin tildes ni ñ, sólo letras, palabras ordenadas, sin "de/del/la/las/los".
Parecido = todas las palabras de uno están en el otro (al menos 2), o el nombre ordenado difiere en 1-2 letras
(con 8 letras o más). Es lo que ya usa la Blacklist desde el 16/12 (`_blMismoTitular`).

Datos que lo sostienen (90 días): de 172 pares de nombres distintos sobre una misma cuenta, 101 son la misma
persona escrita distinto (34 orden/tildes, 56 un nombre de más o de menos, 11 tipeo). Por eso el nombre solo
no sirve para validar y la cuenta sí.

## 3. Pantallas (ver la maqueta)

Bloque **"Cuenta de cobro"** arriba de todo en la ventana Aprobar del retiro, con 6 estados:

1. **Cuenta conocida** (verde, no frena): "Cobró 7 veces a esta cuenta. A nombre de Juan Pérez · Mercado
   Pago." Si escribió el nombre distinto: "Escribió «perez juan». Es la misma cuenta: vale el nombre guardado."
2. **Cuenta nueva** (azul, frena una sola vez; es la pausa que ya existe, ampliada): "Primera vez que cobra a
   esta cuenta. Buscala en Mercado Pago o el banco y fijate a nombre de quién está." Campo "Nombre que muestra
   la app" (viene con lo que escribió el jugador; el cajero lo corrige si hace falta) y la billetera (Mercado
   Pago / Naranja X / Ualá / Banco / Otra; NODO marca la que adivina por el número). Botones: **"Está a
   nombre del jugador · seguir"** y **"Es de otra persona"** (rechaza sin descontar fichas, con el texto ya escrito).
3. **Cuenta de otro usuario** (rojo, frena): "pepe02 (P4) cobró 3 veces a esta misma cuenta. Último: ayer
   22:14." Si fue hace menos de 24 h, el aviso de 24 h va adentro. Pregunta **"¿Es la misma persona?"**:
   **"Sí, es la misma persona"** (cuenta junto para las 24 h), **"Rechazar: la cuenta es de otro jugador"**, y
   abajo **"Pagar igual"** (pide el motivo; sin motivo queda alerta máxima). Ver punto 8.
4. **Mismo titular, otra billetera** (violeta, frena): "Juan Pérez cobra también en otro usuario:
   juanpe77 (P4) · Naranja X …0981 · 2 veces." **"Sí, la misma"** / **"No, son distintas"**.
5. **Se parece · NODO no está seguro** (naranja, frena): los dos nombres lado a lado con la diferencia
   marcada. **"Sí, la misma"** / **"No, son distintas"**.
6. **Ya revisado** (gris, no frena): "Revisado: es la misma persona que pepe02. Lo decidió Carla el 12/12 a
   las 15:40." Botón **"Cambiar"**.

Si el servidor no contesta en 3 s: "No pude revisar la cuenta ahora. Podés seguir." Nunca traba por una falla
(misma regla que hoy en `_retiro24hPersonaConTope`).

**Aprobar** queda deshabilitado con el texto "Aprobar · primero respondé arriba" mientras haya un caso 3, 4 o
5 sin responder. Un caso con varios usuarios se responde de a uno (una fila por usuario, cada una con sus dos
botones), nunca un "sí a todo".

Fuera del retiro: en **Jugadores → perfil** una sección "Cuentas de cobro y personas" con las cuentas del
jugador, sus nombres, los usuarios unidos y cada decisión con quién y cuándo, para corregir con calma. Y en la
**Blacklist** el bloque "La misma persona desde varios usuarios" usa las mismas decisiones (lo que se marcó
"distintas" deja de aparecer ahí).

## 4. Asentar, cambiar, no repetir

- **Asentar la cuenta:** al confirmar una cuenta nueva se guarda `nombre confirmado` + `billetera` +
  `quién y cuándo`. Un retiro ya pagado a una cuenta la deja confirmada con el nombre de ese retiro (lo
  histórico entra así de una vez).
- **Asentar una persona:** cada respuesta guarda un renglón `usuario A ↔ usuario B · cómo se encontró
  (cuenta / nombre / parecido) · decisión (misma persona / distintas / familiares) · quién · cuándo`.
- **No repetir:** antes de mostrar un caso, NODO mira si ese par ya tiene decisión. Si la tiene, muestra el
  estado 6 y no frena. Sólo pregunta por lo **nuevo**: un usuario que no estaba, o una cuenta nueva.
- **Cambiar:** "Cambiar" en el estado 6 o en el perfil abre las mismas opciones. La decisión vieja no se borra:
  queda tapada por la nueva (historial). Corregir el nombre confirmado de una cuenta también queda con nombre y
  hora.
- **Agrupar:** si pepe01, pepe02 y pepe03 ya son "misma persona" entre sí, se muestran como una sola persona;
  un cuarto usuario se pregunta una vez contra el grupo, no contra cada uno.

## 5. Servidor y costo

Tablas (nombres de trabajo):
- `cobro_cuentas`: `cuenta` (alias o número normalizado, clave), `tipo` (alias / 22 dígitos), `billetera`,
  `nombre_confirmado`, `nombre_clave` (normalizado y ordenado), `confirmado_por`, `confirmado_at`, `primera`,
  `ultima`, `veces`. Índice por `nombre_clave` y trigramas sobre `nombre_clave` (para "se parece").
- `cobro_usos`: `cuenta`, `usuario`, `pc_codigo`, `veces`, `primera`, `ultima`, `nombres_escritos`.
- `cobro_decisiones`: `usuario_a`, `usuario_b` (ordenados), `via`, `decision`, `nota`, `operador`,
  `pc_codigo`, `created_at`, `reemplaza_id`.

Cómo se llenan: una sola pasada sobre el historial de retiros pagados (el 16/12 una pasada igual sobre
513.000 filas tardó ~10 s) y, de ahí en más, un disparador al guardar cada retiro pagado (mismo patrón que
`servidor/jugadores-buscar-por-titular.sql`: nunca frena el guardado).

Funciones:
- `nodo_cobro_cruce_v1(pc, usuario, cuenta, titular)`: devuelve el estado del bloque (cuenta conocida o nueva,
  y la lista de casos con su decisión si la hay). Busca la cuenta por clave, los usos de esa cuenta, las
  cuentas del mismo `nombre_clave` y hasta 10 parecidos por trigramas sobre `cobro_cuentas` (unas miles de
  filas, no el historial). Una llamada por retiro abierto, guardada en memoria mientras la ventana siga
  abierta: milisegundos.
- `nodo_cobro_cuenta_confirmar_v1(...)`, `nodo_cobro_decidir_v1(...)`: escriben con nombre del operador.
- Todas con la clave de la oficina, como `panel_crm_vinculos_listar`.

Con esto `nodoOtrasCuentasDeCobro` y `_retiro24hMismaPersona` dejan de recorrer `historial_ops` con `ilike`
(hoy: ~1,5 s y ~245.000 páginas por consulta, dos por retiro, ~340 retiros por día).

Vuelta atrás: apagar el canal por oficina (NODO vuelve al chequeo de hoy) y un archivo
`*-vuelta-atras.sql` que saca disparador y funciones sin tocar el historial.

## 6. Manuales, 24 h, puesta en marcha, pruebas

- **Manuales (7.732 en 90 días, sin cuenta):** el retiro manual pide alias/CBU y titular, como el del
  Portal. Sin eso no hay cruce posible.
- **24 h por persona:** "misma persona" (decidido, o cuenta compartida) hace que `verificarRetiro24h` mire a
  todos esos usuarios juntos. Después, llevarlo a `nodo_beta_retiro_blacklist_v1` para que el Portal también lo
  frene.
- **Arreglado hoy (17/12):** la ventana Aprobar del Portal llamaba a la revisión de 24 h **sin la cuenta de
  ese retiro** (`operation-execution.js` ~290), así que una cuenta que ya había cobrado para otro usuario pasaba
  si este nunca la había usado. Ahora la pasa.
- **Orden:** (1) tablas y relleno histórico, sin pantalla; (2) bloque en Aprobar sólo informativo una semana
  en P4, midiendo cuántos casos por día aparecerían; (3) prender la pausa en P4; (4) resto de oficinas.
- **Pruebas:** unitarias de la normalización y el parecido (casos de la tabla del punto 2), PGlite del
  contrato SQL, y recorrido real según `docs/PRUEBA_PORTAL_NODO.md` con usuarios de prueba (xprueba).

## 7. Riesgos y falsos positivos

- Homónimos de dos palabras: por eso nunca se dan por seguros; siempre pregunta.
- Familias que comparten cuenta: no se permite (punto 8); si reclaman, "Pagar igual" con motivo.
- Un "sí" equivocado une dos personas: "Cambiar" lo corrige y queda el historial.
- Cansancio del operador: sólo frena lo no revisado; en el primer arranque habrá muchos casos viejos. Se pueden
  resolver de una vez desde el perfil o la Blacklist antes de prender la pausa.
- Prefijos de billetera: sólo Mercado Pago (`0000003…`) está confirmado por fuentes; el resto lo confirma
  el cajero una vez por cuenta.

## 8. Decisiones de Juan (17/12) y qué cambian

1. **Un usuario por persona, sin excepciones (tampoco familiares).** Se saca "Son familiares". La cuenta pesa
   más que el nombre: un mismo alias en 20 usuarios con 20 nombres distintos es un solo caso rojo.
2. **Nunca bloqueo absoluto.** En los estados 3, 4 y 5 se suma **"Pagar igual"**, que pide el motivo con
   `nodoPedirTexto`. Con motivo: queda anotado con el pago. Sin motivo: paga igual y queda **alerta máxima**
   para la encargada (lista propia en el admin y en la Blacklist).
3. **24 h por persona:** "misma persona" (cuenta compartida o decidido) cuenta junto. En el Portal, texto para
   el jugador sin nombrar otros usuarios: "Ya se pagó un retiro a esta misma cuenta (o a tu nombre) en las
   últimas 24 horas. Podés volver a pedir mañana a las HH:MM." Hoy el texto de rechazo nombra al otro usuario
   (`_retiro24hResultadoPersona`): hay que sacarlo.
4. **Manual: avisa, no bloquea.** El retiro manual pide alias/CBU y titular pero deja seguir sin ellos, con
   aviso. Las oficinas sólo de WhatsApp necesitan ese campo para entrar al cruce.
5. **Cualquier operador suma datos**, y todo se ve en **Jugadores**: al buscar un usuario, un desplegable con
   sus cuentas, nombres, billeteras, comprobantes y los usuarios unidos (cada uno también desplegable).
6. **Buscar por alias/CBU** en Jugadores y en Operaciones: sale de la misma tabla de cuentas. El buscador por
   titular ya escrito (`servidor/jugadores-buscar-por-titular.sql`, sin aplicar) es la base: se le suma la cuenta.
7. **Comprobantes de retiro opcionales** (sobre todo billeteras que no son Mercado Pago): imagen achicada en
   el almacenamiento de Supabase, unida al retiro, con plazo de borrado, medida antes por costo (`docs/CANALES.md`).

## 9. Referencias

- Persona Graph: separa enlaces "duros" (cuenta bancaria, tarjeta) de "blandos" (dispositivo), y con 3 o
  más cuentas compartiendo un dato es improbable que todas sean de gente distinta; los casos van a una cola de
  revisión. https://help.withpersona.com/articles/3f4U7X7lojUsDiEB2dco9h/ ·
  https://withpersona.com/blog/capture-more-fraud-less-effort-link-analysis-persona-graph
- Microsoft Dynamics 365 Fraud Protection: decisión en bloque sobre casos enlazados desde el análisis de
  vínculos. https://learn.microsoft.com/en-us/dynamics365/fraud-protection/case-management-overview
- Resolución de identidades con revisión humana: tres salidas (seguro / posible / sin vínculo), la decisión
  del revisor queda guardada y se reutiliza, y se agrupa antes de revisar en vez de ir par por par.
  https://arxiv.org/pdf/2102.08273 · https://www.dataiku.com/blog/accelerating-entity-resolution
- Supresión después de revisar, con el riesgo de que algo "aprobado" no se vuelva a mirar: por eso aquí se
  suprime el par revisado, no al usuario entero, y lo nuevo se vuelve a preguntar.
  https://sulagnasasmal.github.io/fraudshield-docs/false-positives.html
- Prefijo de Mercado Pago `0000003`: https://hacecuentas.com/calculadora-validar-cbu-cvu-identificar-banco
