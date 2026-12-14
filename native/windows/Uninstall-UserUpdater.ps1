# Remove only this user's exact host registration and helper files. Preserve backups
# and extension/browser data. No elevation or machine registry changes.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows only' }
$homePath = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'AgentMasonUpdater'
$hostManifest = Join-Path $homePath 'host.json'
$registryPath = 'Software\Google\Chrome\NativeMessagingHosts\com.agentmason.updater'
$root = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser,[Microsoft.Win32.RegistryView]::Registry32)
try {
  $key = $root.OpenSubKey($registryPath)
  if ($null -eq $key) { throw 'No registered user updater found' }
  try {
    if ($key.GetValue('') -ne $hostManifest) { throw 'Host registration is not this installer registration' }
  } finally { $key.Dispose() }
  if (-not (Test-Path -LiteralPath $hostManifest -PathType Leaf)) { throw 'Missing host manifest; inspect registration manually' }
  $item = Get-Item -LiteralPath $homePath -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Reparse-point host directory; inspect manually' }
  if ((Read-Host 'Type UNINSTALL to unregister this user helper (retains recovery journal and backups)') -cne 'UNINSTALL') { throw 'Uninstall cancelled' }
  $config = Get-Content -LiteralPath (Join-Path $homePath 'config.json') -Raw | ConvertFrom-Json
  if ($config.extensionId -cnotmatch '^[a-p]{32}$') { throw 'Invalid local host binding' }
  $mutex = [Threading.Mutex]::new($false,('Local\AgentMasonUpdater-' + $config.extensionId))
  $owns = $false
  try {
    try { $owns = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owns = $true }
    if (-not $owns) { throw 'Updater request active; do not unregister while updating' }
    $root.DeleteSubKey($registryPath)
    # Retain config/journal and any unknown files for recovery. Never delete extension files.
    foreach ($name in @('AgentMasonUpdater.exe','host.json')) {
      $p = Join-Path $homePath $name
      if (Test-Path -LiteralPath $p -PathType Leaf) { Remove-Item -LiteralPath $p }
    }
    Write-Host "Unregistered. Recovery records retained in $homePath. Extension and backup folders unchanged."
  } finally { if ($owns) { $mutex.ReleaseMutex() }; $mutex.Dispose() }
} finally { $root.Dispose() }
