; NODO Celulares — instalador para la PC del encargado.
; Compilar con:  makensis /INPUTCHARSET UTF8 instalador\nodo-celulares.nsi   (desde la carpeta del proyecto)
Unicode true
!include "MUI2.nsh"

!define NOMBRE "NODO Celulares"
!define VERSION "0.1.5"
!define CLAVE_DESINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\NodoCelulares"

Name "${NOMBRE}"
OutFile "NODO-Celulares-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\NodoCelulares\programa"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${NOMBRE} ${VERSION}"

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Abrir ${NOMBRE} ahora"
!define MUI_FINISHPAGE_RUN_FUNCTION Abrir
!define MUI_WELCOMEPAGE_TEXT "Esto instala ${NOMBRE} en esta PC.$\r$\n$\r$\nDeja los celulares conectados a esta PC visibles para los operadores de NODO con un enlace. Arranca solo con Windows y se vuelve a levantar si se cae.$\r$\n$\r$\nAntes de seguir, cerrá cualquier otro programa que muestre los celulares en el navegador (el panel viejo de Teléfonos)."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Function Abrir
  ExecShell "" "$INSTDIR\abrir.vbs"
FunctionEnd

Section "Programa"
  ; Si ya estaba instalado y andando, se apaga para poder reemplazar los archivos.
  IfFileExists "$INSTDIR\app\detener.js" 0 sin_previo
    nsExec::Exec '"$INSTDIR\bin\node.exe" "$INSTDIR\app\detener.js"'
    Sleep 2500
  sin_previo:

  SetOutPath "$INSTDIR"
  File "..\iniciar.vbs"
  File "..\abrir.vbs"
  File "..\bandeja.ps1"
  SetOutPath "$INSTDIR\bin"
  File "..\bin\node.exe"
  File /nonfatal "..\bin\cloudflared.exe"
  ; adb oficial de Google: sólo se usa si la PC no tiene otro (Vysor, el panel de Teléfonos, platform-tools).
  SetOutPath "$INSTDIR\bin\adb"
  File "..\bin\adb\*.*"
  SetOutPath "$INSTDIR\app"
  File /r "..\app\*.*"
  SetOutPath "$INSTDIR\pantallas"
  File /r "..\pantallas\*.*"
  ; Estados de WhatsApp: la galería de flyers por turno (sus datos van en ...\NodoCelulares\datos\estados).
  SetOutPath "$INSTDIR\estados"
  File /r "..\estados\*.*"
  Delete "$INSTDIR\detener.flag"

  ; Arranca con Windows (oculto, con su vigilante).
  CreateShortcut "$SMSTARTUP\${NOMBRE}.lnk" "$SYSDIR\wscript.exe" '"$INSTDIR\iniciar.vbs"'
  ; Accesos en el menú Inicio.
  CreateDirectory "$SMPROGRAMS\${NOMBRE}"
  CreateShortcut "$SMPROGRAMS\${NOMBRE}\${NOMBRE}.lnk" "$SYSDIR\wscript.exe" '"$INSTDIR\abrir.vbs"'
  CreateShortcut "$SMPROGRAMS\${NOMBRE}\Detener ${NOMBRE}.lnk" "$INSTDIR\bin\node.exe" '"$INSTDIR\app\detener.js"'
  CreateShortcut "$SMPROGRAMS\${NOMBRE}\Desinstalar.lnk" "$INSTDIR\desinstalar.exe"
  CreateShortcut "$DESKTOP\${NOMBRE}.lnk" "$SYSDIR\wscript.exe" '"$INSTDIR\abrir.vbs"'

  WriteUninstaller "$INSTDIR\desinstalar.exe"
  WriteRegStr HKCU "${CLAVE_DESINST}" "DisplayName" "${NOMBRE}"
  WriteRegStr HKCU "${CLAVE_DESINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${CLAVE_DESINST}" "Publisher" "NODO"
  WriteRegStr HKCU "${CLAVE_DESINST}" "UninstallString" '"$INSTDIR\desinstalar.exe"'
  WriteRegDWORD HKCU "${CLAVE_DESINST}" "NoModify" 1
  WriteRegDWORD HKCU "${CLAVE_DESINST}" "NoRepair" 1

  ; Lo deja andando ya, sin esperar al próximo inicio de Windows.
  Exec '"$SYSDIR\wscript.exe" "$INSTDIR\iniciar.vbs"'
SectionEnd

Section "Uninstall"
  nsExec::Exec '"$INSTDIR\bin\node.exe" "$INSTDIR\app\detener.js"'
  Sleep 2500
  Delete "$SMSTARTUP\${NOMBRE}.lnk"
  Delete "$DESKTOP\${NOMBRE}.lnk"
  RMDir /r "$SMPROGRAMS\${NOMBRE}"
  ; Los datos (nombres, marcas y la clave del enlace) quedan en ...\NodoCelulares\datos.
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${CLAVE_DESINST}"
SectionEnd
