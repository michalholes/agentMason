# Native updater — permission and API diagnostics

The Windows host uses the extension's existing optional nativeMessaging permission. It is not installed merely by granting this permission. Do not edit the manifest to turn the permission into a mandatory permission, change browser policy, elevate the host, or remove and reinstall the extension to correct a stale dashboard.

## First use

1. Open AgentMason's dashboard from the loaded extension and click **Check local updater**.
2. If Chrome requests Native Messaging permission, approve it only if desired.
3. If the dashboard reports that the permission is granted but the Native Messaging API is unavailable in this document, refresh **the dashboard tab itself** (Ctrl+R) or close it and open a new dashboard from the extension. Merely reloading the extension in chrome://extensions does not establish that the previously opened dashboard document was replaced.
4. Click **Check local updater** again. The permission grant and page refresh do not automatically start an install, rollback, or host request.

A real isolated Linux Chromium 156.0.8078.149 test reproduced the 0.3.17 owner-reported TypeError: both native runtime methods were absent before granting permission and stayed absent in the existing dashboard document after a real permission prompt was accepted. In a freshly loaded document both methods became functions, with the same extension and granted permission. The diagnostic now distinguishes this state without calling an absent method. This identifies a reproduced cause, not proof that the owner's Windows browser has the same state.

## Interpret the result

- **Permission denied / not active:** no host call is made. If desired, grant only the optional permission using the explicit dashboard control.
- **Permission granted, API unavailable:** refresh the dashboard document and explicitly check again. If it persists in a fresh document, check that this is the loaded Chrome extension's own dashboard and that the browser supports Native Messaging and applicable policy permits it. Retain the ZIP/manual fallback; do not bypass restrictions.
- **Host not found:** Chrome has exposed the API and attempted host discovery, but did not find an available host. Follow the approved user-level setup in the main README, check the exact host name, current user's registration and executable. This error is expected before the helper has been installed; it does not prove a specific registry defect.
- **Host access forbidden / failed to start:** review the registered extension ID, user-level executable and applicable Chrome/OS policy. Do not elevate or change policy.
- **Communication failure or invalid host response:** outcome unverified. Check local status and recovery records before any new mutation or reload. No transport retry is automatic.
- **Host available / declared build matches:** only then proceed with the explicitly approved update and verify the actual loaded build and local data as described in the README.

## Reproducible browser test

On isolated Linux with Chromium, Playwright, Xvfb and xdotool installed:

    xvfb-run -a /path/to/venv/bin/python tests/native_update_binding.py

The test starts a disposable extension profile and HOME, accepts a real optional-permission prompt in the disposable browser, checks the original and freshly loaded document, observes a real missing-host error, then performs one real Native Messaging status round trip using a harmless, isolated status-only Python fixture registered in the disposable user configuration. Finally the fixture exits without replying and the dashboard reports the unverified communication outcome. The test does not run the Windows updater, write the Windows registry, install a package, access an owner profile, or establish live Windows acceptance.

Official API reference: https://developer.chrome.com/docs/extensions/reference/api/runtime/
Official host and troubleshooting documentation: https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging
