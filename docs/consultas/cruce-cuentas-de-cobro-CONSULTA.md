# Consulta: cruce de cuentas de cobro en los retiros (para resolver por separado y comparar)

**Para quién:** un modelo que trabaja en este repositorio (Gemini o Codex). Otro modelo (Claude) resolvió la
misma consulta en `docs/consultas/cruce-cuentas-de-cobro-CLAUDE.md`. **No lo leas hasta terminar la tuya**:
Juan quiere enfoques independientes para comparar y quedarse con lo mejor de cada uno.

**Entregá tu respuesta en** `docs/consultas/cruce-cuentas-de-cobro-GEMINI.md` (o `-CODEX.md` si sos Codex),
con las secciones del final.
No apliques SQL en Supabase, no edites `renderer/generated/**` y no escribas código de producción todavía:
esto es diseño para decidir. No pongas datos reales de jugadores en el repo (es público): ejemplos inventados.

## Qué pide Juan (16-17/12, en sus palabras, resumido)

- Hoy las cuentas de cobro se validan **por el nombre del titular**. Si el jugador escribe el nombre mal o al
  revés, el sistema no lo detecta. **El sistema no prioriza el CBU/alias usado, prioriza el nombre.**
- Su idea desde el principio: con el alias/CBU, ver **si esa cuenta se usa en otro lado**, ver el nombre
  presentado y, en base a eso, si **otros usuarios usan la misma cuenta de cobro**.
- **Una cuenta a la que ya se le pagó un retiro antes ya se da por segura** (el nombre de esa cuenta queda
  confirmado).
- Se puede buscar también por **nombres parecidos**, sabiendo que puede dar falsos positivos.
- **Que no dispare búsquedas desproporcionadas al servidor por cada oficina**: NODO podría hacerlo cada vez
  que entra un retiro con datos nuevos.
- Con el cruce de nombres, identificar **billeteras de la misma persona usadas en otros usuarios**
  (Naranja X, Mercado Pago, etc.) y mostrarlo **con un cartel distinto** cada vez que se abre un retiro así.
- **Lo central:** darle al operador una manera de **resolver**, un flujo de trabajo. Poder **asentar** los
  datos, **cambiarlos**, y que **no se repitan instancias de lo mismo una vez revisado**, porque se está
  poniendo una **pausa en el flujo del retiro**. Los datos tienen que ser **claros** para que un operador
  "que no tenga todas las luces prendidas" pueda entender y resolver de manera lógica.
- Usar información de la web (herramientas reales de revisión) para diseñar ese modo de revisión.

## Decisiones de Juan (17/12) — mandan sobre todo lo demás

1. **Un usuario por persona, sin excepciones.** Nadie puede tener dos usuarios ni cobrar desde la cuenta de
   otro usuario (tampoco familiares). Motivo: hay oficinas cuyas billeteras no alcanzan a pagar todos los
   premios, así que hay que cortar las salidas de más. El caso que preocupa: con un mismo alias, una persona
   (o un operador) puede abrir 20 usuarios, cargar $1.000 en cada uno y retirar desde todos poniendo un nombre
   distinto cada vez. **La cuenta (alias/CBU) tiene que pesar más que el nombre.**
2. **Nunca un bloqueo absoluto.** Puede haber excepciones que nadie le contó a Juan, y si el jugador reclama
   el operador tiene que poder pagar igual, en cualquier instancia. Para pagar igual **escribe el motivo**; si
   sigue sin escribirlo, ese pago queda como **alerta máxima** (ignoró el cartel) para la encargada.
3. **El retiro cada 24 h es por persona**, no por usuario: segunda cuenta de la misma persona = misma regla.
   Hay que **explicárselo bien al jugador en la página** cuando le pasa (sin revelar otros usuarios: un cruce
   equivocado no puede mostrarle a alguien el usuario de otra persona; el jugador ve "cajero", nunca "oficina").
4. **Operación manual: avisa, nunca bloquea.** Es el acceso rápido para cuando algo falla. El problema real son
   las oficinas que trabajan **sólo por WhatsApp** (sus retiros no traen cuenta ni titular).
5. **Cualquier operador puede sumar datos** (cuenta, nombre que muestra la app, billetera, notas) para mejorar
   lo que se sabe de cada jugador. Y eso tiene que estar **en Jugadores (Usuarios)**: buscar un usuario y poder
   desplegar sus detalles y los de los usuarios unidos a él.
6. **Buscar por alias o CBU** desde Jugadores y desde Operaciones (historial): hoy no encuentra nada porque esos
   datos no se guardan de forma buscable.
7. **Guardar comprobantes de retiro** cuando el operador quiera, sobre todo de billeteras que no son Mercado
   Pago (buscar comprobantes en otras billeteras es muy pesado).

## Qué leer antes (en este orden)

1. `AGENTS.md` (reglas del repo) y `docs/FLUJOS.md` sección **RETIRO** (qué ve y decide el operador hoy).
2. `docs/BOTONES.md` (reglas de botones: nada de `prompt()`, nada técnico en pantalla) y `docs/CANALES.md`
   (cómo se agrega una consulta al servidor sin cargarlo).
3. Cómo cruza hoy: `renderer/core/retiros-y-lealtad.js` líneas 1-200 (`verificarRetiro24h`,
   `_retiro24hMismaPersona`, `nodoOtrasCuentasDeCobro`, `nodoOtrasCuentasHtml`) y dónde se muestra
   (`renderer/core/perfil-jugador.js` ~836, `renderer/portal/operation-execution.js` ~290).
4. La pausa que ya existe para una cuenta nueva: `renderer/portal/withdrawal-instrument.js` (~140-190,
   "Cuenta de cobro nueva · una sola vez") y en el servidor `servidor/retiro-instrumentos-portal.sql`,
   `servidor/retiro-cuenta-nueva-sin-dni.sql` (tabla `retiro_instrumentos`).
5. El modal de la Blacklist (`renderer/core/historial-unificado.js`, `mostrarBlacklist24h` y `_blMismaPersona`):
   desde el 16/12 agrupa "misma persona" por cuenta o titular, con parecidos marcados como duda.

## Datos medidos en producción (17/12, últimos 90 días, todas las oficinas)

- 30.640 retiros pagados. 22.642 vienen del Portal (traen cuenta y titular en las notas); **7.732 son
  manuales y no tienen la cuenta anotada**: hoy son invisibles para cualquier cruce.
- 4.216 cuentas de cobro distintas: 2.735 alias y 1.475 de 22 dígitos. Prefijos más usados de los de 22
  dígitos: `0000003…` 835 (Mercado Pago), `4530000…` 224, `3840200…` 67, `0000076…` 68, `1430001…` 28
  (no hay una tabla oficial a mano que confirme qué billetera es cada prefijo salvo Mercado Pago).
- **154 cuentas cobraron para 2 o más usuarios** (23 para 3 o más); 28 cuentas, en 2 o más oficinas.
- Dentro de una misma cuenta aparecen nombres escritos distinto: 172 pares. **34** son el mismo nombre en
  otro orden o sin tildes, **56** uno contiene al otro (falta un segundo nombre o apellido), **11** difieren en
  1 a 3 letras, **71** son nombres distintos (puede ser la cuenta de un familiar).
- Titulares (mismo nombre exacto) que cobran en 2 o más usuarios: 156; con las palabras en cualquier orden:
  164. **60 personas cobran en 2 o más usuarios y a 2 o más cuentas distintas** (el caso "misma persona,
  otra billetera"). 58 de esos nombres repetidos tienen sólo dos palabras (riesgo de homónimos).
- 476 usuarios cobraron a 2 o más cuentas; 69 a 3 o más.
- Costo de hoy: cada búsqueda de "segundas cuentas" (`nodoOtrasCuentasDeCobro`) recorre 60 días de
  `historial_ops` con `ilike` sobre las notas: **~1,5 s y ~245.000 páginas leídas por consulta**, y se hacen
  dos por retiro (cuenta y titular). Son ~340 retiros por día entre todas las oficinas.
- La tabla `retiro_instrumentos` (cuentas validadas por el operador) tiene **8 filas**: el sistema de
  cuentas validadas existe pero casi no se usa (sólo P1 lo tiene prendido).

## Lo que tenés que resolver

1. **Identidad:** qué cuenta como "misma persona" y con qué certeza (seguro / dudoso / no). Cómo se trata
   el alias y el CBU de una misma cuenta, los nombres al revés, con tildes, con un apellido de menos, con
   errores de tipeo, y los homónimos ("María González" puede ser dos personas).
2. **Qué ve el operador** en la ventana Aprobar del retiro: cada estado posible del cartel, con el texto
   exacto (castellano simple, nada técnico; el jugador ve "cajero", nunca "oficina"), qué botones hay, qué
   hace cada uno, **cuándo frena el pago y cuándo no**.
3. **Asentar, cambiar y no repetir:** dónde queda guardada cada decisión, cómo se corrige después, y la
   regla exacta para que **lo ya revisado no vuelva a frenar** (y qué pasa si aparece algo nuevo).
4. **Servidor:** tablas/funciones (con nombres), cómo se llenan (también lo histórico), qué consulta hace
   NODO por retiro y **cuánto cuesta** (que no recorra el historial en cada retiro). Vuelta atrás.
5. **Retiros manuales sin cuenta** (25 %): qué hacer.
6. **Regla de 24 h por persona:** cómo se integra con la blacklist actual (`nodo_beta_retiro_blacklist_v1`).
7. **Puesta en marcha:** en qué orden, por oficina, y cómo se prueba (ver `docs/PRUEBA_PORTAL_NODO.md`).
8. **Jugadores y Operaciones:** cómo se ve el detalle desplegable del usuario y de sus usuarios unidos, cómo
   se busca por alias/CBU (y por titular: ver `servidor/jugadores-buscar-por-titular.sql`, escrito y sin
   aplicar), y cómo un operador suma o corrige datos.
9. **Pagar igual:** el texto del motivo, dónde queda, cómo ve la encargada las "alertas máximas".
10. **Comprobantes de retiro:** dónde se guardan, cuánto pesan, cuánto tiempo se conservan y cuánto le cuesta
    al servidor (la base ya tuvo caídas por tope de gasto: ver `docs/CANALES.md`).
11. **Referencias reales** que usaste de la web (herramientas de revisión de fraude / resolución de
   identidades / duplicados), con enlace y qué tomaste de cada una.

## Formato de la respuesta (las mismas secciones que la otra, para comparar)

1. Resumen en 5 líneas.
2. Identidad y certeza (tabla de casos).
3. Pantallas: estados del cartel con textos y botones.
4. Asentar, cambiar, no repetir.
5. Servidor y costo.
6. Manuales, 24 h, puesta en marcha y pruebas.
7. Riesgos y falsos positivos.
8. Preguntas que Juan tiene que contestar (máximo 6, cada una con tu recomendación).
9. Referencias.
