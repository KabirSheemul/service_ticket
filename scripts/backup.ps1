$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrEmpty($env:DATABASE_URL)) {
  Write-Host 'DATABASE_URL is required' -ForegroundColor Red
  exit 1
}

$Root = Split-Path -Parent $PSScriptRoot
$Backups = Join-Path $Root 'backups'
New-Item -ItemType Directory -Force -Path $Backups | Out-Null
$Timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$Out = Join-Path $Backups "serviceticket-$Timestamp.dump"

& pg_dump --format=custom --dbname=$env:DATABASE_URL --file=$Out
Write-Host "Wrote $Out"