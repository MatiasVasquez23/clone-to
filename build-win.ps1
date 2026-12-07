# Clone To — compilar el instalador de Windows.
# Uso (PowerShell, dentro de esta carpeta):  .\build-win.ps1            (solo compila)
#                                            .\build-win.ps1 -Install   (compila e instala Clone To en tu PC)
param([switch]$Install)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# Clone To se publica sin firma de editor (las actualizaciones se validan por su huella sha512).
# Se limpia cualquier firma heredada del entorno.
Remove-Item Env:CSC_LINK, Env:CSC_KEY_PASSWORD, Env:WIN_CSC_LINK, Env:WIN_CSC_KEY_PASSWORD -ErrorAction SilentlyContinue
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'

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
