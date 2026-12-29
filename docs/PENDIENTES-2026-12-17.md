# Pendientes al 17/12

## Hecho ese día (se subió el 29/12)
- Transferir entre billeteras lee todas las cuentas de Chunior (EYF "F Error"), y el cotejo busca ahí la de
  error si NODO no la tiene: `chunior-verificacion-y-registro.js`, `chunior-recuperacion-y-transferencias.js`,
  `conciliacion.js`.
- Cambio de turno (06, 14, 22): el cotejo y la pasada por Chunior no entran entre un minuto antes y dos
  después; "Recargar" lo programa solo: `cotejo-cargas.js`, `cotejo-chunior.js`.
- AdminOnline: la búsqueda espera a que el saldo del jugador quede quieto antes de darlo (era el "sin
  fichas" de la primera búsqueda): `agent-preload-adminonline.js`.
- Blacklist: propia oficina, buscador, turno, "la misma persona desde varios usuarios":
  `historial-unificado.js`.
- Aprobar del Portal pasa la cuenta del retiro a la revisión de 24 h: `renderer/portal/operation-execution.js`.
- Prueba ajustada: `tests/cartel-de-version-y-lectura-de-fichas.test.cjs`.
- **Cruce de cuentas de cobro (17/12, servidor ya aplicado):** pausa "Revisá la cuenta de cobro antes de
  pagar" en Aprobar (`renderer/portal/cobro-cruce.js`, enganchada en `operation-execution.js`); 24 h por
  persona desde el servidor y mensaje al jugador sin nombrar al otro usuario (`retiros-y-lealtad.js`);
  "🏦 Cuentas de cobro y otros usuarios" en el perfil (`perfil-jugador.js`); motivo "🏦 cuenta" en el buscador
  (`jugadores-crm.js`). Pruebas: `tests/cobro-cruce.test.cjs`, `tests/retiro-24h-misma-persona.test.cjs`.

## Ya en el servidor (17/12)
- `servidor/cobro-cruce.sql` + `servidor/jugadores-buscar-por-titular.sql` (con búsqueda por alias/CBU/CVU),
  aplicados juntos. Vuelta atrás: `cobro-cruce-vuelta-atras.sql` y `jugadores-buscar-por-titular-vuelta-atras.sql`.
  Medido: 45 mil retiros cargados; la consulta del retiro + la del perfil, 55 ms en promedio (antes ~1,5 s
  cada búsqueda por notas, dos por retiro). Buscar un titular con las palabras al revés: 15 de 15.

## Esperando a Juan
- **Fichas del agente en AdminOnline:** ya salen de la última fila de "Movimientos de crédito" desde la
  2.2.2, igual que agentesbet.io. Falta que Juan diga qué ve en pantalla. Diferencias encontradas: si no puede
  abrir el informe entrega el último número guardado sin decir de cuándo; y no aprieta "Filtrar" si el informe
  viene vacío.
- **Cruce de cuentas de cobro, lo que falta:**
  - Retiro manual (oficinas sólo por WhatsApp): hoy avisa por las cuentas que el usuario ya usó; falta un
    campo opcional "cuenta de cobro / titular" en el formulario manual (`operaciones-manuales.js` lo está
    tocando otro modelo).
  - Comprobantes de retiro opcionales (sobre todo billeteras que no son Mercado Pago): falta decidir dónde
    se guardan, por el costo de tráfico de Supabase.
  - Las alertas máximas quedan en `cobro_decisiones` y en la nota del retiro ("⚠ Pagado igual SIN MOTIVO");
    falta mostrárselas a la encargada en el admin (es otro repositorio).
  - La maqueta https://claude.ai/artifact/Vnigfd7u6sKx8dZfz1PkZk quedó como referencia; la copia local está
    atrasada respecto de la publicada.

## De antes
- Bonos / carrera de cargas: qué mejoras de las tarjetas van (1-8), camino viejo, "Sugerir" en Armar.
- Datos de un usuario / GASTO de P4, ponerse al día del cotejo, botones de OFI SAN, botón de error, cambiar
  "Drex" por "Agentes" en los textos.
