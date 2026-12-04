# Celulares desde NODO — bases

Borrador del 4/12/2026 para que Juan lo corrija. Del lado de NODO: el botón "📱 Celulares" (ver más abajo).
El motor de rotación de flyers ya existe en `C:\Users\juan\galeria-estados\lib\rotacion.js`. Lo probé con
una simulación: 4 semanas, ningún flyer repetido el mismo día, y cada flyer vuelve cada ~4,4 días
con 40 fotos.

## Para qué

- **Ver y manejar cada celular de la oficina en su propia ventana**, desde cualquier PC de la oficina
  (y Juan desde afuera). No debe tapar la pantalla de NODO: si llega una solicitud, el operador no tiene
  que cambiar de pantalla.
- **Gestor de archivos y flyers por celular.** Rota los flyers por día y turno sin repetir, y los deja
  en la galería del celular. El estado lo publica el operador a mano: el Compartir de Android ya
  abierto con los flyers, y el operador toca WhatsApp → Mi estado.
- **Principales** (las líneas que WTK le pasa a NODO): la ficha muestra si la línea se cayó (amarillo +
  aviso). El motor que hoy cambia el número en Agentes **no se toca**. Se lee el mismo estado y no se
  arma un segundo motor.
- **Billeteras** (Personal Pay, Naranja X, etc.; Mercado Pago va por la web en ads, no por celular):
  solo abrir su pantalla, con el alias puesto en el portapapeles del celular. No se catalogan.

## Piezas

| Pieza | Dónde corre | Qué hace |
|---|---|---|
| Servidor de celulares | PC del encargado (donde están los celulares en ADB). Ejecutable aparte, no NODO. | Pantallas, archivos, flyers, reconexión |
| NODO | PCs de operador | Solo abre ventanas al servidor. Sin ADB ni scrcpy local |
| Supabase | — | Ajuste por oficina y ficha de cada celular. **Ni imágenes ni pantallas** |
| App del celular | Cada celular, instalada por ADB desde el servidor | Galería, Compartir con varias imágenes, portapapeles |

### Servidor de celulares: base ws-scrcpy

Hoy la PC del encargado corre un panel "Teléfonos" hecho sobre ws-scrcpy. Su código **no está en ningún
repo** (lo revisé el 4/12 en todas las ramas e historia de nodo-panel y NodoBetaChan, y busqué en todas las
cuentas). Por eso se parte de `NetrisTV/ws-scrcpy`: licencia MIT, mantenido (último cambio el 16/11/2026).

Lo que verifiqué en su código el 4/12:
- Servidor en Node (express + ws). Le habla al ADB que ya está corriendo, a través de la librería
  `@dead50f7/adbkit`. Lista todo lo que ve ADB (por cable o `ip:puerto`) y, si el seguimiento se cae,
  lo vuelve a levantar.
- Cada celular tiene su propio link de pantalla (`action=stream` + `udid`), así que NODO puede abrir una ventana
  por celular.
- Trae lista de archivos (ver, subir, bajar), portapapeles en las dos direcciones, consola ADB y subida
  de APK.
- Puertos y HTTPS se configuran en un archivo YAML. `remoteHostList` junta en una sola página los
  celulares de varias PCs.
- **No tiene ninguna clave**: cualquiera que llegue al puerto maneja todos los celulares.
- La consola usa `node-pty`, que es nativo. Se puede dejar afuera en la compilación (`INCLUDE_ADB_SHELL`).

Lo que hay que agregarle:
1. Nombre y marcas de cada celular (principal / billetera).
2. Reconectar los que se caen. El panel actual lo hace con "Reconectar caídos", pero ws-scrcpy no:
   hay que hacerlo de nuevo.
3. Una clave, para que solo entren los NODO de esa oficina. La clave sale de Supabase.
4. Gestor de archivos y flyers (el motor de rotación + álbum "Estados" + Compartir).
5. Instalar y actualizar la app del celular por ADB.
6. Avisar su dirección y qué celulares tiene a Supabase, solo cuando algo cambia.
7. Arrancar con Windows, levantarse si se cae y actualizarse solo desde GitHub.

Tiene que usar el ADB que ya corre en esa PC: dos versiones distintas se cortan entre sí.

## Supabase

- **Ajuste por oficina** (como el proxy): `panel_get_celulares(p_secret, p_pc_codigo)`, del estilo de
  `panel_get_proxy` (`main/office-credentials.js`). Devuelve si está habilitado, la dirección del
  servidor y la clave. **Si no está habilitado o la llamada falla, NODO queda exactamente como hoy.**
- `admin_set_celulares` / `admin_get_celulares` quedan listas para la sección "Config de oficina" de
  admi-nodo, donde hoy está el proxy (`admin_set_proxy` / `admin_get_proxies`). Mientras el admin no las
  tome, se edita por SQL. El proxy va por puesto; esto va **por oficina**.
- **Ficha de cada celular**: oficina, serie, nombre, conectado y última vez visto. Enlaces:
  - línea WTK (`whaticket_lineas`), 0 o 1. Se enlaza sola si el nombre coincide (PRINCIPAL 1 = PRINCIPAL 1);
    si no, alguien la elige una vez.
  - billeteras de NODO, 0 o varias.
  - Principal y billetera son **marcas**, no grupos excluyentes. Una billetera que además es principal
    aparece en las dos listas y abre la misma ventana.
- Se respeta lo que pide [CANALES.md](CANALES.md): solo cambios, filtrado en el servidor, por oficina y
  con interruptor.
- Flyers generales (los de todas las oficinas): un espacio de archivos aparte. Cada servidor los baja una
  sola vez. Los flyers de cada oficina quedan en su PC.

## Pantallas (falta buscar referencias reales y armar el boceto antes de construir)

- **Ventana "Celulares"**, aparte de NODO: Principales / Billeteras. Cada ficha muestra nombre, si está
  conectado a la PC, la línea WTK (amarillo si se cayó) y los flyers del turno. Desde ahí se abre el
  gestor de archivos. Se distinguen "celular desconectado de la PC" (gris) y "línea caída" (amarillo).
- **Ventana por celular**: la pantalla de ws-scrcpy. NODO recuerda dónde quedó cada una.
- **Inicio → Billeteras**: un 📱 en las que tienen celular. Clic izquierdo = ponerla en el portal (como
  hoy); clic derecho = abrir su pantalla.
- **Retiro**: "Abrir pantalla" al lado de "Billetera destino". No es obligatorio.

## Paso a paso de una oficina

1. Admin (o SQL): activar la oficina.
2. PC del encargado: bajar el ejecutable, abrirlo y poner el código de oficina. Queda funcionando solo.
3. Celulares: en ADB como hoy. El ejecutable les instala la app; en cada uno se acepta una vez el
   permiso de fotos.
4. Se enlaza solo lo que coincide por nombre; se pregunta lo demás una vez.
5. PCs de operador: nada. Aparece todo cuando la oficina está activa.

## Hecho al 4/12 (en `C:\Users\juan\galeria-estados`)

- La galería y la rotación ya andan en esta PC: 24 flyers de prueba, 3 líneas, 3 turnos; la semana se
  arma sin avisos ni repeticiones forzadas. Panel: Hoy, Semana, Galería, Celulares, Ajustes.
- ws-scrcpy compila en Windows con Node 24 sin piezas nativas (`pantallas/ws-scrcpy/dist`, sin consola
  ni devtools). Corre y usa el mismo ADB que la galería (el de Vysor).
- Gestor de archivos por ADB, en el servidor: `/api/cel/info`, `archivos`, `bajar`, `subir`, `borrar`
  (solo archivos), `carpeta` y `compartir`. Todo queda encerrado en `/sdcard`. Falta la pantalla y
  probarlo con un celular. `compartir` es el que tiene más chances de fallar.

## NODO Celulares 0.1.0 (4/12, en `C:\Users\juan\nodo-celulares`)

Ejecutable para la PC del encargado: `instalador\NODO-Celulares-0.1.1.exe` (NSIS, sin pedir administrador).
- **Portero** `0.0.0.0:8790`: lo que ven los operadores. Pide la clave del enlace (`?k=` y después una cookie).
  Reenvía las pantallas, y también su WebSocket, a ws-scrcpy.
- **Panel del encargado** `127.0.0.1:8791`: solo desde esa PC. Muestra los enlaces, nombre y marca de cada
  celular (principal / billetera / las dos), "Reconectar caídos", conectar por Wi-Fi y "Cambiar el
  enlace".
- **Pantallas** (ws-scrcpy) `127.0.0.1:8792`: nunca queda expuesto (se le agregó `WS_SCRCPY_HOST`).
- Vigilante: `iniciar.vbs` lo vuelve a levantar si se cae. Arranca con Windows. "Detener" y el
  desinstalador lo frenan con `detener.flag`.
- Probado en esta PC sin celulares: sin clave da 401, con clave da 302 + cookie, la lista y las pantallas
  pasan por el portero, el WebSocket da 401 sin cookie y 101 con cookie. 8791 y 8792 escuchan solo en 127.0.0.1.
- **Falta el túnel a internet**: el instalador incluye `bin\cloudflared.exe` si está en la carpeta.
  Bajarlo quedó frenado por el control de seguridad y lo decide Juan. Sin túnel funciona por la red
  de la oficina y por la red privada 100.x.

### 0.1.1 (4/12)

- Usa el `adb.exe` que ya está corriendo en esa PC (el del panel de Teléfonos, Vysor o el que sea). Si no
  hay ninguno corriendo, lo busca en Vysor, el SDK, el PATH y `platform-tools`.

## NODO operativo: botón "📱 Celulares" (4/12, rama `integracion`, sin commit)

- **Supabase** (aplicado en producción, `servidor/celulares-oficinas.sql`): tabla `celulares_oficinas`
  (`pc_codigo`, `habilitado`, `enlace`), `panel_get_celulares(p_secret, p_pc_codigo)` (mismo
  emparejamiento de oficina que `panel_get_proxy`), y `admin_get_celulares` / `admin_set_celulares` listas
  para admi-nodo. Sin fila, apagada o sin enlace → NODO como siempre.
- **main** (`main/celulares.js`): consulta con el secret del panel. El enlace con la clave nunca va al
  renderer. Abre una sola ventana "Celulares", con su partición propia. Cada celular abre en su propia
  ventana (440×900) del mismo servidor. No navega a otros sitios. Si la PC del encargado no responde,
  muestra un cartel en castellano.
- **Panel**: `📱 Celulares` en el menú de la izquierda, oculto. Se revisa al resolver la oficina
  (`renderer/core/celulares.js`).
- Probado: `tests/celulares.test.cjs` y la suite entera (1328, 0 fallas). Además, un Electron aparte contra
  el NODO Celulares de prueba: entra con la clave, muestra la lista, la pantalla de un celular abre en su
  ventana, un sitio de afuera no abre, y con el servidor apagado sale el cartel.
- **Prender una oficina** (hasta que lo tome el admin):
  ```sql
  insert into public.celulares_oficinas(pc_codigo, habilitado, enlace, cambiado_por)
  values ('P4', true, '<enlace que muestra NODO Celulares>', 'sql')
  on conflict (pc_codigo) do update set habilitado = excluded.habilitado, enlace = excluded.enlace,
    cambiado_por = excluded.cambiado_por, updated_at = now();
  ```

## Prueba de Juan (4/12 tarde) y cambios

- Prendidas `P1`, `X` y `XPRUEBA` con el enlace `http://127.0.0.1:8790/`: NODO Celulares corre en PCGAMERRR,
  con un Moto G30 por cable. Desde la misma PC no pide clave; por el túnel o desde una página de afuera, sí.
- **NODO Celulares 0.1.2** (adjunto a la release v2.2.2):
  - "WhatsApp" abre la pantalla y WhatsApp en el celular a la vez. Usa `am start` (≈0,2 s; `monkey` tardaba ≈2,5 s).
  - Cada ficha dice cómo llega el celular: "Conectado · cable" o "Conectado · Wi-Fi".
  - Lista cada 3 s. La ventana del celular se reconecta sola si se desconecta.
  - Pantalla más nítida: 960 px, 2 Mbps, 30 fps.
  - Ctrl+V en la ventana del celular pega allá lo copiado en la PC (probado: el texto llegó al buscador del
    celular). Lo que se copia en el celular queda en la PC; si el navegador no deja, sale un botón "Copiar en la
    PC". Sin la caja "More" (en inglés) y sin el zoom de Ctrl.
- **Galería**:
  - Carpetas con fechas puntuales y el interruptor "Sí o sí esos días". Esos flyers salen en cada turno de cada
    celular y reemplazan el sorteo, incluso en turnos ya copiados sin publicar. Simulado: 9 de 9 turnos del 25,
    ninguno otro día.
  - "Al marcar publicado, borrar del celular" (prendido por defecto).

### 0.1.3 (4/12): instalado en PCGAMERRR

- Ícono al lado del reloj (`bandeja.ps1`, PowerShell + Windows Forms, viene en Windows). Verde si anda, gris si
  está arrancando, y la cantidad de celulares al pasar el mouse. Doble clic abre el panel. Con clic derecho:
  abrir, copiar el enlace o detener (pide confirmación).
- Trae el adb oficial de Google (`bin\adb`, firmado). Sólo se usa si la PC no tiene otro.
- Falta para una PC nueva:
  - emparejar por Wi-Fi (Android 11+ pide un código);
  - que el enlace llegue solo a Supabase;
  - el permiso del firewall la primera vez;
  - el driver USB en celulares que Windows no reconozca solo.

### 0.1.4 (4/12): los Estados de WhatsApp dentro de la ventana de Celulares

- La galería de flyers viene dentro del instalador (`estados\`). Corre como hijo del servidor, con su
  vigilante, y escucha sólo en esta PC (127.0.0.1:8787). Los operadores entran por el portero, con la misma
  clave, en `/estados/`. Datos en `...\NodoCelulares\datos\estados`.
- Pestañas "Celulares" y "Estados de WhatsApp" arriba de todo. La de Estados muestra un globito amarillo
  cuando hay fotos para aprobar. Desde NODO el operador arma, cambia, agrega y copia los flyers de cada
  turno.
- Lo que se sube desde un celular (USB o página en el celular) cae en "Para revisar", fuera de la rotación.
  En NODO aparece el aviso en Hoy y la vista "Para aprobar": una foto por vez con un botón por categoría
  (las carpetas que haya + "Juegos y premios" y "Bonos", + "Otra…") y "Descartar". La categoría nueva se
  crea y entra en los estados. Probado con un clic en la página real: la foto pasó a Bonos y la carpeta
  quedó en rotación.
- Pendiente: por el portero todos entran como administrador de la galería, Ajustes incluido.

## Sin verificar todavía

- **Prueba con un celular real**: que la imagen aparezca en la galería, el Compartir con varias imágenes
  y el portapapeles. Esta PC (PCGAMERRR) no tiene celulares. La prueba se hace donde haya uno en ADB.
- Que las PCs de operador lleguen a la PC del encargado (red de la oficina, o la dirección 100.x en el
  caso de Juan).
- Cómo está conectado cada celular en la PC del encargado (cable o Wi-Fi). De eso depende cómo
  reconectar.
