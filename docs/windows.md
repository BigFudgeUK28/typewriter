# Windows builds and releases

The Windows x64 package uses Tauri 2 and NSIS. Building requires internet access. The resulting installer can be copied to another PC and run offline. Install onto a local drive. Drafts belong to the current Windows account and stay separate from the browser. Keep the app identifier and WebView2 origin in `src-tauri/tauri.conf.json` stable across releases to preserve the desktop draft.

## Build

Use Windows x64 with Node.js 26, npm, the Visual Studio C++ build tools, Windows SDK and [Rust for MSVC](https://v2.tauri.app/start/prerequisites/). From a fresh checkout run `npm.cmd ci` once. On a machine with an existing local toolchain under `node_modules`, remember that `npm ci` replaces that directory.

Close the desktop app first. Run the following from the repository root in PowerShell.

```powershell
npm.cmd run lint
npm.cmd test
.\scripts\windows\package.ps1
```

The packaging script prepares the pinned x64 WebView2 runtime in `src-tauri/WebView2`, verifies Microsoft's signature and calls `npm.cmd run build:windows`. It copies the resulting installer and writes a SHA-256 checksum in `release/v1.0.0/`. These folders are ignored by Git. Building again can change the checksum. Test the exact files you plan to share.

The runtime travels with the app so setup works even when the machine reports an installed runtime but has no working files. The system WebView2 updater does not service this private copy. Before shipping subsequent releases, check [Microsoft's fixed-version downloads](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) for updates. When upgrading, change the version, official CAB URL and SHA-256 in `scripts/windows/package.ps1` together, then build from a fresh checkout. If the original download expires, put a verified copy of the matching CAB at `src-tauri/target/.tauri/WebView2.159.0.4402.78.x64.cab` before packaging.

## Verify

Run the desktop checks with other Typewriter desktop windows closed. The optional export checks interact with the application's Save As dialogs. Leave these test dialogs alone until the script finishes.

```powershell
npm.cmd run test:desktop -- --exports
.\scripts\windows\test-sandbox.ps1 -Installer .\release\v1.0.0\Typewriter-1.0.0-x64-Setup.exe
```

The first command uses a disposable WebView2 profile for offline editing, single-instance behaviour, recovery, export and clearing. The second requires Windows Sandbox and the `wsb.exe` CLI. It creates a disposable desktop without networking, runs setup, checks the application, closes it and runs the uninstaller. It prints the tested file's checksum and log location.

## Publish manually

1. Check `git status` and review the changes. Commit the source, both dependency lockfiles, test scripts, icons and documentation. Keep binaries out of Git.
2. Push the tested commit to `main` and check [Actions](https://github.com/BigFudgeUK28/typewriter/actions).
3. Open [New release](https://github.com/BigFudgeUK28/typewriter/releases/new). Create the tag `v1.0.0` on that commit, enter **Typewriter v1.0.0 for Windows** and paste [the release notes](v1.0.0.md).
4. Attach the setup executable and `SHA256SUMS.txt` from the same release folder. Check both uploads and publish. Source archives are generated automatically.
5. Check the downloaded setup with `Get-FileHash -Algorithm SHA256 .\Typewriter-1.0.0-x64-Setup.exe` and compare the result with the local checksum.

For later versions, update the package version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json`. Change the version in the example paths and create a fresh release tag.
