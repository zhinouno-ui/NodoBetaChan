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

## Acceso desde NODO por perfil de oficina

Las PCs de caja no abren ADB. El acceso nuevo usa el enlace tokenizado del perfil que copia NODO Celulares
en la PC encargada. El servidor de la encargada valida ese token y limita la lista y las operaciones a los
teléfonos asignados al perfil.

NODO puede leer `tailscale status --json` de la propia PC para reconocer los peers online con etiquetas
`tag:nova-pc` o `tag:nova-hub`; no busca equipos ni sondea la red. Las filas antiguas de
`celulares_oficinas` también pueden seguir usando el servidor existente `ws-scrcpy` en el puerto 8000,
pero sólo si la dirección coincide con uno de esos peers. Ese servidor crudo no filtra celulares por
perfil: si un mismo equipo publica teléfonos de varias oficinas, se debe usar el enlace tokenizado de
NODO Celulares para conservar la separación.

## Sin verificar todavía

- **Prueba con un celular real**: que la imagen aparezca en la galería, el Compartir con varias imágenes
  y el portapapeles. Esta PC (PCGAMERRR) no tiene celulares. La prueba se hace donde haya uno en ADB.
- Que las PCs de operador lleguen a la PC del encargado (red de la oficina, o la dirección 100.x en el
  caso de Juan).
- Cómo está conectado cada celular en la PC del encargado (cable o Wi-Fi). De eso depende cómo
  reconectar.

## Perfiles por oficina y enlace directo (16/12)

La PC del encargado sigue siendo la que tiene ADB y levanta el servidor de celulares. Las PCs donde corre
NODO reciben un enlace por oficina; no necesitan tener teléfonos conectados ni instalar ADB.

- En el panel local del encargado se crean oficinas, se asigna cada celular a una oficina o se deja
  **Sin asignar**, y se copia el enlace de esa oficina. Cada enlace tiene su propio token estable; al
  renovarlo, el anterior deja de servir. Se muestran direcciones de las interfaces activas, incluida la de
  Tailscale si Windows ya la tiene levantada; el panel la destaca y deja copiarla con un botón directo.
  No se buscan otros equipos de la red.
- Si la configuración anterior no tenía perfiles, al iniciar se crea **General** y se le asignan los
  celulares que ya conocía el programa. Las claves y asignaciones quedan en
  `%LOCALAPPDATA%\NodoCelulares\datos\config.json`. El enlace global anterior `?k=` sigue en el panel
  para integraciones antiguas; NODO no lo acepta como enlace nuevo de oficina.
- El servidor revisa la asignación al entregar la lista, abrir una pantalla, ejecutar WhatsApp y entrar a
  Estados. Cada oficina ve y opera solo las líneas de Estados cuyos celulares están asignados a su perfil.
  La asignación de celulares a esas líneas se hace desde la PC del encargado: así una oficina no puede
  reasignar el ID persistente de línea ni modificar turnos de otra. La biblioteca de flyers sigue siendo
  compartida y se administra desde esa PC.
- Wi-Fi Android 11+: en el panel se escribe la dirección y puerto de **Emparejar dispositivo con código**
  junto con el código de seis números. Luego el programa busca el celular; si no se conectó aún, se copia
  el puerto de **Depuración inalámbrica** al campo indicado y se toca **Conectar depuración inalámbrica**.
  El campo IP:puerto anterior sigue disponible para TCP/IP ya configurado y celulares ya emparejados.
- En NODO se pega el enlace tokenizado del perfil que copió el encargado desde la ventana **📱 Celulares** la primera vez o
  cuando el enlace deja de responder. NODO lo guarda localmente para el código de esa oficina y vuelve a
  pedirlo si se cae; no requiere que haya celulares en la PC del cajero. La configuración anterior del
  Encargado conserva sus perfiles/asignaciones en `%LOCALAPPDATA%\NodoCelulares\datos\config.json`; al
  generar enlaces usa la interfaz Tailscale activa si está disponible. NODO también puede reutilizar una
  URL antigua `ws-scrcpy` en `:8000` que ya estuviera guardada para esa oficina, localmente o en la fila SQL,
  sólo si coincide con un peer online de las etiquetas permitidas. Si ese peer comparte celulares entre
  oficinas, hace falta el enlace tokenizado del perfil para filtrarlos.
- No se cambió la tabla ni las RPC de Supabase para crear perfiles. Esta pasada no se probó con teléfonos
  reales ni haciendo conexiones a la red; falta que Juan compruebe el emparejamiento y que otra PC abra
  cada enlace por Tailscale.

### Probado el 16/12 en esta PC (sólo 127.0.0.1, sin celulares)

- NODO contra la app del encargado: un enlace global, uno de ws-scrcpy pelado o uno con la clave
  vieja no se aceptan; el de perfil sí. Cada oficina abre en su propia sesión y el enlace queda guardado
  por oficina. Al renovar el enlace en la PC del encargado, a los ~30 s NODO avisó la caída una sola vez y
  pidió otro.
- La oficina ve el nombre de su perfil (no el de la PC) y en Estados sólo Hoy, Semana y Galería. Celulares
  y Ajustes de la galería quedan para la PC del encargado; pedirlos a mano da 403.
- `tests/celulares.test.cjs` cubre la validación de los enlaces de perfil descrita en esa prueba. Los módulos
  viejos que abrían ws-scrcpy directamente se quitaron. Ahora NODO consulta su propio `tailscale status --json`
  sólo para reconocer peers online con etiquetas permitidas y validar compatibilidad con una URL antigua ya
  configurada por oficina; no sondea peers ni asigna automáticamente sus celulares a una oficina. Para
  separar teléfonos se sigue usando el enlace tokenizado que genera la app del encargado.

### Falta para usarlo entre dos PCs

- **Firewall de Windows**: el instalador es por usuario y no crea regla; el portero escucha en todas las
  redes (8790). La primera vez Windows puede pedir permiso para Node.js, y sin ese permiso la otra PC no
  llega. Alternativa sin firewall: `tailscale serve` hacia 127.0.0.1:8790 (necesita HTTPS activado en la
  tailnet).
- **bin/cloudflared.exe no está**: sin él no hay enlace "Desde cualquier lugar"; entre redes distintas
  hoy sólo sirve Tailscale.
- **Si en la PC del encargado ya corre otro ws-scrcpy** (el de la encargada, puerto 8000): los dos usan el
  mismo ADB y el mismo servidor en el celular. No se probó si conviven.
- Con celulares reales: emparejar por Wi-Fi, que cada oficina vea sólo sus 10, pegar y copiar.

## Cambiar, desconectar o apagar los celulares de una oficina (21/12)

NODO abre dos clases de enlace:

| | El de siempre | NODO Celulares |
|---|---|---|
| Qué es | el "Teléfonos" que la encargada ya tiene andando (ws-scrcpy) | el programa de `celulares/`, en la PC del encargado |
| Enlace | `http://100.x.x.x:8000/` | el de la oficina, `http://100.x.x.x:8790/?p=…&k=…` |
| Celulares | todos los de esa PC; en NODO se elige cuáles se ven | sólo los que el encargado asignó a la oficina |
| Clave | no tiene | una por oficina |
| Botones del retiro, la carga y la línea caída | abren la pantalla del celular; la app la abre el operador | abren la pantalla con la app ya abierta |
| Estados de WhatsApp | sí, los pone NODO: los flyers quedan en la PC del operador | sí: los flyers quedan en la PC del encargado y los ven todas sus oficinas |

No sirve el enlace general de NODO Celulares (`?k=` sin oficina), porque ve todos los celulares. El de la oficina se
copia en NODO Celulares → *Perfiles y enlaces por oficina* → **Copiar recomendado** (0.1.6 o más nuevo).

Qué manda, en este orden, cada vez que se toca **📱 Celulares**:

1. **El servidor** (`celulares_oficinas`, la leen `panel_get_celulares` y `admin_set_celulares`):
   - fila con `habilitado = false` → la oficina está **apagada**: NODO no abre y dice "Los celulares de esta oficina están apagados desde el admin".
   - fila con `habilitado = true` y `enlace` → es el enlace de esa oficina en todas sus PCs, y es **el único**: si no contesta, NODO avisa y no busca otro (así no termina en los celulares de otra oficina). El operador no lo puede cambiar desde 🔁. El `enlace` puede llevar el nombre de la máquina de Tailscale en vez de la IP (`http://desktop-abc123e/?p=…&k=…`): NODO lo traduce con el Tailscale de esa PC y usa el puerto 8790.
   - sin fila → sigue con lo de la PC.
2. **El enlace guardado en esa PC** (`%APPDATA%\nodo-operativo\celulares-oficinas.json`), pegado al tocar 📱 o con 🔁.
3. **Sin enlace, busca por Tailscale** una PC con el "Teléfonos" (`:8000`):
   - si dos o más de sus celulares llevan el nombre de billeteras de la oficina ("DEMONTE1" ↔ "DEMONTE MP"), la usa y la guarda. Los nombres de líneas no cuentan: PRINCIPAL 1 hay en todas las oficinas;
   - si no alcanza para estar seguro, pregunta una vez "¿Estos son los celulares de P4?" con los nombres;
   - si hay varias PCs y ninguna se reconoce, pide el enlace. Al operador nunca se le muestra una lista de PCs.

En NODO:
- **Clic derecho en 📱 Celulares** (un solo botón en la barra): muestra a qué PC se conecta. Pegar otro enlace lo cambia; dejarlo vacío y Guardar lo **desconecta** y cierra la lista y los celulares abiertos; después no se vuelve a conectar solo hasta que peguen otro. Si la encargada asignó el enlace en el servidor, no deja cambiarlo y dice que se lo pidan a ella. Si se pega sin `http://`, se completa.


### El enlace de siempre, `:8000` (26/12)

Del 21 al 26/12 NODO lo rechazó ("Ese enlace es del sistema viejo") y en P4 no se podía usar nada. Fue un error
nuestro: Juan se había quejado de lo que andaba mal ahí adentro (Ctrl hacía zoom, no se podía copiar), y en vez de
arreglarlo se prohibió el enlace. Ahora se abre y lo que andaba mal se arregla del lado de NODO; en la PC de la
encargada no se instala ni se cambia nada.

- `main/celulares-telefonos.js`: reconoce ese servidor y lee su lista (cliente WebSocket propio, sin librerías).
- `main/celulares-telefonos-preload.js`: lo que NODO pone encima de la página de ella.
  - **Lista**: los celulares por nombre, buscar, *Reconectar* (usa `/gw-reconnect-caidos`, de la encargada) y *Elegir
    cuáles se ven* (queda en `celulares-elegidos.json`; el servidor no sabe de oficinas, así que es un filtro de
    NODO, no un permiso). Si la lista no llega en 10 segundos se saca lo de NODO y queda la página original.
  - **Cada celular en su ventana**: Ctrl no hace zoom, el teclado de la PC escribe en el celular, Ctrl+V pega, lo que
    se copia en el celular queda copiado en la PC. Si la ventana no está en uso no pisa el portapapeles: lo ofrece con
    un botón. En los Samsung `R92X` pega letra por letra, como hacía la página de la encargada.
- **Se vuelve a conectar solo**, sin pedir otro enlace: si se apaga la PC, si el celular se desconecta o si vuelve por
  Wi-Fi con otro nombre interno.
- El enlace se puede pegar de cualquier forma: con o sin `http://`, sin el puerto, o el de la pantalla de un celular.
- Lo que no puede: abrir apps. Ese servidor sólo pasa la pantalla y los toques.

Probado el 26 y el 29/12 en esta PC contra la página **original** de ws-scrcpy (sin nuestros parches) y un servidor que
contesta como el de la encargada. El 29/12 Juan lo usó en P4 con los celulares de verdad y anda.

### Los Estados en esa misma ventana (29/12)

Juan lo pidió el 4/12 (el gestor de Estados tiene que estar en Celulares de NODO y lo maneja el operador: elegir, copiar,
cambiar, agregar, aprobar lo que manda un celular), el 21/12 y el 29/12. Con el enlace de siempre la ventana muestra ahora
los celulares **con sus flyers del turno**, y un solo botón principal por celular: **Publicar**.

**Cómo se usa**

1. *Subir flyers*. NODO los reparte entre los celulares y los turnos de la semana.
2. *Publicar* en un celular. Se abre su pantalla al lado y, en el celular, una página de NODO con los flyers y el menú
   Compartir ya abierto. Ahí: **WhatsApp → Mi estado → enviar**.
3. *Ya está publicado* (o "Sí, ya está publicado" en el celular). La pantalla se cierra y queda lugar para el siguiente.

- "Mandado" y "publicado" son dos cosas: desde NODO no se puede ver si WhatsApp lo subió, lo confirma una persona.
- En el ⋯ de cada celular: cambiar los flyers, poner los mismos en todos, marcar o volver atrás, ver la semana, traer
  fotos de ese celular (quedan "Para aprobar" en Galería) y que ese celular no suba estados.
- Suben estados los que se llaman PRINCIPAL o SOPORTE. Los de billeteras quedan en "Otros celulares"; se cambia con ⋯.
- Muestra el turno en curso. De madrugada es el de anoche, no la noche que viene.
- El celular acepta JPG, PNG, WEBP, GIF, MP4 y WEBM, hasta 48 MB por turno. Otro archivo no entra a la galería y NODO dice por qué; si es la suma del turno, lo dice al publicar.

**Cómo está hecho**

- Es el mismo programa de NODO Celulares (`celulares/estados`), con `NC_MODO=nodo`: sin ADB, sin vincular PCs y con cada
  celular de la lista como una línea. `main/celulares-estados.js` lo corre en la PC del operador, en un proceso aparte y
  **sólo mientras la ventana está abierta** (unos 60 MB; en reposo no usa procesador). Escucha en 127.0.0.1 y pide una
  llave nueva cada vez. Entra por `celulares/estados/nodo.js`, que no deja abrir dos veces la misma carpeta (dos NODO en la
  misma PC se pisarían). Los flyers quedan en `%APPDATA%\nodo-operativo\celulares-estados\<oficina>`; no van a Supabase.
- `public/telefonos.js` es la pantalla. `public/en-el-celular.js` es la llegada al celular.
- El servidor de la encargada está compilado sin archivos ni consola (medido el 16/12): no se le puede mandar una foto. Lo
  que sí deja es llegar a un puerto del celular (`proxy-adb`, el canal de la pantalla). Por ahí NODO le habla al navegador
  del celular con el mismo protocolo que las herramientas de Chrome: abre **una** pestaña propia
  (`https://estados.nodo.invalid`, que contesta NODO), y al terminar la cierra. No instala nada ni toca las otras pestañas.
- Anda con Chrome y con Samsung Internet. Si el navegador no se abre solo (celular bloqueado, otro navegador), la tarjeta
  pide abrir Chrome y sigue sola. Si no se puede, ofrece *Probar de nuevo*, *Lo publiqué a mano* y *Copiar el detalle*
  (los pasos con su tiempo: con eso se averigua qué pasó).
- Ese servidor anota una conexión nueva por cada intento con los celulares que se llaman "… (2)" (no reconoce la que ya
  tiene, por el espacio). Por eso NODO insiste poco.
- Si el programa se corta, se levanta solo y conserva todo; a la cuarta vez en 10 minutos queda la lista de celulares y lo
  dice. Volver a tocar 📱 Celulares lo intenta de nuevo.
- Límite: los flyers son **de cada PC**. Si una oficina usa NODO en dos PCs, cada una tiene los suyos.

Probado el 29/12: el recorrido entero con el servidor **original** de ws-scrcpy (compilado como el de la encargada) y un
Chrome de verdad haciendo de celular. Juan lo usó ese día en P4. **Sin confirmar**: qué navegador tiene cada celular y cómo
toma WhatsApp varias fotos juntas en "Mi estado".

### Una carpeta distinta cada día (29/12)

Pedido de Juan: "una rotación entre carpetas de estados por día: una de explicación del panel, otra de flyers comunes y otra
de premios". Se prende en **Galería → Una carpeta distinta cada día**. Un botón crea las tres carpetas; se les suben los
flyers y listo. Cada día le toca a una, en el orden de la lista, y se ve en Celulares ("hoy toca …") y en Semana.

- Los flyers de la carpeta del día van primero. Si no alcanzan para todos los turnos, se reparten para que cada turno
  arranque con uno y se completa con los de las otras. Con 3 turnos de 3 flyers, 9 por carpeta alcanzan para el día entero.
- Una carpeta sin flyers no cuenta. Si una sólo va ciertos días o fechas, ese día le toca a la que sigue.
- *Que le toque hoy* cambia también el turno que está en curso. Nunca toca lo ya mandado, publicado o puesto a mano.
- Las carpetas obligatorias (eventos) siguen saliendo siempre, aparte de esto.
- Apagado, sale todo mezclado como antes. El orden queda guardado.
- Está en `lib/rotacion.js` (`ordenPorDia`, `carpetaDelDia`) y `POST /api/nodo/por-dia`. En NODO Celulares, el de la PC del
  encargado, no aparece y no cambia nada.

### Qué billetera hay en cada celular (29/12)

Arriba de la ventana están las billeteras de la oficina como figuran en Chunior: nombre, titular, en qué celular está y cuál
**recibe ahora** (la que ve el jugador). Tocar una abre la pantalla de su celular y dice qué app abrir y a nombre de quién.
NODO la reconoce por el nombre; si no puede, pide elegir el celular una vez (*Falta 1: elegir su celular*) y lo recuerda en
`celulares-elegidos.json`, el mismo archivo que usa el cartel Aprobar. Las cuentas internas de Chunior (error, referidos,
promos) no aparecen.

## Para qué se abre cada celular desde NODO (21/12)

Los celulares de la oficina sirven para pagar retiros desde la billetera, mirar a nombre de quién está una cuenta,
ver si entró una carga y atender las líneas de WhatsApp. NODO abre el celular que corresponde con la app abierta:

- **Ventana Aprobar, retiro → "📱 Abrir billetera y copiar el alias"**: copia el alias/CBU del jugador y abre, en el
  celular de la billetera elegida en *Billetera destino*, Mercado Pago (o Ualá, según el nombre de la billetera). En
  la pantalla del celular: tocar el campo y Ctrl+V.
- **Ventana Aprobar, carga → "📱 Ver en la billetera si entró"**: abre la billetera donde entró la plata.
- **Aviso de líneas de WhatsApp caídas → "📱 Abrir celular"**: abre WhatsApp en el celular de esa línea.
- En la lista de NODO Celulares, cada celular tiene **Ver pantalla** y, según la marca que le puso el encargado,
  **WhatsApp** (Principal), **Billetera** (Billetera) o los dos (sin marca).

Qué celular: el que tiene el mismo nombre ("DEMONTE MP" → "DEMONTE1", la línea "PRINCIPAL 4" → "PRINCIPAL 4"). Si
no coincide, NODO **no adivina** (abrir otra billetera es pagar desde otra cuenta): pregunta una vez, entre los
celulares de billetera de esa oficina, y lo recuerda (`celulares-elegidos.json`). Clic derecho en el botón vuelve a
preguntar. Hace falta NODO Celulares 0.1.7 (`POST /api/app`); con la 0.1.6 se abre sólo la pantalla.

Pruebas: `tests/celulares.test.cjs`.
