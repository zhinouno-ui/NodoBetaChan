' Abre el panel del encargado. Si el servidor no esta andando, lo levanta primero.
Option Explicit
Dim sh, fso, dir, x, anda, i
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)

Function Responde()
  On Error Resume Next
  Dim h
  Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  h.setTimeouts 1000, 1000, 1000, 1500
  h.open "GET", "http://127.0.0.1:8791/api/estado", False
  h.send
  Responde = (Err.Number = 0 And h.status = 200)
  Err.Clear
End Function

If Not Responde() Then
  If fso.FileExists(dir & "\detener.flag") Then fso.DeleteFile dir & "\detener.flag", True
  sh.Run "wscript.exe """ & dir & "\iniciar.vbs""", 0, False
  For i = 1 To 20
    WScript.Sleep 500
    If Responde() Then Exit For
  Next
End If
' El icono al lado del reloj, por si lo habian cerrado (no se duplica).
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\bandeja.ps1""", 0, False
sh.Run "http://127.0.0.1:8791/"
