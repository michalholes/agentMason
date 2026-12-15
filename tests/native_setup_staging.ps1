# Portable PowerShell tests of installer staging only; Windows registry is not touched.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../native/windows/Setup-Staging.ps1')
function Assert($condition,[string]$message) { if (-not $condition) { throw $message } }
$root = Join-Path ([IO.Path]::GetTempPath()) ('am-setup-test-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
try {
  $homePath = Join-Path $root 'AgentMasonUpdater'
  $exe = Join-Path $homePath 'AgentMasonUpdater.exe'
  $id = 'a'*32
  $target = Join-Path $root 'extension'
  function Prepare([scriptblock]$compile) {
    New-UserUpdaterStage -LocalDirectory $root -Compile $compile -ExtensionId $id -Target $target -FinalExecutable $exe
  }
  $failed = $false
  try { Prepare { param($output); [IO.File]::WriteAllText($output,'partial compiler output'); throw 'fixture compile failure' } | Out-Null } catch { $failed = $true }
  Assert $failed 'Compiler failure was swallowed'
  Assert (-not (Test-Path -LiteralPath $homePath)) 'Failed compilation created final directory'
  Assert (@(Get-ChildItem -LiteralPath $root -Force).Count -eq 0) 'Failed compilation stranded stage'
  Write-Host 'PASS: failed compilation leaves no partial installation or temporary stage'

  $stage = Prepare { param($output); [IO.File]::WriteAllText($output,'fake executable') }
  $manifest = Get-Content -LiteralPath (Join-Path $stage 'host.json') -Raw | ConvertFrom-Json
  Assert ($manifest.path -ceq $exe -and $manifest.allowed_origins.Count -eq 1 -and $manifest.allowed_origins[0] -ceq "chrome-extension://$id/") 'Host manifest binding mismatch'
  Publish-UserUpdaterStage -Stage $stage -HomePath $homePath -ReuseHome $false
  Assert (Test-Path -LiteralPath $exe -PathType Leaf) 'Prepared executable not published'
  Assert (-not (Test-Path -LiteralPath $stage)) 'Stage not moved'
  Write-Host 'PASS: retry after failed compilation publishes complete new host with exact origin'

  Remove-Item -LiteralPath $exe
  Remove-Item -LiteralPath (Join-Path $homePath 'host.json')
  $config = Join-Path $homePath 'config.json'
  $configBefore = Get-Content -LiteralPath $config -Raw
  $journal = Join-Path $homePath 'journal.json'
  [IO.File]::WriteAllText($journal,'fixture recovery')
  $stage = Prepare { param($output); [IO.File]::WriteAllText($output,'new fake executable') }
  Publish-UserUpdaterStage -Stage $stage -HomePath $homePath -ReuseHome $true
  Assert ((Get-Content -LiteralPath $config -Raw) -ceq $configBefore) 'Config replaced'
  Assert ((Get-Content -LiteralPath $journal -Raw) -ceq 'fixture recovery') 'Recovery journal replaced'
  Remove-Item -LiteralPath $stage -Recurse -Force
  Write-Host 'PASS: reinstall retains config and journal byte-for-byte'

  Remove-Item -LiteralPath $exe
  $priorManifest = Get-Content -LiteralPath (Join-Path $homePath 'host.json') -Raw
  $stage = Prepare { param($output); [IO.File]::WriteAllText($output,'collision fixture') }
  $failed = $false
  try { Publish-UserUpdaterStage -Stage $stage -HomePath $homePath -ReuseHome $true } catch { $failed = $true }
  Assert $failed 'Collision accepted'
  Assert (-not (Test-Path -LiteralPath $exe)) 'Partial executable left after publish failure'
  Assert ((Get-Content -LiteralPath (Join-Path $homePath 'host.json') -Raw) -ceq $priorManifest) 'Existing manifest overwritten'
  Assert ((Get-Content -LiteralPath $journal -Raw) -ceq 'fixture recovery') 'Recovery journal changed'
  Remove-Item -LiteralPath $stage -Recurse -Force
  Write-Host 'PASS: publish collision rolls back only newly moved executable; existing files untouched'
} finally { Remove-Item -LiteralPath $root -Recurse -Force }
