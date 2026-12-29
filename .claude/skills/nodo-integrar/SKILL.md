---
name: nodo-integrar
description: Usala ANTES de diseñar, rediseñar o integrar cualquier cosa en NODO o en el Portal (botón, cartel, ventana, pestaña, tarea para operadores, flujo, función del servidor o limpieza). Junta los criterios que Juan fijó el 23/12/2026 y la lista de "terminado" que se cumple entera antes de integrar. Sus puntos: buscar cómo lo hace la gente, seguir el hilo real con datos, mapa de impacto, rendimiento igual o mejor que la 2.2.1, revisión en su propio apartado sin tapar solicitudes ni chat, preguntas antes de construir y flujo de trabajo que se renueva.
---

# Integrar algo en NODO

Juan lo pidió el 23/12/2026: todo lo nuevo llega terminado al integrarse. Esta skill fija el orden de trabajo y define cuándo algo está terminado. Las reglas de base siguen en `AGENTS.md`; acá está lo que se suma.

## 1. Antes de la primera línea de diseño

1. **Seguí el hilo real.** Tomá un caso concreto de punta a punta: el pedido, el chat, el cartel y lo que ve el jugador.
   - Usá los datos del servidor y el `portal.html` de producción (`admimaster26-collab/portal-bet300`).
   - Después sacá los números del caso común: cuántos por día, cuánto tardan, cuántos terminan bien.
   - Base: `docs/FLUJOS.md` y `docs/PRUEBA_PORTAL_NODO.md`.
2. **Buscá cómo lo hace la gente.** Buscá el sistema, no el botón.
   - No busques "botón para ponerle nombre a los usuarios". Buscá cómo resuelven ese mismo problema los que lo tienen a escala: colas de trabajo de soporte, deduplicación de clientes, verificación del titular al pagar, reclamos de depósitos.
   - Anotá qué producto o estudio es, qué hace y por qué sirve acá.
   - Se copia lo que ya probó mucha gente. Lo propio va sólo donde nadie lo resolvió. Lo que no se incruste igual aporta el modelo.
3. **Preguntá lo que no sabés del flujo.**
   - Armá una lista numerada; cada pregunta dice qué vas a hacer si no hay respuesta.
   - No preguntes lo que tiene una sola respuesta correcta.

## 2. Mapa de impacto (va en la propuesta)

Por cada dato o acción nueva, armá una tabla con:
- dónde se genera;
- dónde más enriquece: cartel de retiro, cartel de carga, tarjetas del chat, Jugadores, perfil, historial, admin de la encargada, Portal;
- si en cada lugar suma o estorba. Si estorba, no va.

Reglas que no cambian:
- La cuenta de cobro (alias/CBU) es la identidad.
- Un usuario por persona y 24 h por persona.
- Nunca hay bloqueo absoluto: "Pagar igual" con motivo.
- Se muestran hechos, no rótulos. Sí: "esta cuenta cobró para otro usuario hace 40 días". Nunca: "es su usuario viejo".
- Un teléfono no revela una cuenta: no se muestra el usuario, ni entero ni tapado.
- Al jugador se le dice "cajero", nunca "oficina".
- Borrar o corregir datos que cargó un operador:
  - Lo pide uno y lo confirma otro operador distinto. Nadie confirma su propio pedido.
  - Lo borrado queda oculto, no eliminado: se puede recuperar y queda registrado quién lo pidió y quién lo confirmó.

## 3. Problemas conocidos que todo diseño tiene que atajar

- **Varios usuarios y varias cuentas de una misma persona.**
- **Comprobantes reclamados en otro cajero.** Todos usan el mismo sistema; sólo cambian el enlace y el usuario.
- **El comprobante casi nunca llega.** Del 15 al 22/12 fueron 42 de 27.830 cargas, así que nada puede girar alrededor del comprobante.
- **"No la veo" se rechaza demasiado rápido.** El 77 % se rechaza en menos de 5 minutos, y el 46 % aparece acreditado antes de 30 minutos.
- **Las billeteras castigan las consultas.** Buscar alias o CBU sin pagar hace que las bloqueen por consultas sospechosas.
  - Nunca se busca una cuenta sólo para completar datos.
  - El dato se toma cuando se paga de verdad.
  - Para confirmar algo se le da al operador la hora y el movimiento, para que lo busque en el historial de la billetera.
- **No hay lectura automática de comprobantes ni de capturas.** Se descartó porque gasta, no es exacta y no hay servicio gratis. Hay un operador las 24 h, que le pregunta los datos al jugador.
- **Un dígito distinto en el teléfono, solo, no prueba nada.**
  - Medido el 23/12: 3.500 pares de teléfonos que difieren en un dígito, 8 con el mismo titular de carga y 2 con la misma cuenta. En las oficinas grandes casi todos son casualidad.
  - La señal fuerte es la plata: el mismo titular de carga o la misma cuenta de cobro.

## 4. Pantalla y rendimiento

- **Nada tapa la bandeja ni el chat.**
  - Ningún menú ni cartel se pone encima.
  - Lo que no sea cargar, pagar o contestar va en **NEXO, el apartado de revisión**: una ventana propia, con todo su espacio.
  - Esa ventana no se abre sola, no queda encima de NODO, no roba el foco y no muestra avisos flotantes. Lo último que se hizo se anota en un renglón fijo, con "Deshacer".
  - Juan rechazó la ventana flotante dentro de NODO el 23/12: hay que diferenciar una cosa de la otra y no quedar limitados por el espacio.
- **Se diseña para 16:9 chico (1366 × 768).** Sólo Juan trabaja en 21:9; los demás tienen monitores más chicos y no les entra todo junto. Lo importante se ve sin bajar.
- **Las PCs de las oficinas tienen como mucho 2 hilos.**
  - Nada de procesos nuevos si se puede evitar.
  - Nada de rearmar ni reescribir archivos grandes: lo que se guarda se agrega al final.
- **Igual o mejor que la 2.2.1, medido antes y después.**
  - Se mide: llamadas por hora a cada función (edge logs), bytes por llamada, y memoria y CPU de NODO. Ver `docs/CANALES.md`.
  - No se agregan listas que se pidan cada N segundos: se usa la señal y se piden sólo los cambios.
  - Lo que nadie usa se apaga antes de sumar algo nuevo.
- **Comodidad.**
  - Los toques se cuentan contra el código.
  - Una decisión por botón.
  - Atajos de teclado en lo repetitivo.
  - Lo que NODO ya sabe viene escrito; el operador sólo confirma o corrige.

## 5. Flujo de trabajo (NEXO, el apartado de revisión)

- **Antes de armar algo, mirar qué hay.** En NODO ya existe Jugadores → Recuperación (`renderer/extensions/jugadores-crm.js`): fila, reserva de 30 minutos, WhatsApp con texto rotativo y tope diario. En NEXO, Reactivación (`nexo-desktop/renderer/reactivation-view.js`) es la presentación que a Juan le gustaba.
- **Lista a la izquierda, ficha a la derecha.**
  - El orden es una sugerencia por prioridad: el operador abre el que quiera. Al terminar uno, pasa solo al siguiente.
  - Cada uno dice **por qué aparece**, con hechos ("cargaba cada 2 días y hace 6 que no carga").
  - **Saltar** pide un motivo de un toque. No se le da a un operador una tarea que otro tiene abierta.
- **Las tareas nacen de hechos reales y se renuevan solas.** No se inventa trabajo. Ejemplos:
  - primer cobro a una cuenta;
  - dos usuarios que comparten cuenta o teléfono;
  - un comprobante repetido;
  - un dato que NODO ya tiene a mano para completar.
- **Lo que ya se decidió no vuelve a salir.** Si se confirmó que no es la misma persona, ese par queda cerrado.
- **Una sola fila por oficina.**
  - No se asigna a turnos ni se rebalancea. En NEXO, el turno que no trabajaba usaba el rebalanceo para pasarle su fila a los otros.
  - La tarea cuenta para quien la hace.
  - Cada jugador sale una vez por vuelta.
  - Si la tarea lleva mensaje: aparece, y vuelve hasta 3 veces más si el jugador no carga (4 mensajes en total), cada vez para otro turno. Si carga, sale solo de la lista.
  - Los turnos sirven sólo para medir. Cada operador entra con su usuario de Chunior y su puesto.
- **Todo se puede constatar.**
  - Cualquiera ve lo que hizo y anotó otro turno.
  - Cualquiera puede reportar a otro operador.
  - El encargado revisa desde la misma PC.
  - Lo que vaya al servidor pasa por una función RPC blindada, y queda listo para que el admin lo lea más adelante.
- **Una barra de progreso por turno y una vista del equipo, como en NEXO.**
  - Competir es opcional. Nada de puntos, insignias ni presión.
  - El juego sólo sirve si el operador lo acepta (Mollick y Rothbard, Wharton). Freshdesk retiró su Arcade de puntos en 2025.
- **La revisión la hace el encargado.** Ve qué hizo cada turno, qué se saltó y por qué, y qué "Pagar igual" quedó sin motivo.
- **Todo se guarda en el servidor** (quién, qué, cuándo), nunca sólo en la PC. NEXO guardaba en un JSON local por PC, y por eso no se podía compartir ni revisar.

- **Los duplicados se marcan en silencio y por grupo.** Se arma el grupo entero (todos los usuarios y cuentas que se tocan) y se marcan todos juntos, porque uno le avisa a los otros. El jugador no recibe nada que diga "duplicado" ni nombre a otro usuario: sólo desde cuándo puede cobrar.

## 6. Terminado (todo junto, antes de integrar)

- [ ] La propuesta trae el hilo real y los números del caso común.
- [ ] Las referencias tienen fuente, y la decisión está tomada con datos.
- [ ] El mapa de impacto está revisado: suma donde tiene que sumar y no estorba en otro lado.
- [ ] Hay un artefacto con cada estado dibujado y el flujo de cada caso: toques, qué hace NODO, qué le llega al jugador y si cumple.
- [ ] Está medido contra la 2.2.1 y no empeora.
- [ ] Se recorrió como jugador y como operador contra el servidor real (P1, xprueba). No se probó nada sobre jugadores reales.
- [ ] Hay vuelta atrás: interruptor por oficina o por PC, y el SQL de vuelta atrás ensayado.
- [ ] `docs/FLUJOS.md` y la memoria están al día.
- [ ] Tests, `npm run panel:build` y `npm run panel:check` en verde. Commit o push sólo cuando Juan lo pide.
