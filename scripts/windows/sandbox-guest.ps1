#Requires -Version 5.1
# Guest only. Use test-sandbox.ps1 on the host.
$ErrorActionPreference = 'Stop'
if ($PSScriptRoot -ne 'C:\TypewriterInput' -or $env:USERNAME -ne 'WDAGUtilityAccount') {
  throw 'This test runs only in the temporary Windows Sandbox desktop.'
}

function Write-TestEvent([string]$Message) {
  Add-Content -LiteralPath 'C:\TypewriterResults\test.log' -Value "$(Get-Date -Format o) $Message"
}

function Get-WebViewVersion {
  $client = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
  foreach ($root in 'HKLM:\Software\WOW6432Node', 'HKCU:\Software') {
    $version = Get-ItemPropertyValue -LiteralPath "$root\$client" -Name pv -ErrorAction SilentlyContinue
    if ($version -and $version -ne '0.0.0.0') { return $version }
  }
  return 'missing'
}

function Write-RuntimeStatus([string]$Stage) {
  $version = Get-WebViewVersion
  $locations = @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA)
  $found = $false
  foreach ($location in $locations) {
    if (Test-Path -LiteralPath "$location\Microsoft\EdgeWebView\Application\$version\msedgewebview2.exe") {
      $found = $true
    }
  }
  Write-TestEvent "WebView2 $Stage setup. Registered: $version. Executable present: $found."
}

function Invoke-Setup([string]$File, [string]$Arguments) {
  $setup = Start-Process -FilePath $File -ArgumentList $Arguments -PassThru -WindowStyle Hidden
  if (!$setup.WaitForExit(240000)) { throw "Timed out waiting for $File." }
  if ($setup.ExitCode -ne 0) { throw "$File exited with code $($setup.ExitCode)." }
}

function Initialize-WindowProbe {
  # Process.MainWindowHandle omits hidden windows. Enumerate the sandbox app's
  # top-level windows and verify ownership again immediately before closing.
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class TypewriterWindow {
  private delegate bool Visitor(IntPtr hwnd, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(Visitor visit, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int length);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg,
    IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out UIntPtr result);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg,
    IntPtr wParam, IntPtr lParam);

  static bool BelongsTo(IntPtr hwnd, int expected) {
    int pid;
    return GetWindowThreadProcessId(hwnd, out pid) != 0 && pid == expected;
  }
  public static IntPtr Find(int pid, out string diagnostics) {
    IntPtr match = IntPtr.Zero;
    var windows = new StringBuilder();
    EnumWindows(delegate(IntPtr hwnd, IntPtr data) {
      if (!BelongsTo(hwnd, pid)) return true;
      var title = new StringBuilder(256);
      GetWindowText(hwnd, title, title.Capacity);
      windows.AppendFormat(" [{0}: {1}]", hwnd, title);
      if (title.ToString() != "Typewriter") return true;
      UIntPtr result;
      // WM_NULL with SMTO_ABORTIFHUNG checks that the window processes messages.
      if (SendMessageTimeout(hwnd, 0, IntPtr.Zero, IntPtr.Zero, 2, 1000, out result) != IntPtr.Zero)
        match = hwnd;
      return true;
    }, IntPtr.Zero);
    diagnostics = windows.Length == 0 ? "none" : windows.ToString();
    return match;
  }
  public static bool Close(int pid, IntPtr hwnd) {
    const uint WM_CLOSE = 0x0010;
    return BelongsTo(hwnd, pid) && PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
  }
}
'@
}

try {
  Write-TestEvent 'Checking sandbox networking.'
  $online = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
    Where-Object { $_.NetworkInterfaceType -ne 'Loopback' -and $_.OperationalStatus -eq 'Up' }
  if ($online) { throw 'A non-loopback network adapter is active.' }
  Write-TestEvent 'Offline. No active network adapters.'
  Write-RuntimeStatus 'before'

  $installDir = Join-Path $env:LOCALAPPDATA 'TypewriterOfflineTest'
  $binary = Join-Path $installDir 'typewriter.exe'
  $uninstall = Join-Path $installDir 'uninstall.exe'
  if (Test-Path -LiteralPath $installDir) { throw 'Expected an empty sandbox.' }
  # NSIS requires the /D parameter last, with no quotation marks.
  Invoke-Setup 'C:\TypewriterInput\setup.exe' "/S /D=$installDir"
  Write-RuntimeStatus 'after'
  if (!(Test-Path -LiteralPath $binary) -or !(Test-Path -LiteralPath $uninstall)) {
    throw "Expected Typewriter and its uninstaller in $installDir."
  }
  $embedded = Get-Item -LiteralPath "$installDir\WebView2\msedgewebview2.exe"
  Write-TestEvent "Installed bundled WebView2 $($embedded.VersionInfo.FileVersion)."

  Initialize-WindowProbe
  # The editor needs a real foreground window in the guest for first launch.
  # The host keeps this entire disposable desktop hidden.
  $app = [System.Diagnostics.Process]::Start($binary)
  Write-TestEvent "Started $binary (PID $($app.Id))."
  $deadline = (Get-Date).AddSeconds(75)
  $diagnostics = ''
  do {
    Start-Sleep -Milliseconds 500
    $app.Refresh()
    if ($app.HasExited) { throw "Typewriter exited early ($($app.ExitCode))." }
    if ($app.MainWindowTitle -eq 'Error') {
      Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
      $dialog = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
      $children = $dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
      $detail = ($children | ForEach-Object { $_.Current.Name }) -join ' '
      throw "Typewriter startup error: $detail"
    }
    $window = [TypewriterWindow]::Find($app.Id, [ref]$diagnostics)
    $webviews = @(Get-Process -Name msedgewebview2 -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -eq $embedded.FullName })
    if ((Get-Date) -ge $deadline) {
      throw "Window startup failed. WebView2 processes: $($webviews.Count). Windows: $diagnostics"
    }
  } until ($window -ne [IntPtr]::Zero -and $webviews.Count -gt 1 -and $app.MainWindowHandle -eq $window)
  Write-TestEvent "Responsive Typewriter window $window. WebView2 processes: $($webviews.Count)."
  # Allow WebView2 to finish creating its profile on a clean installation.
  Start-Sleep -Seconds 5
  $app.Refresh()
  if (![TypewriterWindow]::Close($app.Id, $window) -or !$app.WaitForExit(30000)) {
    [void][TypewriterWindow]::Find($app.Id, [ref]$diagnostics)
    throw "Typewriter did not close normally. Windows: $diagnostics"
  }
  Write-TestEvent 'Application closed.'

  Invoke-Setup $uninstall '/S'
  # NSIS can hand off removal to a temporary child process.
  $deadline = (Get-Date).AddSeconds(30)
  while ((Test-Path -LiteralPath $binary) -or (Test-Path -LiteralPath $uninstall) -or (Test-Path -LiteralPath $embedded.FullName)) {
    if ((Get-Date) -ge $deadline) { throw 'Uninstall left application files behind.' }
    Start-Sleep -Milliseconds 500
  }
  Write-TestEvent 'Uninstalled successfully.'
  Set-Content -LiteralPath 'C:\TypewriterResults\status.txt' -Value 'PASS'
} catch {
  Write-TestEvent "FAIL line $($_.InvocationInfo.ScriptLineNumber): $($_.Exception.Message)"
  Set-Content -LiteralPath 'C:\TypewriterResults\status.txt' -Value 'FAIL'
}
