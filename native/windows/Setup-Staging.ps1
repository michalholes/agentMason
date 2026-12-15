# Prepare helper artifacts outside the installed host directory. The caller
# supplies the compiler operation so this stage is testable without Windows.
function New-UserUpdaterStage {
  param(
    [Parameter(Mandatory=$true)][string]$LocalDirectory,
    [Parameter(Mandatory=$true)][scriptblock]$Compile,
    [Parameter(Mandatory=$true)][string]$ExtensionId,
    [Parameter(Mandatory=$true)][string]$Target,
    [Parameter(Mandatory=$true)][string]$FinalExecutable
  )
  $stage = Join-Path $LocalDirectory ('.agentmason-setup-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage -ErrorAction Stop | Out-Null
  $complete = $false
  try {
    $exe = Join-Path $stage 'AgentMasonUpdater.exe'
    & $Compile $exe | Out-Host
    if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Local compilation failed; no registration created' }
    $utf8 = New-Object Text.UTF8Encoding($false)
    [IO.File]::WriteAllText((Join-Path $stage 'config.json'),(@{extensionId=$ExtensionId;target=$Target}|ConvertTo-Json -Compress),$utf8)
    [IO.File]::WriteAllText((Join-Path $stage 'host.json'),(@{name='com.agentmason.updater';description='AgentMason explicit user updater';path=$FinalExecutable;type='stdio';allowed_origins=@("chrome-extension://$ExtensionId/")}|ConvertTo-Json -Compress),$utf8)
    $complete = $true
    return $stage
  } finally {
    # This directory was uniquely created by this invocation, not the existing
    # installation, extension directory or any prior recovery directory.
    if (-not $complete) { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction Stop }
  }
}

function Publish-UserUpdaterStage {
  param(
    [Parameter(Mandatory=$true)][string]$Stage,
    [Parameter(Mandatory=$true)][string]$HomePath,
    [Parameter(Mandatory=$true)][bool]$ReuseHome
  )
  if (-not $ReuseHome) {
    # Same parent/volume: complete prepared files become visible together.
    [IO.Directory]::Move($Stage,$HomePath)
    return
  }
  # Preserve retained config/journal exactly on reinstall. Never overwrite an
  # executable or host manifest that might belong to another invocation.
  $moved = @()
  try {
    foreach ($name in @('AgentMasonUpdater.exe','host.json')) {
      $dest = Join-Path $HomePath $name
      [IO.File]::Move((Join-Path $Stage $name),$dest)
      $moved += $dest
    }
  } catch {
    foreach ($file in $moved) { Remove-Item -LiteralPath $file -Force -ErrorAction Stop }
    throw
  }
}
