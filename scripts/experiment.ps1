# Clone To - experimento de lanzamiento de Claude (Microsoft Store).
# Prueba 5 formas de abrir una instancia SEPARADA y escribe el resultado en:  %APPDATA%\Clone To\experimento.txt
# No toca tu Claude normal: solo cierra los procesos que este script mismo abre (los que usan carpetas temporales).
# Uso:  powershell -ExecutionPolicy Bypass -File .\scripts\experiment.ps1
$ErrorActionPreference = 'Continue'
$outDir = Join-Path $env:APPDATA 'Clone To'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$out = Join-Path $outDir 'experimento.txt'
$script:lines = New-Object System.Collections.Generic.List[string]
function L([string]$t) { $script:lines.Add($t); Write-Host $t }
function Save { Set-Content -LiteralPath $out -Value $script:lines -Encoding UTF8 }

function ClaudeMain { @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'Claude.exe' -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { ('  pid {0}: {1}' -f $_.ProcessId, $_.CommandLine) }) }
function ProcsWith([string]$s) { @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($s) }) }
function Cleanup([string]$s, $pidList) {
  foreach ($p in (ProcsWith $s)) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop } catch {} }
  foreach ($id in $pidList) { if ($id) { & taskkill.exe /PID $id /T /F 2>&1 | Out-Null } }
}
function Tree([string]$d) { if (Test-Path -LiteralPath $d) { (Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue | Select-Object -First 20 | ForEach-Object { $_.Name }) -join ', ' } else { '(no existe)' } }
function Fresh([string]$d) { if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue }; New-Item -ItemType Directory -Force -Path $d | Out-Null }

L ('=== Clone To experimento  ' + (Get-Date -Format s) + ' ===')
L ('PowerShell ' + $PSVersionTable.PSVersion + ' | usuario ' + $env:USERNAME)

# ---------- 0. Informacion del paquete ----------
L "`n[0] Paquete de Claude"
$pkg = Get-AppxPackage | Where-Object { $_.Name -eq 'Claude' } | Select-Object -First 1
if (-not $pkg) { L 'No se encontro el paquete Claude de la Store.'; Save; return }
$fam = $pkg.PackageFamilyName
L ('InstallLocation: ' + $pkg.InstallLocation)
L ('Version: ' + $pkg.Version + ' | familia: ' + $fam)
$aumid = $null
$sa = Get-StartApps | Where-Object { $_.AppID -like ($fam + '!*') } | Select-Object -First 1
if ($sa) { $aumid = $sa.AppID }
L ('AUMID: ' + $aumid)
$exe = $null
try {
  $m = Get-AppxPackageManifest $pkg
  foreach ($a in @($m.Package.Applications.Application)) { L ('Aplicacion Id=' + $a.Id + ' Executable=' + $a.Executable); if (-not $exe -and $a.Executable) { $exe = Join-Path $pkg.InstallLocation $a.Executable } }
  foreach ($n in $m.SelectNodes("//*[local-name()='ExecutionAlias']")) { L ('Alias de ejecucion: ' + $n.GetAttribute('Alias')) }
} catch { L ('ERROR manifiesto: ' + $_.Exception.Message) }
if (-not $exe) { $exe = Join-Path $pkg.InstallLocation 'app\Claude.exe' }
L ('Exe: ' + $exe + ' | existe: ' + (Test-Path -LiteralPath $exe))
$aliasFiles = @(Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps') -Filter '*laude*' -ErrorAction SilentlyContinue)
L ('Alias en WindowsApps: ' + (($aliasFiles | ForEach-Object { $_.FullName }) -join ' ; '))
L 'Procesos principales de Claude ANTES:'; ClaudeMain | ForEach-Object { L $_ }
Save

$root = Join-Path $env:TEMP 'cloneto-exp'
Fresh $root

# ---------- A. Activacion de la app empaquetada con argumentos ----------
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IApplicationActivationManager { int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appUserModelId, [MarshalAs(UnmanagedType.LPWStr)] string arguments, int options, out uint processId); }
[ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")] class ApplicationActivationManager {}
public static class CloneToActivator { public static uint Run(string aumid, string args){ var m=(IApplicationActivationManager)new ApplicationActivationManager(); uint pid; m.ActivateApplication(aumid,args,0,out pid); return pid; } }
'@ -ErrorAction SilentlyContinue

function RunActivation([string]$label, [string]$dir, [string]$argText) {
  L "`n[$label] Activacion con argumentos: $argText"
  Fresh $dir
  try { $apid = [CloneToActivator]::Run($aumid, $argText); L ('  activada, pid devuelto: ' + $apid) } catch { L ('  ERROR al activar: ' + $_.Exception.Message) }
  Start-Sleep -Seconds 12
  $pw = ProcsWith $dir
  L ('  procesos con la carpeta del clon en su linea de comandos: ' + $pw.Count)
  foreach ($p in ($pw | Select-Object -First 3)) { L ('    pid ' + $p.ProcessId + ': ' + $p.CommandLine) }
  L ('  contenido de la carpeta: ' + (Tree $dir))
  L '  procesos principales de Claude ahora:'; ClaudeMain | ForEach-Object { L $_ }
  Cleanup $dir @()
  Save
}
RunActivation 'A1' (Join-Path $root 'A1') ('--user-data-dir=' + (Join-Path $root 'A1'))
$spaceDir = Join-Path $root 'A2 con espacio'
RunActivation 'A2' $spaceDir ('"--user-data-dir=' + $spaceDir + '"')

# ---------- B. Ejecutable directo con --user-data-dir ----------
L "`n[B] Ejecutable directo con --user-data-dir"
$dirB = Join-Path $root 'B'; Fresh $dirB
$bpid = $null
try { $p = Start-Process -FilePath $exe -ArgumentList ('--user-data-dir=' + $dirB) -PassThru -ErrorAction Stop; $bpid = $p.Id; L ('  iniciado pid ' + $bpid) } catch { L ('  ERROR: ' + $_.Exception.Message) }
Start-Sleep -Seconds 12
$pw = ProcsWith $dirB
$balive = $false; if ($bpid) { $balive = [bool](Get-Process -Id $bpid -ErrorAction SilentlyContinue) }
L ('  procesos con la carpeta: ' + $pw.Count + ' | pid inicial vivo: ' + $balive)
L ('  contenido: ' + (Tree $dirB))
Cleanup $dirB @($bpid); Save

# ---------- C / D. Ejecutable directo con carpetas de usuario redirigidas ----------
function RunIsolated([string]$label, [string]$dir, [bool]$withArg) {
  $extraTxt = ' (sin --user-data-dir)'; if ($withArg) { $extraTxt = ' + --user-data-dir' }
  L ("`n[$label] Ejecutable directo con APPDATA/LOCALAPPDATA/USERPROFILE redirigidos" + $extraTxt)
  Fresh $dir
  foreach ($s in 'Roaming', 'Local', 'Home', 'profile') { New-Item -ItemType Directory -Force -Path (Join-Path $dir $s) | Out-Null }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $exe; $psi.WorkingDirectory = Split-Path $exe; $psi.UseShellExecute = $false
  if ($withArg) { $psi.Arguments = '--user-data-dir=' + (Join-Path $dir 'profile') }
  $psi.EnvironmentVariables['APPDATA'] = (Join-Path $dir 'Roaming')
  $psi.EnvironmentVariables['LOCALAPPDATA'] = (Join-Path $dir 'Local')
  $psi.EnvironmentVariables['USERPROFILE'] = (Join-Path $dir 'Home')
  $psi.EnvironmentVariables['HOME'] = (Join-Path $dir 'Home')
  $id = $null
  try { $p = [System.Diagnostics.Process]::Start($psi); $id = $p.Id; L ('  iniciado pid ' + $id) } catch { L ('  ERROR: ' + $_.Exception.Message) }
  Start-Sleep -Seconds 12
  $ialive = $false; if ($id) { $ialive = [bool](Get-Process -Id $id -ErrorAction SilentlyContinue) }
  L ('  pid inicial vivo: ' + $ialive)
  L ('  profile: ' + (Tree (Join-Path $dir 'profile')))
  L ('  Roaming: ' + (Tree (Join-Path $dir 'Roaming')))
  L ('  Local:   ' + (Tree (Join-Path $dir 'Local')))
  Cleanup $dir @($id); Save
}
RunIsolated 'C' (Join-Path $root 'C') $true
RunIsolated 'D' (Join-Path $root 'D') $false

# ---------- E. Alias de ejecucion ----------
if ($aliasFiles.Count -gt 0) {
  L "`n[E] Alias de ejecucion: $($aliasFiles[0].FullName)"
  $dirE = Join-Path $root 'E'; Fresh $dirE
  try { $p = Start-Process -FilePath $aliasFiles[0].FullName -ArgumentList ('--user-data-dir=' + $dirE) -PassThru -ErrorAction Stop; L ('  iniciado pid ' + $p.Id) } catch { L ('  ERROR: ' + $_.Exception.Message) }
  Start-Sleep -Seconds 12
  L ('  procesos con la carpeta: ' + (ProcsWith $dirE).Count + ' | contenido: ' + (Tree $dirE))
  Cleanup $dirE @()
}

L "`nProcesos principales de Claude AL FINAL (tu Claude normal debe seguir aqui):"; ClaudeMain | ForEach-Object { L $_ }
Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
Save
Write-Host "`nListo. Resultado guardado en: $out" -ForegroundColor Cyan
