# NODO Celulares (`celulares/`)

Parte de NODO que corre en la PC del encargado. Muestra a los operadores de NODO, con un enlace, los celulares conectados a esa PC. También maneja los Estados de WhatsApp: los flyers de cada turno.

- Se instala sin permisos de administrador, en `%LOCALAPPDATA%\NodoCelulares\programa`.
- Arranca con Windows y pone un ícono al lado del reloj (abrir, copiar el enlace, detener).
- Los datos quedan en `%LOCALAPPDATA%\NodoCelulares\datos`: nombres, marcas, la clave del enlace y la galería. Nunca van al repo.

El lado del operador está en este mismo repo: el botón 📱 Celulares en `renderer/core/celulares.js` y la ventana aparte en `main/celulares.js`. NODO puede leer el estado local de Tailscale para reconocer publicadores online con las etiquetas `tag:nova-pc` o `tag:nova-hub`. El encargado comparte el enlace tokenizado del perfil de oficina y NODO lo guarda localmente. NODO también abre el enlace de siempre de la encargada, el "Teléfonos" en `:8000`, que no necesita este programa ni separa celulares por oficina; ahí los Estados los pone NODO, con la carpeta `estados/` de acá corriendo en la PC del operador (ver `docs/CELULARES.md`). Las notas están en `docs/CELULARES.md`.

De esta carpeta, en el instalador de NODO entra sólo `estados/` (`build.files` de `package.json`). Lo demás tiene su propio instalador.

## Carpetas

| Carpeta | Qué es |
|---|---|
| `app/` | Portero (puerto 8790, pide la clave del enlace salvo desde la misma PC), panel de celulares y adb. Levanta y vigila las otras dos partes. |
| `estados/` | Galería de flyers por día, turno y línea. Corre en 127.0.0.1:8787 y se entra por el portero en `/estados/`. Con `NC_MODO=nodo` corre adentro de NODO operativo. |
| `pantallas/ws-scrcpy/` | Pantalla de cada celular. Es [ws-scrcpy](https://github.com/NetrisTV/ws-scrcpy) (MIT) ya compilado, con nuestros cambios. |
| `pantallas/ws-scrcpy-parches.patch` | Nuestros cambios a ws-scrcpy, sobre el commit `cd6cea6`: Ctrl+V pega en el celular, sin la caja "More", sin zoom con Ctrl, se reconecta solo y 960 px. |
| `instalador/nodo-celulares.nsi` | Instalador (NSIS). |
| `bandeja.ps1`, `iniciar.vbs`, `abrir.vbs` | Ícono del reloj, arranque oculto y abrir el panel. |

## Armar el instalador

1. Copiá los programas de terceros, que no van en git:
   - `bin/node.exe`: Node.js 24 para Windows x64, el exe oficial de nodejs.org.
   - `bin/adb/`: de las platform-tools oficiales de Android, copiá `adb.exe`, `AdbWinApi.dll`, `AdbWinUsbApi.dll` y `NOTICE.txt`.
2. Instalá las dependencias de las pantallas:
   ```
   cd pantallas/ws-scrcpy/dist
   npm ci --omit=dev
   ```
3. Compilá con el makensis que trae electron-builder:
   ```
   cd instalador
   "%LOCALAPPDATA%\electron-builder\Cache\nsis\nsis-3.0.4.1\makensis.exe" -INPUTCHARSET UTF8 -V2 nodo-celulares.nsi
   ```
   Sale `instalador/NODO-Celulares-<versión>.exe`. Antes de compilar, subí la versión en `app/servidor.js` y en el `.nsi`.

Para volver a compilar las pantallas:

1. Cloná NetrisTV/ws-scrcpy en el commit `cd6cea6`.
2. Aplicá el parche con `git apply`.
3. Corré `npm install` y después `npm run dist`.
4. Copiá `dist/` a `pantallas/ws-scrcpy/dist/`.

## Versiones

- 0.1.3: instalado de verdad, con el ícono del reloj y su propio adb.
- 0.1.4: los Estados de WhatsApp dentro de la ventana de Celulares. Lo que se manda desde un celular queda "Para revisar" y se aprueba por categoría.
- 0.1.5:
  - Las carpetas nuevas entran en rotación solas.
  - Las fotos nuevas se mezclan en los próximos turnos.
  - "Armar ahora" llena el turno en curso.
- 0.1.6:
  - Perfiles de oficina con enlaces separados y celulares asignables por perfil.
  - Enlaces Tailscale detectados desde las interfaces de red de esta PC, además de direcciones locales y el túnel disponible.
  - Emparejamiento ADB inalámbrico con código para Android 11 o posterior.
- 0.1.7 (21/12):
  - Cada celular abre lo suyo: las líneas (marca Principal) tienen el botón WhatsApp y las billeteras (marca Billetera) el botón Billetera, que abre Mercado Pago, Ualá u otra billetera instalada. Sin marca, los dos.
  - `POST /api/app {serial, app}` abre una app de una lista fija (`APPS` en `app/adb.js`); `/api/whatsapp` sigue andando.
  - NODO usa `abrirEnCelular(serial, app)` de la página para abrir la billetera de un retiro o de una carga, o el WhatsApp de una línea caída.
