<#
  Clone To - publicar en GitHub en un solo paso.
  Uso (PowerShell, dentro de la carpeta del proyecto):   .\publicar-github.ps1
  Opciones:  -Repo clone-to   -Private   -Tag v1.0.0   -SinVersion (sube el codigo pero no crea la Release)
  Hace: instala GitHub CLI si falta -> inicia sesion (se abre el navegador) -> crea el repositorio -> sube el codigo
        -> crea la etiqueta de version, que dispara la compilacion de los instaladores de Windows, Mac y Linux.
#>
param([string]$Repo = 'clone-to', [switch]$Private, [string]$Tag = 'v1.0.0', [switch]$SinVersion)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Paso($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Run($exe, [string[]]$a) { & $exe @a; if ($LASTEXITCODE -ne 0) { throw "Fallo: $exe $($a -join ' ') (codigo $LASTEXITCODE)" } }
function RefrescaPath { $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }

Paso 'Comprobando herramientas'
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'Falta Git. Instalalo desde https://git-scm.com/download/win y vuelve a ejecutar este script.' }
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  Write-Host 'Instalando GitHub CLI (winget)...'
  winget install --id GitHub.cli -e --accept-source-agreements --accept-package-agreements
  RefrescaPath
  if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'No se pudo instalar GitHub CLI. Cierra y abre PowerShell y vuelve a ejecutar el script.' }
}

Paso 'Iniciando sesion en GitHub'
& gh auth status *> $null
if ($LASTEXITCODE -ne 0) { Run gh @('auth','login','--hostname','github.com','--git-protocol','https','--web') }
Run gh @('auth','setup-git')
$user = (& gh api user --jq .login).Trim()
Write-Host "Sesion iniciada como: $user"

Paso 'Preparando el flujo de compilacion'
New-Item -ItemType Directory -Force '.github\workflows' | Out-Null
Copy-Item 'ci\build.yml' '.github\workflows\build.yml' -Force

Paso 'Creando el commit'
if (-not (Test-Path '.git')) { Run git @('init','-b','main') }
if (-not (& git config user.name))  { Run git @('config','user.name','Matías Vásquez Gatica') }
if (-not (& git config user.email)) { Run git @('config','user.email','matiasvasquezgatica@gmail.com') }
Run git @('add','.')
& git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { Run git @('commit','-m','Clone To') } else { Write-Host 'Nada nuevo que guardar.' }
Run git @('branch','-M','main')

Paso "Creando y subiendo el repositorio $user/$Repo"
& gh repo view "$user/$Repo" *> $null
if ($LASTEXITCODE -ne 0) {
  $vis = if ($Private) { '--private' } else { '--public' }
  Run gh @('repo','create',"$user/$Repo",$vis,'--description','Run several accounts of the same app at once / Usa varias cuentas de la misma app','--source','.','--remote','origin')
} elseif (-not (& git remote | Select-String -SimpleMatch 'origin')) {
  Run git @('remote','add','origin',"https://github.com/$user/$Repo.git")
}
Run git @('push','-u','origin','main')

if (-not $SinVersion) {
  Paso "Publicando la version $Tag (compila los instaladores en GitHub)"
  & git rev-parse -q --verify "refs/tags/$Tag" *> $null
  if ($LASTEXITCODE -ne 0) { Run git @('tag',$Tag) }
  Run git @('push','origin',$Tag)
  Write-Host "`nListo. Los instaladores se compilan en unos 10-15 minutos."
  Write-Host "Progreso:  https://github.com/$user/$Repo/actions"
  Write-Host "Descarga:  https://github.com/$user/$Repo/releases/latest"
} else { Write-Host "`nListo: https://github.com/$user/$Repo" }
