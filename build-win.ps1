# Clone To — compilar el instalador de Windows.
# Uso (PowerShell, dentro de esta carpeta):  .\build-win.ps1            (solo compila)
#                                            .\build-win.ps1 -Install   (compila e instala Clone To en tu PC)
param([switch]$Install)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# Firma opcional con el mismo certificado de Connect To (si existe en tu equipo).
$p12 = Join-Path $env:USERPROFILE 'ConnectTwo-firma\ConnectTwoSigning.p12'
$pwf = Join-Path $env:USERPROFILE 'ConnectTwo-firma\p12-password.txt'
if ((Test-Path $p12) -and (Test-Path $pwf)) {
  $env:CSC_LINK = $p12
  $env:CSC_KEY_PASSWORD = (Get-Content $pwf -Raw).Trim()
  Write-Host 'Firmando con ConnectTwoSigning.p12' -ForegroundColor Cyan
}

npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install falló' }
npm test
if ($LASTEXITCODE -ne 0) { throw 'Las pruebas unitarias fallaron' }
npm run selftest
if ($LASTEXITCODE -ne 0) { throw 'El autotest falló en este equipo' }
npm run dist:win
if ($LASTEXITCODE -ne 0) { throw 'La compilación falló' }
Write-Host "`nListo. Instalador en: $PSScriptRoot\dist" -ForegroundColor Green
$setup = Get-ChildItem "$PSScriptRoot\dist" -Filter *Setup*.exe | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$setup | Select-Object Name, @{n='MB';e={[math]::Round($_.Length/1MB,1)}}
if ($Install -and $setup) {
  # Cierra Clone To si estaba abierto (sus clones NO se tocan) y lanza el instalador.
  Get-Process -Name 'Clone To' -ErrorAction SilentlyContinue | Stop-Process -Force
  Write-Host "Instalando Clone To..." -ForegroundColor Cyan
  Start-Process -FilePath $setup.FullName -Wait
  Write-Host "Clone To instalado: búscalo en el menú Inicio." -ForegroundColor Green
}
