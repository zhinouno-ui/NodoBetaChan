# Continuación: integración de Celulares con NODO Admin

Fecha: 17/12/2026

## Objetivo acordado

- La PC del encargado tiene los celulares conectados por ADB y ejecuta el publicador de manera continua.
- Las PCs con NODO no necesitan teléfonos ni ADB local: abren los celulares a través del servicio del encargado.
- El publicador puede seguir siendo un ejecutable dedicado. También puede conservar una configuración/pantalla dedicada de Celulares; el usuario confirmó que esto está bien. La administración central debe quedar disponible como un apartado propio de NODO Admin. No se requiere abrir la página local del publicador para que el servicio funcione.
- Debe admitir varias oficinas atendidas por una misma PC publicadora. Caso concreto: 20 teléfonos, 10 asignados a una oficina y 10 a otra. La unidad de asignación tiene que ser el teléfono/perfil, no solamente la PC publicadora.
- NODO Admin debe poder identificar el publicador/Tailscale y cerrar la asignación de celulares a oficinas con persistencia central. Tailscale se aprovecha si ya está instalado y funcionando; no debe requerir otra configuración de red externa.

## Estado observado en el código

- `main/celulares-tailscale.js` lee `tailscale status --json` localmente para reconocer peers conectados con etiquetas permitidas. No escanea ni sondea la red. En el estado actual esto ayuda al NODO de operador a validar un peer para compatibilidad con enlaces viejos; no registra al publicador en el servidor ni le permite al Admin asignar teléfonos.
- `main/celulares.js` acepta enlaces tokenizados de perfil, los guarda localmente por código de oficina y abre el servidor remoto. Si el enlace se cae, NODO pide uno actualizado. Hay compatibilidad limitada con un enlace antiguo `ws-scrcpy` ya configurado y validado contra un peer Tailscale.
- `renderer/core/celulares.js` ofrece el botón de Celulares y el ingreso/renovación del enlace por oficina.
- `celulares/app/servidor.js` ya administra perfiles y asignaciones por teléfono en la PC encargada. Los guarda en `%LOCALAPPDATA%\\NodoCelulares\\datos\\config.json` y filtra qué celulares puede ver cada enlace de perfil. Por lo tanto, la asignación actual sigue siendo local al encargado; todavía no está centralizada en Admin NODO.
- `servidor/celulares-oficinas.sql` y el estado remoto inspeccionado previamente ofrecen `celulares_oficinas` y las RPC `panel_get_celulares`, `admin_get_celulares`, `admin_set_celulares`. El contrato guarda una configuración por oficina con habilitación y enlace. No guarda inventario de publicadores ni asignaciones de teléfonos. No se modificó el servidor remoto durante esta revisión.
- La sección dedicada de Celulares es válida y debe conservarse. La brecha es quién guarda y administra la asignación, no que exista una configuración específica.

## Bloqueo para integrar el apartado del Admin

La fuente viva de NODO Admin no está dentro de un repositorio Git rastreado. `docs/CANALES.md` identifica `nodo-operativo/docs/AdminNodo.html` como fuera de Git; actualmente aparece como archivo sin seguimiento. Las copias `admi-V23-COMPLETO-con-whaticket.html` son antiguas. No se debe tratar una de esas copias como la fuente oficial ni afirmar que el Admin quedó integrado hasta resolver cuál archivo/repo se publica.

## Próximos pasos

1. Identificar y poner bajo control de versiones la fuente real de NODO Admin antes de editar su apartado de Celulares.
2. Diseñar el emparejamiento seguro entre publicador y servidor (por ejemplo, código de vinculación de un solo uso emitido desde Admin; nunca una clave fija incluida en el ejecutable).
3. Ampliar el modelo central para registrar publicador, teléfonos detectados y su asignación por oficina; permitir que un publicador atienda varias oficinas y que Admin reasigne cada teléfono.
4. Definir RPC autenticadas y restringidas por permisos de administrador/oficina. El NODO operador debe recibir solo los teléfonos asignados a su oficina, mediante cambios filtrados por servidor y con interruptor, de acuerdo con `docs/CANALES.md`.
5. Conectar el ejecutable encargado a ese flujo: reportar presencia e inventario y aplicar las asignaciones centrales, manteniendo la interfaz dedicada como herramienta opcional del encargado.
6. Probar después el caso de dos oficinas con 10 teléfonos cada una y la reconexión tras una caída, con dispositivos y equipos autorizados para la prueba. No hacer barridos ni sondeos de la red de Juan.

## Límites de esta revisión

- No se editó código ni SQL remoto al dejar esta nota.
- No se verificó el flujo con celulares reales ni entre PCs en redes distintas.
- Hay cambios de trabajo ya existentes en los archivos de integración de Celulares; preservarlos y revisar sus diffs antes de continuar. En este turno no se modificaron esos archivos.
