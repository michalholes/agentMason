# One-time standard-user Windows updater setup

The owner PC reported Chrome's **Specified native messaging host not found** on development 0.3.17. This establishes that Chrome attempted host discovery, not that any particular registry or executable prerequisite is satisfied. The native host is a separate one-time local setup. It is not created by clicking the dashboard permission prompt. After it is available, approved source updates should be initiated in the dashboard, not by recurring source-folder copying.

## Owner: one-time command

Open chrome://extensions, enable developer mode if necessary to see the existing AgentMason ID and installation directory, and record those two values. Keep the existing installation and OAuth manifest. In ordinary, **non-elevated Windows PowerShell** (not an administrator console), paste this block and supply the two values. Use the existing approved local source. No extension files are replaced by this command.

    $p = (Read-Host 'Existing AgentMason extension directory').Trim().Trim('"')
    $id = (Read-Host 'Existing Chrome extension ID').Trim()
    $setup = Join-Path $p 'native\windows\Install-UserUpdater.ps1'
    if (-not (Test-Path -LiteralPath $setup -PathType Leaf)) { throw 'Installer source is missing; stop and report this message' }
    & $setup -ExtensionDirectory $p -ExtensionId $id

Review the displayed target and extension ID and type INSTALL at the installer prompt. The expected terminal result is **User registration written. Verify availability in the dashboard. No extension files have been updated.** The installer needs the local .NET Framework C# compiler, a writable extension directory and parent, a writable LocalAppData, permission to write its exact HKCU host registration and permission to execute the locally compiled host. Do not elevate, change PowerShell execution policy or Chrome/OS policy, or uninstall the extension to make setup work. If the script is absent or blocked, report its exact error. A06 can authorize a separate exact-commit helper-source copy for the one-time setup; do not copy a moving main checkout over the running extension.

Refresh the existing dashboard tab (Ctrl+R), click **Check local updater**, and report the resulting status. When both disk and running numeric versions match but the installed exact commit is unknown, the dashboard may report that limitation. Host availability does not establish a successful update or approval.

## Recovery: report the actual failing prerequisite

If setup fails, do not delete recovery folders or repeatedly reinstall. These read-only commands show compiler availability, exact host registration and presence of local helper files. Run in the same ordinary PowerShell account. The output does not read OAuth fields, GitHub credentials, Chrome storage, or conversation contents.

    $homePath = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'AgentMasonUpdater'
    $regPath = 'Software\Google\Chrome\NativeMessagingHosts\com.agentmason.updater'
    $views = @([Microsoft.Win32.RegistryView]::Registry32)
    if ([Environment]::Is64BitOperatingSystem) { $views += [Microsoft.Win32.RegistryView]::Registry64 }
    [pscustomobject]@{
        Compiler = Test-Path (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe') -PathType Leaf
        HostDirectory = Test-Path -LiteralPath $homePath -PathType Container
        Executable = Test-Path -LiteralPath (Join-Path $homePath 'AgentMasonUpdater.exe') -PathType Leaf
        HostManifest = Test-Path -LiteralPath (Join-Path $homePath 'host.json') -PathType Leaf
        Binding = Test-Path -LiteralPath (Join-Path $homePath 'config.json') -PathType Leaf
        RecoveryJournal = Test-Path -LiteralPath (Join-Path $homePath 'transaction.json') -PathType Leaf
    } | Format-List
    foreach ($view in $views) {
        $root = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser,$view)
        try {
            $key = $root.OpenSubKey($regPath)
            try {
                [pscustomobject]@{
                    RegistryView = $view.ToString()
                    Registered = ($null -ne $key)
                    MatchesExpectedManifest = ($null -ne $key -and $key.GetValue('') -ieq (Join-Path $homePath 'host.json'))
                }
            } finally { if ($null -ne $key) { $key.Dispose() } }
        } finally { $root.Dispose() }
    }

Compiler missing, execution blocked or registry permissions denied: report the exact error as a standard-user setup blocker. If a registry entry exists but does not point to this helper, do not change it. If files exist without registration, report the above status; inspect the exact partial setup before attempting any cleanup. The revised installer compiles and prepares the complete helper in a temporary sibling folder before publishing it, so a failed compile cannot leave a newly created incomplete final helper directory. A failed registry write can still require inspection. Existing recovery records must be retained. Use the documented Uninstall-UserUpdater.ps1 only for this exact existing user registration, never to uninstall the Chrome extension.

## A06: approve an exact update candidate separately

An available host is not sufficient: the current public approved-test-build.json is {"schema":1,"approved":null}, and no stable release is available. That is a valid no-offer state. Do not approve a moving branch or label a development build as a stable release.

After AM-027 correction and combined QA, A06 must obtain exact candidate approval and record the independently verified manifest version and full 40-character commit SHA, with the corresponding repository issue or issue-comment approval reference. The candidate must already exist before the separate catalog-only commit; the catalog commit itself is not the package identity. The browser and host independently verify the approved commit and the host checks the archive against the commit tree. The catalog is solely A06's responsibility. D-013 remains unchanged.

Fictional record shape (not an approval and never publish as-is):

    {
      "schema": 1,
      "approved": {
        "version": "0.3.19",
        "commit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "approval": "https://github.com/michalholes/agentMason/issues/999#issuecomment-1"
      }
    }

After an authorized candidate is published in the catalog, the owner clicks **Check version**, confirms the exact offered SHA, clicks the direct **Update** action (not ZIP), observes the host's files-installed result, then explicitly reloads the extension. Reopen the dashboard, check the host, compare the declared disk and running commit, and verify the same extension ID and local profiles, history, monitored conversations and OAuth functionality. Do not expose credentials in evidence. For an authorized rollback trial, use **Restore previous files**, reload and verify the previous build and data, then restore the approved candidate as coordinated by A06. Source rollback does not revert Chrome storage schema changes.

## Evidence boundary

The Linux runner can validate PowerShell syntax, portable setup staging/recovery, C# compilation, synthetic and real Linux Chromium fixture communication and read-only public catalog checks. It cannot write the owner's HKCU, run Windows PowerShell on the PC, invoke the actual Windows helper or establish Windows update/rollback acceptance. Record owner PC setup and actual installation evidence separately from developer tests.
