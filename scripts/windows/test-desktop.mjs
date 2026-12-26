import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

const args = process.argv.slice(2);
const exe = await realpath(
  resolve(
    args.find((arg) => arg !== '--exports') ?? 'src-tauri/target/release/typewriter.exe',
  ),
);
const temp = await realpath(tmpdir());
const profile = await mkdtemp(join(temp, 'typewriter-test-'));
const ports = ['EBWebView', ''].map((dir) => join(profile, dir, 'DevToolsActivePort'));
const sample = 'Æblegrød på Østerbro\næøå ÆØÅ';
const run = promisify(execFile);

// Select only this test process's dialog and the edit control containing
// Typewriter's generated filename. Never send keys to the foreground window.
const saveDialog = String.raw`
using namespace System.Windows.Automation
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class TestSaveDialog {
    [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageW")]
    private static extern IntPtr Read(IntPtr window, uint msg, int n, StringBuilder text);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageW")]
    private static extern IntPtr Send(IntPtr window, uint msg, int n, string text);
    public static string Name(IntPtr window) {
        var value = new StringBuilder(1024);
        Read(window, 0x000D, value.Capacity, value);
        return value.ToString();
    }
    public static void Save(IntPtr field, IntPtr button, string path) {
        Send(field, 0x000C, 0, path);
        if (Name(field) != path) throw new Exception("Wrong export destination");
        Send(button, 0x00F5, 0, null);
    }
}
'@
$app = Get-Process -Id ([int]$env:TYPEWRITER_TEST_PID)
if ($app.Path -ne $env:TYPEWRITER_TEST_EXE) { throw 'Unexpected application' }
$target = $env:TYPEWRITER_TEST_FILE
if (Test-Path -LiteralPath $target) { throw 'Export file already exists' }
$window = [AndCondition]::new(
    [PropertyCondition]::new([AutomationElement]::ProcessIdProperty, [int]$app.Id),
    [PropertyCondition]::new([AutomationElement]::NameProperty, 'Export draft'))
$edit = [AndCondition]::new(
    [PropertyCondition]::new([AutomationElement]::AutomationIdProperty, '1001'),
    [PropertyCondition]::new([AutomationElement]::ClassNameProperty, 'Edit'))
$save = [AndCondition]::new(
    [PropertyCondition]::new([AutomationElement]::AutomationIdProperty, '1'),
    [PropertyCondition]::new([AutomationElement]::ClassNameProperty, 'Button'))
$pattern = '^draft-\d{4}-\d{2}-\d{2}-\d{6}(' + [regex]::Escape([IO.Path]::GetExtension($target)) + ')?$'
$limit = [DateTime]::UtcNow.AddSeconds(10)
while ([DateTime]::UtcNow -lt $limit -and !$app.HasExited) {
    Start-Sleep -Milliseconds 100
    $dialog = [AutomationElement]::RootElement.FindFirst([TreeScope]::Children, $window)
    if (!$dialog) {
        $owner = [AutomationElement]::FromHandle($app.MainWindowHandle)
        if ($owner) { $dialog = $owner.FindFirst([TreeScope]::Descendants, $window) }
    }
    if (!$dialog) { continue }
    $button = $dialog.FindFirst([TreeScope]::Descendants, $save)
    if (!$button -or !$button.Current.IsEnabled) { continue }
    foreach ($field in $dialog.FindAll([TreeScope]::Descendants, $edit)) {
        $handle = $field.Current.NativeWindowHandle
        if ([TestSaveDialog]::Name($handle) -notmatch $pattern) { continue }
        [TestSaveDialog]::Save($handle, $button.Current.NativeWindowHandle, $target)
        exit 0
    }
}
if ($dialog) {
    $fields = foreach ($field in $dialog.FindAll([TreeScope]::Descendants, $edit)) {
        $field.Current.AutomationId
    }
    throw "Save As control not found. Edit fields: $fields"
}
throw 'Could not find the expected Export draft dialog'
`;

async function exportFiles(page, child) {
  assert.equal(await realpath(profile), profile);
  for (const ext of ['txt', 'rtf', 'docx', 'odt']) {
    const file = join(profile, `sample.${ext}`);
    await page.locator('#export').click();
    await Promise.all([
      page.getByRole('menuitem', { name: `.${ext}` }).click(),
      run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', saveDialog], {
        timeout: 20000,
        windowsHide: true,
        env: {
          ...process.env,
          TYPEWRITER_TEST_EXE: exe,
          TYPEWRITER_TEST_PID: String(child.pid),
          TYPEWRITER_TEST_FILE: file,
        },
      }),
    ]);
    await expect
      .poll(() =>
        readFile(file).then(
          (data) => data.length,
          () => 0,
        ),
      )
      .toBeGreaterThan(0);
    await expect(page.locator('#draft')).toBeFocused();
    await expect(page.locator('#draft')).toHaveValue(sample);
    await expect(page.locator('#notice')).toBeEmpty();
    const bytes = await readFile(file);
    if (ext === 'txt') assert.deepEqual(bytes, Buffer.from(sample));
    else if (ext === 'rtf') assert.match(bytes.toString(), /^\{\\rtf1/);
    else {
      const xml = strFromU8(
        unzipSync(bytes)[ext === 'docx' ? 'word/document.xml' : 'content.xml'],
      );
      for (const paragraph of sample.split('\n')) assert(xml.includes(paragraph));
    }
    console.log(`Native .${ext} export passed.`);
  }
}

async function launch() {
  const child = spawn(exe, [], {
    stdio: 'ignore',
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-address=127.0.0.1 --remote-debugging-port=0',
    },
  });
  await once(child, 'spawn');
  return child;
}

// Discover only the endpoint belonging to this disposable profile.
async function connect(child) {
  for (let attempt = 0; attempt < 150; attempt++) {
    assert.equal(
      child.exitCode,
      null,
      'Close other Typewriter instances before testing.',
    );
    for (const file of ports) {
      const info = await readFile(file, 'utf8').catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return '';
      });
      const [port, path] = info.trim().split(/\r?\n/);
      if (/^\d+$/.test(port) && /^\/devtools\/browser\/[\da-f-]+$/i.test(path)) {
        return chromium.connectOverCDP(`ws://127.0.0.1:${port}${path}`, {
          timeout: 10000,
        });
      }
    }
    await sleep(100);
  }
  throw new Error('WebView2 did not expose a test endpoint.');
}

async function close(child) {
  if (child.exitCode !== null) return;
  try {
    await run(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `$p = Get-Process -Id ${child.pid} -ErrorAction Stop
       if ($p.Path -ne $env:TYPEWRITER_TEST_EXE -or !$p.CloseMainWindow()) { exit 1 }`,
      ],
      { windowsHide: true, env: { ...process.env, TYPEWRITER_TEST_EXE: exe } },
    );
    await expect.poll(() => child.exitCode).toBe(0);
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

async function withApp(test) {
  for (const path of ports) await rm(path, { force: true });
  const child = await launch();
  let browser;
  try {
    browser = await connect(child);
    const context = browser.contexts()[0];
    const page =
      context.pages()[0] ?? (await context.waitForEvent('page', { timeout: 10000 }));
    page.setDefaultTimeout(10000);
    await expect(page).toHaveURL(/^https?:\/\/tauri\.localhost\//);
    page.on('pageerror', (error) => console.error(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') console.error(message.text());
    });
    const draft = page.locator('#draft');
    // Allow first-run storage initialisation to complete before testing reload.
    await expect(draft).toBeEditable({ timeout: 10000 });
    await context.setOffline(true);
    const external = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (/^https?:$/.test(url.protocol) && !url.hostname.endsWith('.localhost')) {
        external.push(url.href);
      }
    });
    await page.reload();
    await expect(draft).toBeEditable({ timeout: 10000 });
    await test(page, draft, child);
    assert.deepEqual(external, []);
    assert.equal(child.exitCode, null);
  } catch (error) {
    console.error(error.message.slice(-600));
    throw error;
  } finally {
    try {
      await close(child);
    } finally {
      await browser?.close();
    }
  }
}

try {
  await withApp(async (page, draft) => {
    await expect(draft).toHaveValue('');
    await draft.focus();
    await page.keyboard.insertText(sample);
    for (const key of ['Backspace', 'Control+z', 'Control+a', 'Delete']) {
      await draft.press(key);
      await expect(draft).toHaveValue(sample);
    }
    await expect(page.locator('#save-status')).toHaveAttribute('data-state', 'saved');
    const second = await launch();
    try {
      await expect.poll(() => second.exitCode).toBe(0);
    } finally {
      if (second.exitCode === null) second.kill();
    }
    await page.reload();
    await expect(draft).toHaveValue(sample);
    console.log(
      'Offline reload, append-only typing, autosave and single instance passed.',
    );
  });

  await withApp(async (page, draft, child) => {
    await expect(draft).toHaveValue(sample);
    await page.locator('#export').click();
    await expect(page.getByRole('menuitem')).toHaveText([
      /\.txt$/,
      /\.rtf$/,
      /\.docx$/,
      /\.odt$/,
    ]);
    await page.keyboard.press('Escape');
    if (args.includes('--exports')) await exportFiles(page, child);
    await page.locator('#new-draft').click();
    await page.locator('#clear').click();
    await expect(draft).toHaveValue('');
    await page.reload();
    await expect(draft).toBeEditable();
    await expect(draft).toHaveValue('');
    console.log(
      'Draft restoration after relaunch, export menu and confirmed clear passed.',
    );
  });
} finally {
  assert.equal(await realpath(profile), profile);
  await rm(profile, { recursive: true, maxRetries: 10, retryDelay: 150 });
}
