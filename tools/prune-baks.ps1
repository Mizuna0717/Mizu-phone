# tools/prune-baks.ps1
# 把專案內的備份檔（*.bak / *.bak.<timestamp>）搬到 tmp/backups/<timestamp>/，
# 預設只列出（DryRun），加 -Execute 才會真的搬。
#
#   pwsh -File tools/prune-baks.ps1            # 只列出
#   pwsh -File tools/prune-baks.ps1 -Execute   # 搬移
#
# 特性：保留相對路徑、不刪任何檔案、只處理專案根目錄底下。

param(
  [switch]$Execute
)

$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$destRoot = Join-Path $repo (Join-Path 'tmp/backups' $stamp)

$files = Get-ChildItem -Path $repo -Recurse -File -ErrorAction SilentlyContinue |
  Where-Object {
    $_.FullName -notmatch '[\\/]tmp[\\/]' -and
    $_.FullName -notmatch '[\\/]node_modules[\\/]' -and
    $_.FullName -notmatch '[\\/]\.git[\\/]' -and
    $_.Name -match '\.bak($|\.)'
  }

if (-not $files) {
  Write-Host 'No backup files found.'
  exit 0
}

$totalMB = [math]::Round((($files | Measure-Object -Property Length -Sum).Sum / 1MB), 1)
Write-Host ("Found {0} backup files ({1} MB) under {2}" -f $files.Count, $totalMB, $repo)

if (-not $Execute) {
  $files | Select-Object -First 30 | ForEach-Object {
    Write-Host ('  ' + $_.FullName.Substring($repo.Length + 1))
  }
  if ($files.Count -gt 30) { Write-Host ('  ... and ' + ($files.Count - 30) + ' more') }
  Write-Host ''
  Write-Host 'Dry run only. Re-run with -Execute to move them into tmp/backups/.'
  exit 0
}

foreach ($f in $files) {
  $rel = $f.FullName.Substring($repo.Length + 1)
  $target = Join-Path $destRoot $rel
  $dir = Split-Path $target -Parent
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  Move-Item -LiteralPath $f.FullName -Destination $target -Force
}

Write-Host ("Moved {0} files to {1}" -f $files.Count, $destRoot)
