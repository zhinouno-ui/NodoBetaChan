# Cambios chicos: registro y seguimiento

Juan, 29/11: "a partir de ahora vamos a anotar cambios chicos". Cada caso que llega de una oficina queda anotado
acá, con el dato que lo prueba y cómo se verifica después. Sirve para ver qué se repite y qué conviene ampliar.

**Cómo se anota cada caso**
- **Fecha · oficina · quién avisó.**
- **Qué vio el operador.** En sus palabras.
- **Qué pasaba de verdad.** Con el dato que lo prueba.
- **Qué se hizo.** Cambio, versión y commit, o "pendiente".
- **Cómo se verifica.** Una consulta o una prueba que diga si volvió a pasar.

---

## 29/11 · OFI SAN (P4) · alerta roja por un gasto de oficina

- **Vio:** dos alertas rojas "Anotado sólo en Chunior" con "Por qué falló", de $400.000 y $500.000, que no entendía.
- **Pasaba:** eran gastos de oficina que anotó el encargado directo en Chunior. Desde la 2.2.1, la
  pasada por Chunior marcaba como error de proceso todo lo anotado allá sin NODO, en cualquiera de los siete
  historiales. Del 28 al 29/11 hubo 45 alertas así: 39 eran administrativas (25 gastos de oficina, 12 entre
  billeteras, 1 recarga, 1 depósito sin reclamar) y solo 6 eran fichas de jugadores.
- **Se hizo:** lo administrativo queda como fila informativa ("Movimiento administrativo anotado en Chunior por …"),
  sin alerta roja ni cartel. Solo las fichas de un jugador siguen como alerta (`cotejo-chunior.js`).
- **Verificar:** alertas `origen = 'CHUNIOR'` de una semana agrupadas por historial: solo tienen que quedar
  "Movimientos de fichas".

## 29/11 · P6 (y P4, P7) · NODO anota dos veces en Chunior a usuarios con ñ o tilde

- **Vio (P6):** "el nodo anota dos veces las cargas a este usuario en el Chunior, una con ñ y otra sin".
- **Pasaba:** en Agentes el jugador figura con ñ o tilde ("peña77") y en NODO sin ("pena77").
  El cotejo con Agentes comparaba sólo en minúsculas: no los reconocía como el mismo, tomaba el movimiento como
  "fuera de NODO" y lo anotaba otra vez en Chunior. Entre el 19 y el 29/11, unas 35 anotaciones de más en P4, P6 y
  P7. No es un error del operador.
- **Se hizo:** el cotejo compara sin tildes, sin ñ y sin separadores, igual que `normalizarUsuarioCasino`
  (`cotejo-cargas.js`).
- **Pendiente:** corregir en Chunior las anotaciones de más. La lista sale de la consulta de verificación. Lo decide
  el encargado de cada oficina.
- **Verificar:** filas `origen = 'COTEJO'` "fuera de NODO" con una fila de NODO del mismo monto, a menos de 3
  minutos, cuyo usuario sea igual sin tildes. Tiene que dar 0.

## 28/11 · Alvarez (P2) · "todos los premios me los marcan sin saldo"

- **Vio:** retiros con "sin fichas para retirar" cuando el jugador sí tenía saldo. Al volver a leer, salía bien.
- **Pasaba (lo más probable):** P2 tiene el proxy de NordVPN. La 2.1.9 lo armaba mal y la 2.2.0 lo arma bien, así
  que Drex pasa ahora de verdad por el proxy. La lectura de fichas de Drex da por bueno un 0 a los 3 segundos; si
  el saldo real tarda más en aparecer, NODO lee 0. NODO no canceló ningún retiro: los 4 cancelados los canceló el
  jugador.
- **Propuesto:** si lee 0, volver a leer a los pocos segundos antes de decir "sin fichas". **Pendiente de OK.**

## 29/11 · OFI SAN (P4) · corregir a mano una carga de más y que NODO lo vuelva a anotar

- **Vio:** "cargué de más, retiro del Agentes y acomodo Chunior, y después me anota el retiro que hice en Agentes y
  se desconcha todo".
- **Pasaba:** el retiro hecho directo en Agentes no está en NODO. El cotejo lo busca en Chunior y no lo encuentra
  (el operador corrigió la carga, no anotó un retiro), así que lo anota. Queda corregido dos veces.
- **El camino de la herramienta:** "Revertir" en la carga hace todo junto (Agentes, Chunior e historial).
- **Propuesto:** lo hecho por fuera de NODO no se anota solo en Chunior. Se muestra con dos botones, "Anotar en
  Chunior" y "Ya lo acomodé", y si hay una carga igual del mismo jugador un rato antes, se sugiere "¿es la
  corrección de esta carga?". **Pendiente de OK.**

## 29/11 · botón "Error" (pedido de Juan)

- **Idea:** un botón que haga lo mismo que "Transferencia de billeteras" hacia la billetera de error de la oficina,
  sin que el operador la elija.
- **Billeteras de error que hay hoy** (nombre que contiene "error"): P1 XERROR · P2 ERROR ALV · P3 CHIERROR ·
  P4 ERROR · P6 error **y** errores · P7 Error · P9 y P9B PROV-ERROR · P10 PC1 ERROR · P10B PC2 ERROR ·
  P10C PC3 ERROR · P11 luerror. **Sin ninguna:** P5, P8 y P12.
- **Regla propuesta:** si hay una sola que contiene "error", se usa sola. Si hay dos (P6) o ninguna (P5, P8, P12), el
  encargado la elige una vez y queda guardada para la oficina. No confunde HERRERA ni GUTIERREZ, porque esos
  nombres no contienen "error". **Pendiente de OK.**

## 30/11 · Sanchez (P4) · "DIFERENCIA de fichas" falsa: NODO 6.915.716, Agentes y Chunior 24.763.487

- **Vio:** el cartel rojo de diferencia de fichas por −17.847.771. La cabecera de AdminOnline y Chunior decían lo mismo
  (24.763.487).
- **Pasaba:** desde el 23/11, en AdminOnline NODO calculaba el saldo del agente después de cada carga con "Balance
  agente" de la ventana de la carga. Ese cálculo quedaba como el dato más nuevo, así que la fila del informe (que
  lee el cotejo después) nunca lo corregía. El número equivocado quedaba fijo.
- **Se hizo:** igual que el preload de agentesbet.io (pedido de Juan), el saldo del agente es la última columna de la
  fila más nueva del informe de carga y descarga: el saldo después del último movimiento. Si no hay una ventana de
  operación abierta, NODO va al informe, lo lee y vuelve a donde estaba. Se sacó el cálculo con la ventana de carga
  (`agent-preload-adminonline.js`).
- **Pendiente:** el cartel y la tarjeta dicen "Drex" aunque la oficina use AdminOnline. Tendría que decir "Agentes".
- **Verificar:** en una oficina con AdminOnline, el número de NODO tiene que ser el de la última columna de la fila
  más nueva del informe, y no tiene que haber diferencia cuando la cabecera y Chunior coinciden.

## 1/12 · Sanchez (P4) · 80 alertas "Gastos de oficina" de tomassan en un minuto

- **Vio:** 80 alertas rojas a las 00:37, "tomassan lo anotó directo en Chunior", de gastos de oficina entre las
  23:25 y las 00:35, por $1.090.475 en total.
- **Pasaba:** no eran gastos. Los 80 N° de Chunior son los de 80 cargas y retiros que NODO ya tenía (71 con el mismo
  monto y a menos de 90 s). La pasada por Chunior pidió la lista de "Gastos de oficina" pero leyó la de fichas
  (la ventana de Chunior estaba en otra cosa), y como busca el N° sólo dentro del tipo de la tabla, no lo reconoció.
  Creó 80 filas GASTO falsas y 80 alertas. El cotejo con Agentes no perdió nada: esa noche enganchó 398 de 398.
- **Se hizo** (`cotejo-chunior.js`):
  - como pidió Juan el 18/11 y el preload de Agentes: la lista sólo vale si la página abierta es la de esa tabla
    (dirección y modelo que marca Django), es la página pedida, terminó de cargar y quedó quieta (dos lecturas
    seguidas iguales). Si no, se vuelve a abrir y, si sigue mal, no se lee (queda para la próxima pasada);
  - un N° de Chunior que NODO ya tiene en otro tipo no se vuelve a crear.
- **Pendiente:** borrar las 80 filas GASTO falsas y sus 80 alertas de P4 (con copia), con el OK de Juan.
- **El margen del cotejo con Agentes** (lo que preguntó Juan): cada vuelta lee hasta 4 páginas de 20 movimientos, o sea
  80. En la hora más cargada de P4 de los últimos 3 días hubo 74 cargas y retiros: el margen es de alrededor de **una
  hora** sin cotejo en hora pico. Pasado eso, lo que queda en el medio se busca por jugador, de a 3 por vuelta.
- **Verificar:** filas `origen = 'CHUNIOR'` que no sean carga, retiro ni alerta, con el mismo N° de Chunior que una
  carga o un retiro. Tiene que dar 0.
