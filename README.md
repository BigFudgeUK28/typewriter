# Typewriter

[![Test and deploy](https://github.com/BigFudgeUK28/typewriter/actions/workflows/deploy.yaml/badge.svg)](https://github.com/BigFudgeUK28/typewriter/actions/workflows/deploy.yaml)

A minimalist writing application designed to help writers overcome the
habit of editing during their first draft.

Write without interruption, work offline and export your finished draft
as TXT, RTF, DOCX or ODT when you're ready to revise.

[Launch Typewriter](https://bigfudgeuk28.github.io/typewriter/)

![Typewriter on a desktop with a sample first draft](docs/typewriter.png)

## Install on Windows

Download the x64 **Setup.exe** from [Typewriter releases](https://github.com/BigFudgeUK28/typewriter/releases). Copy it to the Windows PC and run it. Installation and writing work offline. The installer includes Microsoft WebView2. Start **Typewriter** from the Start menu and use **Export** to choose a file format and save location.

The desktop app stores its draft under your Windows account. Your browser draft stays in the browser. Export work you want to keep before switching versions, clearing data or uninstalling. Opening the desktop app twice brings the existing window to the front.

## Run the web app locally for development

Open the project folder in VS Code. With Node.js and npm installed, run these commands in PowerShell. Skip the first command if the dependencies are already installed.

```powershell
npm.cmd ci
npm.cmd start
```

Open [Typewriter on this PC](http://127.0.0.1:4173/) in Edge or Chrome. The start command builds the production app and serves it only on the loopback interface. Stop the server with **Ctrl+C**. Use a current browser with Web Locks, Web Crypto and IndexedDB. For a hosted installation use HTTPS.

To use it as a standalone app, open that address in a regular browser window and use the browser's **Install** action. Once the service worker has cached the app, it can reopen offline. With the server running, opening or refreshing the page loads the current build. An update never reloads your writing session automatically.

**Still seeing the old Export button?** Wait for **Saved locally** and close any other Typewriter tabs or installed windows. With `npm.cmd start` running, open [the same address](http://127.0.0.1:4173/) in your usual browser profile and press **Ctrl+Shift+R** once. This refreshes the app while keeping your saved draft. Avoid clearing site data, which would delete the draft.

## Write, export and clear

- Type directly into the page. You can scroll back to read. Clicking earlier text, moving the caret or selecting text won't move the writing position.
- Backspace, Delete, cut, paste, drag and drop, undo and redo are blocked. The keyboard can finish composing a character before it becomes part of the draft.
- **Export** opens a menu with Plain text (`.txt`, UTF-8), Rich text (`.rtf`), Word document (`.docx`) and OpenDocument text (`.odt`). Choose a format to download a copy and continue writing. All four formats work offline. Filenames use local time, for example `draft-2026-01-03-040506.docx`.
- With **Export** focused, use the arrow keys to navigate, Enter to download or Escape to close the menu.
- **New draft** opens a confirmation. **Cancel** or Escape keeps your work. **Clear draft** deletes the saved text and starts again. Check your exported file before clearing.

### Where the writing goes

There is one draft per browser profile and origin. The Windows app uses a separate WebView2 profile. Typewriter uses IndexedDB on the device. There are no accounts, analytics, external fonts or uploads. In the web version, always return to the same address. Changing the hostname or port opens a separate storage location, including when switching between development and production.

**Saved locally** means the latest transaction completed. A crash during a write can lose pending input. Private browsing, clearing site data and browser storage eviction can remove the draft. Keep an exported copy of work you care about.

**One window at a time.** The first window holds the draft while it is open, even offline or during recovery. Other windows cannot read, write, export or clear it. To move to another window, wait for **Saved locally**, close the original and choose **Try again** in the other window. It will load the latest saved text.

**On a shared PC**, use a separate browser profile where possible. Export your work, verify the file, clear the draft and close every Typewriter tab. Manage the downloaded copy separately.

### Integrity checks and recovery

On the first launch after upgrading, Typewriter keeps your existing draft and uses its current contents as the starting point. On each save or clear, Typewriter stores the text, revision and a local integrity check together. It verifies the draft when opening and checks for unexpected changes before replacing the saved copy.

- If verification fails, any readable text appears in **read-only** mode. Export or copy it and check the result. **New draft** followed by **Clear draft** discards the unverified copy and starts fresh. Cancel leaves the stored data untouched.
- If the draft changes outside Typewriter while you write, or a save fails, writing pauses. Export or copy your visible text before reloading. You may have changes that are only in this window.
- If Typewriter cannot finish an upgrade or run the check, it keeps any readable text available for export and disables clearing. Check browser storage and use **Try again**.

The check uses HMAC-SHA-256 with a non-extractable browser key stored in IndexedDB. It runs locally. It cannot establish what happened before the upgrade, identify a full rollback or deletion of the browser database, or prove that a file handed in later was never edited. Someone who controls the browser profile can also change its data. Use Typewriter as a writing exercise.

## Review the implementation

| File                                                                                    | What to look for                                                                                                                     |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [InputRules.ts](src/core/InputRules.ts)                                                 | Accept only typing operations that preserve the entire existing prefix.                                                              |
| [WritingArea.ts](src/ui/WritingArea.ts)                                                 | Validate native input and IME composition. Report only accepted text.                                                                |
| [Autosave.ts](src/core/Autosave.ts)                                                     | Keep one write in flight and retain the latest pending draft.                                                                        |
| [WritingSession.ts](src/platform/WritingSession.ts)                                     | Hold an exclusive Web Lock from before the first read until the window closes or navigates away.                                     |
| [DraftIntegrity.ts](src/platform/DraftIntegrity.ts)                                     | Authenticate the text and revision together with Web Crypto.                                                                         |
| [DraftStore.ts](src/platform/DraftStore.ts)                                             | Upgrade existing drafts, verify on open and compare the last saved text, revision and integrity tag before each atomic write.        |
| [ExportMenu.ts](src/ui/ExportMenu.ts)                                                   | Handle format selection with a keyboard, pointer or touchscreen.                                                                     |
| [Export.ts](src/platform/Export.ts)                                                     | Choose the file type, generate the filename and download the accepted draft.                                                         |
| [Rtf.ts](src/platform/Rtf.ts) and [OfficeDocuments.ts](src/platform/OfficeDocuments.ts) | Encode the text as RTF or package editable Word and OpenDocument files with the bundled [fflate](public/fflate-LICENSE.txt) library. |
| [main.ts](src/main.ts)                                                                  | Restore before enabling input, handle failures and wait for pending writes before clearing.                                          |
| [vite.config.ts](vite.config.ts)                                                        | Build the manifest and offline cache with relative asset paths.                                                                      |

The Windows package shares the editor, autosave, storage and document encoders. [The Tauri host](src-tauri/src/main.rs) handles single-instance activation and the native Save As dialog. Desktop builds embed the interface without a service worker. See the [Windows build and release guide](docs/windows.md) for packaging and tests.

## Development and verification

The project uses TypeScript, Vite and plain HTML and CSS. The browser suite uses the installed Microsoft Edge in isolated profiles. Node 26 and npm 11 were used for local verification.

| Command                    | Purpose                                                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm.cmd run dev`          | Start Vite with live updates. Offline caching is disabled in development.                      |
| `npm.cmd run typecheck`    | Check the app, tests and configuration.                                                        |
| `npm.cmd run lint`         | Run ESLint.                                                                                    |
| `npm.cmd run format:check` | Check formatting without changing files.                                                       |
| `npm.cmd test`             | Run the Vitest unit suite.                                                                     |
| `npm.cmd run test:e2e`     | Exercise writing, recovery, conflicts, export, clearing and touch layouts in Edge.             |
| `npm.cmd run test:offline` | Build the app, check installation eligibility and test offline reopening under a subdirectory. |
| `npm.cmd run build`        | Produce the static app in `dist/`. Serve it over HTTP on loopback or HTTPS elsewhere.          |

The lockfile pins dependencies. The override in `package.json` updates the glob dependency used by Workbox 7.4.1. Recheck the override when upgrading Workbox.

### Hands-on checks before classroom use

1. On a physical Danish layout, type `Æblegrød på Østerbro. æøå ÆØÅ café @`. Check accented characters and AltGr. Export each format and compare the text, spacing and blank lines in your preferred editor.
2. On a tablet, bring up the virtual keyboard, rotate the device, scroll back and resume writing. Check that the last line stays visible. Device keyboards can ignore requests to disable suggestions.
3. Open a second Typewriter window in the same browser profile. It should offer **Try again** and show no writing. Add a line to the original, wait for **Saved locally**, close it and retry in the second window. The new line should be there.
4. On a shared test profile, export and verify a draft, clear it, close all tabs and reopen offline. The writing area should be empty.
