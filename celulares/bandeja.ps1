# NODO Celulares: ícono al lado del reloj de Windows.
# Doble clic abre el panel. Clic derecho: abrir, copiar el enlace para los operadores, detener.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$raiz = Split-Path -Parent $MyInvocation.MyCommand.Path
$creado = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\NodoCelularesBandeja', [ref]$creado)
if (-not $creado) { exit }

function New-IconoNodo([string]$color) {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $cuerpo = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($color))
  $oscuro = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 18, 24, 21))
  $g.FillRectangle($cuerpo, 8, 1, 16, 30)
  $g.FillRectangle($oscuro, 10, 4, 12, 21)
  $g.FillEllipse($oscuro, 14, 26, 4, 4)
  $g.Dispose()
  return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
function Get-EstadoNodo {
  try { return Invoke-RestMethod -Uri 'http://127.0.0.1:8791/api/estado' -TimeoutSec 3 } catch { return $null }
}
function Open-PanelNodo { Start-Process 'http://127.0.0.1:8791/' }

$iconoOk = New-IconoNodo '#25b864'
$iconoEspera = New-IconoNodo '#8a8f8c'
$bandeja = New-Object System.Windows.Forms.NotifyIcon
$bandeja.Icon = $iconoEspera
$bandeja.Text = 'NODO Celulares · arrancando'
$bandeja.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$itAbrir = $menu.Items.Add('Abrir NODO Celulares')
$itAbrir.Font = New-Object System.Drawing.Font($itAbrir.Font, [System.Drawing.FontStyle]::Bold)
$itAbrir.add_Click({ Open-PanelNodo })
$itCopiar = $menu.Items.Add('Copiar el enlace para los operadores')
$itCopiar.add_Click({
  $e = Get-EstadoNodo
  $enlace = $null
  if ($e -and $e.enlaces) {
    $enlace = @($e.enlaces | Where-Object { $_.tipo -eq 'internet' })[0]
    if (-not $enlace) { $enlace = @($e.enlaces)[0] }
  }
  if ($enlace) {
    [System.Windows.Forms.Clipboard]::SetText([string]$enlace.url)
    $bandeja.ShowBalloonTip(2500, 'NODO Celulares', 'Enlace copiado. Pegalo donde lo necesites.', [System.Windows.Forms.ToolTipIcon]::Info)
  } else {
    $bandeja.ShowBalloonTip(2500, 'NODO Celulares', 'Todavía está arrancando. Probá en unos segundos.', [System.Windows.Forms.ToolTipIcon]::Warning)
  }
})
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$itDetener = $menu.Items.Add('Detener NODO Celulares')
$itDetener.add_Click({
  $r = [System.Windows.Forms.MessageBox]::Show('Los operadores dejan de ver los celulares hasta que lo vuelvas a abrir desde el escritorio. ¿Detener?', 'NODO Celulares', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
  if ($r -ne [System.Windows.Forms.DialogResult]::Yes) { return }
  Start-Process -FilePath "$raiz\bin\node.exe" -ArgumentList "`"$raiz\app\detener.js`"" -WindowStyle Hidden -Wait
  $bandeja.Visible = $false
  [System.Windows.Forms.Application]::Exit()
})
$bandeja.ContextMenuStrip = $menu
$bandeja.add_DoubleClick({ Open-PanelNodo })

# Cada 10 segundos: color y cantidad de celulares. Si lo detuvieron desde el menú Inicio, el ícono se va.
function Update-BandejaNodo {
  if (Test-Path "$raiz\detener.flag") {
    $bandeja.Visible = $false
    [System.Windows.Forms.Application]::Exit()
    return
  }
  $e = Get-EstadoNodo
  if ($e) {
    $n = @($e.celulares | Where-Object { $_.conectado }).Count
    $bandeja.Icon = $iconoOk
    if ($n -eq 1) { $bandeja.Text = 'NODO Celulares · 1 celular conectado' } else { $bandeja.Text = "NODO Celulares · $n celulares conectados" }
  } else {
    $bandeja.Icon = $iconoEspera
    $bandeja.Text = 'NODO Celulares · arrancando'
  }
}
$reloj = New-Object System.Windows.Forms.Timer
$reloj.Interval = 10000
$reloj.add_Tick({ Update-BandejaNodo })
$reloj.Start()
Update-BandejaNodo
[System.Windows.Forms.Application]::Run()
$bandeja.Dispose()
