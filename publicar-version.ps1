<#
  Clone To - publicar una version nueva (las apps ya instaladas se actualizan solas).
  Uso (PowerShell, dentro de la carpeta del proyecto):
      .\publicar-version.ps1 "Que cambio"            # sube la version de parche: 1.0.1 -> 1.0.2
      .\publicar-version.ps1 "Que cambio" -Tipo minor   # 1.0.2 -> 1.1.0   (o -Tipo major)
  Hace: pruebas -> sube el numero de version -> commit -> etiqueta vX.Y.Z -> sube a GitHub.
  GitHub compila los instaladores (Windows, Mac, Linux) y crea la Release; en unos 10-15 minutos
  Clone To lo detecta y se actualiza solo (o con el boton "Buscar actualizacion" en Ajustes).
#>
param([Parameter(Position = 0)][string]$Notas = 'Mejoras y correcciones', [ValidateSet('patch', 'minor', 'major')][string]$Tipo = 'patch', [switch]$SinPruebas)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Paso($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Ok($exe, [string[]]$a) { $p = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; try { & $exe @a 2>&1 | Out-Null; return ($LASTEXITCODE -eq 0) } finally { $ErrorActionPreference = $p } }
function Run($exe, [string[]]$a) { $p = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; try { & $exe @a 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $p }; if ($LASTEXITCODE -ne 0) { throw "Fallo: $exe $($a -join ' ') (codigo $LASTEXITCODE)" } }

if (-not (Test-Path '.git')) { throw 'Esta carpeta aun no esta en GitHub. Ejecuta primero .\publicar-github.ps1' }
if (-not (Ok gh @('auth', 'status'))) { throw 'No hay sesion de GitHub. Ejecuta: gh auth login' }
Run gh @('auth', 'setup-git')

if (-not $SinPruebas) { Paso 'Pruebas'; Run npm @('test') }

Paso 'Subiendo el numero de version'
New-Item -ItemType Directory -Force '.github\workflows' | Out-Null
Copy-Item 'ci\build.yml' '.github\workflows\build.yml' -Force
Run npm @('version', $Tipo, '--no-git-tag-version')
$ver = (Get-Content package.json -Raw | ConvertFrom-Json).version
$tag = "v$ver"
if (Ok git @('rev-parse', '-q', '--verify', "refs/tags/$tag")) { throw "La version $tag ya existe." }

Paso "Publicando $tag"
Run git @('add', '.')
Run git @('commit', '-m', "${tag}: $Notas")
Run git @('tag', '-a', $tag, '-m', $Notas)
Run git @('push', 'origin', 'main')
Run git @('push', 'origin', $tag)

$origin = (& git remote get-url origin).Trim() -replace '\.git$', ''
Write-Host "`nListo: $tag publicada." -ForegroundColor Green
Write-Host "Progreso:  $origin/actions"
Write-Host "Descarga:  $origin/releases/latest"
Write-Host "Cuando termine la compilacion, Clone To se actualiza solo en tu PC."
