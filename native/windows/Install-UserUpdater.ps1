# Run as the current Windows user, from the approved local source checkout.
# No elevation, execution-policy changes, machine registry, or browser data access.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$ExtensionDirectory,
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-p]{32}$')][string]$ExtensionId
)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows only' }
. (Join-Path $PSScriptRoot 'Setup-Staging.ps1')
$hostName = 'com.agentmason.updater'
$registryPath = 'Software\Google\Chrome\NativeMessagingHosts\' + $hostName
$target = [IO.Path]::GetFullPath($ExtensionDirectory).TrimEnd('\')
if ($target.StartsWith('\\') -or $target -eq [IO.Path]::GetPathRoot($target).TrimEnd('\')) { throw 'A local non-root extension directory is required' }
function Assert-NoReparse([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force
  while ($null -ne $item) {
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Reparse-point paths require manual setup' }
    if ($item -is [IO.FileInfo]) { $item = $item.Directory } else { $item = $item.Parent }
  }
}
function Test-WriteDirectory([string]$Path) {
  $probe = Join-Path $Path ('.agentmason-write-test-' + [Guid]::NewGuid().ToString('N'))
  $stream = [IO.File]::Open($probe,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try { $stream.Dispose() } finally { Remove-Item -LiteralPath $probe }
}
Assert-NoReparse $target
$manifestFile = Join-Path $target 'manifest.json'
Assert-NoReparse $manifestFile
$m = Get-Content -LiteralPath $manifestFile -Raw | ConvertFrom-Json
if ($m.name -ne 'AgentMason' -or $m.manifest_version -ne 3) { throw 'Expected existing AgentMason MV3 installation' }
if (($m.permissions -notcontains 'nativeMessaging') -and ($m.optional_permissions -notcontains 'nativeMessaging')) { throw 'Install the approved updater-capable extension source first using the manual path' }
if ($m.key) {
  $hash = [Security.Cryptography.SHA256]::Create()
  try { $hex = ([BitConverter]::ToString($hash.ComputeHash([Convert]::FromBase64String($m.key)))).Replace('-','').ToLowerInvariant().Substring(0,32) } finally { $hash.Dispose() }
  $keyId = -join ($hex.ToCharArray() | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_,16)) })
  if ($keyId -ne $ExtensionId) { throw 'Manifest public key does not match the observed Chrome extension ID' }
}
Test-WriteDirectory $target
Test-WriteDirectory ([IO.Path]::GetDirectoryName($target))
$local = [Environment]::GetFolderPath('LocalApplicationData')
Assert-NoReparse $local
$homePath = Join-Path $local 'AgentMasonUpdater'
if ($homePath.StartsWith($target+'\',[StringComparison]::OrdinalIgnoreCase) -or $target.StartsWith($homePath+'\',[StringComparison]::OrdinalIgnoreCase) -or $homePath -eq $target) { throw 'Host and extension must use separate directories' }
$reuseHome = Test-Path -LiteralPath $homePath
if ($reuseHome) {
  Assert-NoReparse $homePath
  $saved = Join-Path $homePath 'config.json'
  Assert-NoReparse $saved
  $prior = Get-Content -LiteralPath $saved -Raw | ConvertFrom-Json
  if ($prior.extensionId -cne $ExtensionId -or $prior.target -ine $target) { throw 'Existing recovery records belong to another installation' }
  if ((Test-Path -LiteralPath (Join-Path $homePath 'AgentMasonUpdater.exe')) -or (Test-Path -LiteralPath (Join-Path $homePath 'host.json'))) { throw 'Existing updater files: inspect or unregister before setup' }
}
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc -PathType Leaf)) { throw '.NET Framework C# compiler unavailable; use manual update path' }
# Check both user registry views without modifying system or policy keys.
$views = @([Microsoft.Win32.RegistryView]::Registry32)
if ([Environment]::Is64BitOperatingSystem) { $views += [Microsoft.Win32.RegistryView]::Registry64 }
foreach ($view in $views) {
  $root = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser,$view)
  try {
    $existing = $root.OpenSubKey($registryPath)
    if ($null -ne $existing) { $existing.Dispose(); throw 'Existing user host registration: inspect before setup' }
  } finally { $root.Dispose() }
}
Write-Host "Registering only $hostName for chrome-extension://$ExtensionId/"
Write-Host "Target: $target"
if ((Read-Host 'Type INSTALL to continue') -cne 'INSTALL') { throw 'Setup cancelled' }
$registered = $false
$stage = $null
$published = $false
try {
  $exe = Join-Path $homePath 'AgentMasonUpdater.exe'
  $compile = {
    param($output)
    & $csc '/nologo' '/target:exe' '/langversion:5' "/out:$output" "/win32manifest:$PSScriptRoot\asInvoker.manifest" '/r:System.Web.Extensions.dll' '/r:System.IO.Compression.dll' '/r:System.IO.Compression.FileSystem.dll' "$PSScriptRoot\UpdaterCore.cs" "$PSScriptRoot\UpdateTransaction.cs" "$PSScriptRoot\Host.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Local compilation failed; no registration created' }
  }
  $stage = New-UserUpdaterStage -LocalDirectory $local -Compile $compile -ExtensionId $ExtensionId -Target $target -FinalExecutable $exe
  Publish-UserUpdaterStage -Stage $stage -HomePath $homePath -ReuseHome $reuseHome
  $published = $true
  $hostManifest = Join-Path $homePath 'host.json'
  $root = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser,[Microsoft.Win32.RegistryView]::Registry32)
  try {
    $key = $root.CreateSubKey($registryPath)
    try { $key.SetValue('',$hostManifest,[Microsoft.Win32.RegistryValueKind]::String); $registered = $true } finally { $key.Dispose() }
  } finally { $root.Dispose() }
  Write-Host 'User registration written. Verify availability in the dashboard. No extension files have been updated.'
} catch {
  if (-not $registered) {
    if ($published) {
      # A registry write may have partially succeeded; keep the exact local
      # files and let the operator inspect rather than guess or delete a key.
      Write-Warning "Setup incomplete after publishing helper files. Inspect $homePath and the exact HKCU host registration before retrying."
    } else {
      Write-Warning 'Setup failed before registration; existing host and recovery records were not replaced.'
    }
  }
  throw
} finally {
  if ($null -ne $stage -and (Test-Path -LiteralPath $stage -PathType Container)) {
    Remove-Item -LiteralPath $stage -Recurse -Force
  }
}
