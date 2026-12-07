param([string]$Folder, [string]$Log, [int]$TimeoutSec = 45)
# Carga la extensión sin empaquetar en Chrome usando la accesibilidad de Windows (UI Automation).
$ErrorActionPreference = 'Stop'
function W($m) { try { Add-Content -LiteralPath $Log -Value ("{0} {1}" -f (Get-Date -Format 'HH:mm:ss.fff'), $m) } catch {} }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public class CtWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
'@
$AE = [System.Windows.Automation.AutomationElement]
$TS = [System.Windows.Automation.TreeScope]
function FgTitle { $sb = New-Object System.Text.StringBuilder 512; [void][CtWin]::GetWindowText([CtWin]::GetForegroundWindow(), $sb, 512); $sb.ToString() }
function Find-Win($rx, $cls) {
  $kids = $AE::RootElement.FindAll($TS::Children, [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($k in $kids) { try { if ($k.Current.Name -match $rx -and ((-not $cls) -or $k.Current.ClassName -eq $cls)) { return $k } } catch {} }
  return $null
}
function Find-El($root, $rx, $types) {
  $all = $root.FindAll($TS::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($e in $all) { try {
    $n = $e.Current.Name; if (-not $n -or $n -notmatch $rx) { continue }
    $t = $e.Current.ControlType.ProgrammaticName
    if ((-not $types) -or ($types -contains $t)) { return $e }
  } catch {} }
  return $null
}
function Press($el) {
  $p = $null
  if ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke(); return 'invoke' }
  if ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) { $p.Toggle(); return 'toggle' }
  $el.SetFocus(); Start-Sleep -Milliseconds 150; [System.Windows.Forms.SendKeys]::SendWait(' '); return 'space'
}
function IsOn($el) {
  $p = $null
  if ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) { return ($p.Current.ToggleState -eq 'On') }
  return $null
}
$end = (Get-Date).AddSeconds($TimeoutSec)
function Wait-For($sb, $what) { while ((Get-Date) -lt $end) { $r = & $sb; if ($r) { return $r }; Start-Sleep -Milliseconds 400 }; throw "No apareció: $what" }

W "inicio carpeta=$Folder"
$win = Wait-For { Find-Win '(Extensiones|Extensions)' 'Chrome_WidgetWin_1' } 'ventana de extensiones'
W ("ventana: " + $win.Current.Name)
try { [void][CtWin]::SetForegroundWindow([IntPtr]$win.Current.NativeWindowHandle) } catch {}
Start-Sleep -Milliseconds 800

$dev = Wait-For { Find-El $win '(Modo de desarrollador|Developer mode)' $null } 'interruptor de modo de desarrollador'
$on = IsOn $dev
W ("modo desarrollador: tipo=" + $dev.Current.ControlType.ProgrammaticName + " encendido=$on")
if ($on -ne $true) { W ("pulsa: " + (Press $dev)); Start-Sleep -Milliseconds 1200 }

$btn = Wait-For { Find-El $win '(Cargar descomprimida|Load unpacked)' $null } 'botón Cargar descomprimida'
W ("botón: " + $btn.Current.ControlType.ProgrammaticName)
W ("pulsa: " + (Press $btn))

$dlg = Wait-For { $d = $null; foreach ($c in 'Seleccion|Select|Abrir|Open|Carpeta|Folder') { $d = Find-Win $c '#32770'; if ($d) { break } }; $d } 'diálogo de carpeta'
W ("diálogo: " + $dlg.Current.Name)
Start-Sleep -Milliseconds 600
$edit = Wait-For { Find-El $dlg '.' @('ControlType.Edit') } 'campo de carpeta'
$vp = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
$vp.SetValue($Folder); W 'ruta escrita'
Start-Sleep -Milliseconds 400
$ok = Find-El $dlg '^(Seleccionar carpeta|Select Folder|Seleccionar|Select)$' @('ControlType.Button')
if ($ok) { W ("acepta: " + (Press $ok)) } else { $edit.SetFocus(); [System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); W 'acepta: enter' }
Start-Sleep -Seconds 2
W 'fin'
