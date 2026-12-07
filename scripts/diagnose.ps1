# Clone To - diagnostico. Uso:  powershell -ExecutionPolicy Bypass -File .\scripts\diagnose.ps1
# Guarda el resultado en diagnostico.txt (junto al proyecto) y lo muestra en pantalla.
$out = Join-Path $PSScriptRoot '..\diagnostico.txt'
function Sec($t) { "`n=== $t ===" }
& {
  Sec 'Claude instalado desde Microsoft Store (MSIX)'
  Get-AppxPackage | Where-Object { $_.Name -match 'Claude|Anthropic' } | Select-Object Name, Version, InstallLocation, PackageFamilyName | Format-List
  Sec 'Claude en el menu Inicio'
  Get-StartApps | Where-Object { $_.Name -match 'Claude' } | Format-List
  Sec 'Claude instalado de forma clasica'
  foreach ($d in "$env:LOCALAPPDATA\AnthropicClaude", "$env:LOCALAPPDATA\Programs\Claude", "$env:ProgramFiles\Claude") {
    if (Test-Path $d) { $d; Get-ChildItem $d -Depth 1 | Select-Object -First 15 -ExpandProperty FullName }
  }
  Sec 'Procesos principales de Claude ahora mismo'
  Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'claude' -and $_.CommandLine -notmatch '--type=' } | Select-Object ProcessId, ExecutablePath, CommandLine | Format-List
  Sec 'Clones guardados en Clone To'
  foreach ($d in "$env:APPDATA\Clone To", "$env:APPDATA\clone-to") {
    $f = Join-Path $d 'clone-to.json'
    if (Test-Path $f) { $f; Get-Content $f -Raw }
  }
  Sec 'Registro de lanzamientos (ultimas lineas)'
  foreach ($d in "$env:APPDATA\Clone To", "$env:APPDATA\clone-to") {
    $f = Join-Path $d 'launch.log'
    if (Test-Path $f) { $f; Get-Content $f -Tail 40 }
  }
} *>&1 | Tee-Object -FilePath $out
Write-Host "`nGuardado en: $out" -ForegroundColor Cyan
