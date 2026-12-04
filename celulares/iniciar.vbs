' NODO Celulares: levanta el servidor oculto y lo vuelve a levantar si se cae.
' Se corta solo si existe detener.flag (lo pone el desinstalador o "Detener"),
' o si el servidor sale con codigo 2 (ya hay otro abierto o un puerto ocupado).
Option Explicit
Dim sh, fso, dir, flag, codigo
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
flag = dir & "\detener.flag"
' Icono al lado del reloj (abrir, copiar el enlace, detener). Si ya esta, no se duplica.
If Not fso.FileExists(flag) Then sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\bandeja.ps1""", 0, False
Do
  If fso.FileExists(flag) Then WScript.Quit
  codigo = sh.Run("""" & dir & "\bin\node.exe"" """ & dir & "\app\servidor.js""", 0, True)
  If codigo = 2 Then WScript.Quit
  WScript.Sleep 5000
Loop
