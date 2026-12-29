# Pedido de diseño: el cartel "Aprobar" de cargas y retiros

Para quien diseñe el cartel: otro modelo, una persona o yo mismo en la próxima vuelta. Está escrito para leerse
sin haber visto NODO. Los datos de los ejemplos son inventados.

## 1. Qué es y quién lo usa

NODO es el panel de escritorio (Electron, tema oscuro) donde un operador de una oficina atiende los pedidos que
los jugadores hacen desde el Portal: **cargas** (el jugador transfirió plata y pide fichas) y **retiros** (pide
cobrar sus fichas en una cuenta). El cartel "Aprobar" se abre desde la lista de solicitudes pendientes. Ahí el
operador confirma el monto, elige la billetera y aprueba. Para retirar, NODO saca las fichas en el casino y anota
el movimiento. Para cargar, las pone.

- Lo usa una persona que hace cientos de estas operaciones por turno. Decide en segundos y con la plata en juego.
- La pantalla típica es de 1366×768, muchas veces vista por Parsec desde otra PC. El cartel flota sobre el panel.
- Lo que lee el operador va en castellano simple, sin nada técnico. Al jugador se le habla de "cajero", nunca de
  "oficina".

## 2. Qué está mal hoy (Juan, 21/12)

Captura: un retiro de $288.000 con aviso de "cuenta de otro usuario".

1. **"Es la misma cuenta".** El aviso dice que otro usuario cobró a esa cuenta, pero es la misma persona con su
   usuario anterior: mismo titular y misma cuenta, de antes de que la oficina cambiara de sistema de juego. El
   aviso lo trata como otra persona. Además repite el número de cuenta, que ya está arriba.
2. **No se ven las fichas.** El cotejo de fichas quedó al final, abajo de todo.
3. **Hay que deslizar.** El cartel mide 420 px de ancho y tiene una zona con barra de desplazamiento. Al bajar
   para ver las fichas y los botones del aviso, se pierde lo de arriba: monto, titular y cuenta.
4. **No se ve el usuario.** Está en gris chico, en la línea de abajo del título.
5. **Hay que rescatar los carteles viejos** de retiros y cargas, y dejarlos elegibles.
6. Los diseños nuevos se muestran primero como ejemplos visuales. En NODO se elige la vista. La de hoy se guarda
   como **"Visualización old NODO"**.

## 3. Lo que decide el operador

- **Carga:** ¿entró esta plata a esta billetera? Elige el monto (puede ser distinto de lo declarado), la billetera
  y, si le toca, el bono de primer ingreso. Después aprueba o rechaza.
- **Retiro:** ¿tiene las fichas? ¿Esta cuenta es de él? ¿Ya cobró hoy? Paga entero, paga por partes ("Parcial")
  o rechaza. Si un aviso frena el pago, sale **Rechazar** o **Pagar igual con motivo**. Nunca hay un bloqueo
  absoluto: si se paga sin motivo, queda como alerta máxima para la encargada.

## 4. La información, una por una

Orden de importancia para decidir. "Al abrir" quiere decir que ya está en la solicitud. "Llega después" quiere
decir que se pide al servidor o al casino y puede tardar o fallar.

| Dato | De dónde sale | Cuándo | Si falla | Hoy |
|---|---|---|---|---|
| **Usuario** del jugador | la solicitud | al abrir | — | gris chico en el subtítulo |
| **Tipo** (carga/retiro) y **monto declarado** | la solicitud | al abrir | — | etiqueta y monto arriba a la derecha |
| **Titular** (quién transfiere / quién cobra) | la solicitud | al abrir | "—" | grande |
| **Cuenta** donde cobra (alias/CBU/CVU, retiro) | la solicitud | al abrir | — | caja con Copiar |
| **Billetera declarada** (carga: a cuál transfirió) | la solicitud | al abrir | — | línea "Destino declarado" |
| **Transfirió a la billetera vieja** (no refrescó el Portal) | se compara con la billetera activa | al abrir | — | aviso ámbar |
| **Fichas del jugador** (retiro): saldo, alcanza o no | el casino (búsqueda del usuario en Agentes) | se lee apenas llega el retiro y queda 3 min; si no, al abrir, 1–5 s | "No pude leer", con Reintentar | al final, tapado |
| **Cuenta de cobro** (retiro): si la cuenta ya cobró en otro usuario, el mismo titular en otro usuario o un nombre parecido | el servidor (cruce de cuentas) | llega después, <1 s | "No pude revisar, podés seguir" | caja roja, violeta o naranja con botones; Aprobar espera la respuesta |
| **Retiro en las últimas 24 h** (por persona) | historial y servidor | hoy recién al ejecutar, como pregunta | — | no se ve en el cartel |
| **Bono sin liberar / cuenta compartida** (retiro) | servidor (alertas de retiro) | llega después | — | caja |
| **Vínculo** (cómo se validó el usuario: base de WhatsApp, teléfono) | servidor | llega después | — | una línea al lado de los botones |
| **Bono de primer ingreso** (carga): porcentaje, tope, tilde | servidor | llega después | — | caja con tilde; apagado si la cuenta ya recibió bono con otro usuario |
| **Comprobante** (carga): la foto que mandó | la solicitud o el chat | al abrir | — | **no está en el cartel** (sí en la tarjeta del chat) |
| **Parcial en curso** (retiro): pagado / falta | la solicitud | al abrir | — | lleva al cartel de Parcial |
| **Monto a procesar** (editable) | lo declarado, editable | — | — | campo grande |
| **Diferencia con lo declarado** | se calcula | al escribir | — | aviso rojo: "anotá el motivo en Obs." |
| **Billetera destino** (con su saldo) | billeteras de la oficina | al abrir | — | lista |
| **Obs.** (opcional, la ve el historial) | el operador | — | — | caja de texto de 2 líneas |

## 5. Reglas que el diseño tiene que respetar

- **Nada de desplazamiento dentro del cartel.** Todo entra en 1366×768. Si no entra en una columna, va en dos.
- **El usuario y el monto se leen de un vistazo**: grandes, arriba.
- **Las fichas se ven sin tocar nada**, al lado del monto en un retiro.
- **Cada dato una sola vez.** La cuenta no se repite dentro del aviso.
- **Los avisos dicen qué decidir** y tienen sus dos salidas a la vista: Rechazar / Pagar igual con motivo, o Es
  la misma persona / Es otra persona.
- **Usuario anterior de la misma persona**: si el otro usuario tiene el mismo titular y la misma cuenta, y su última
  operación es de antes del cambio de sistema de la oficina (o de hace más de 30 días), no es "otro usuario". Se
  muestra como "su usuario anterior", en ámbar, con la opción "Es la misma persona". Sigue valiendo "un usuario
  por persona" para usuarios activos a la vez.
- Al jugador nunca se le dice qué otro usuario es. Ese dato es sólo para el operador.
- Lo que llega después aparece en su lugar, sin mover lo demás. Mientras tanto ocupa su espacio con
  "Leyendo…".
- Botones de 44 px de alto o más. Enter aprueba y Esc cierra. Aprobar queda apagado sólo mientras hay algo que
  responder, y dice qué.
- Los colores son los de NODO. Verde: carga y todo en orden. Naranja: retiro. Rojo: frena. Violeta: hay que
  decidir. Ámbar: revisar. Azul: información.

## 6. Estados a dibujar

1. Retiro en orden: tiene las fichas, cuenta conocida, sin retiro en 24 h.
2. Retiro con "cuenta de otro usuario" (frena).
3. Retiro con "usuario anterior de la misma persona" (caso 1 de arriba).
4. Retiro sin fichas suficientes, que va a Parcial.
5. Retiro mientras lee (fichas y cuenta todavía en camino).
6. Carga con comprobante y bono de primer ingreso.
7. Carga que transfirió a la billetera vieja.

## 7. Lo que se entrega

- Ejemplos visuales de cada opción en esos estados, con poco texto.
- En NODO, un selector de vista para el cartel de aprobar: **Visualización old NODO** (la de hoy), el cartel viejo
  rescatado y las opciones nuevas que se elijan. Se guarda por PC y se puede volver atrás sin actualizar.
