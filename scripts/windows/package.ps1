#Requires -Version 5.1
# Build and stage the two files to attach to a Windows release.
[CmdletBinding()]
param([switch]$UseExistingBuild)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath "$PSScriptRoot\..\..").Path
$oldPath = $env:Path
$oldCargoHome = $env:CARGO_HOME
$oldRustupHome = $env:RUSTUP_HOME
Push-Location -LiteralPath $root
try {
  $version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
  $config = Get-Content -LiteralPath 'src-tauri\tauri.conf.json' -Raw | ConvertFrom-Json
  if ($version -ne $config.version -or $config.bundle.windows.webviewInstallMode.type -ne 'fixedRuntime') {
    throw 'Check the app version and fixed WebView2 installation mode.'
  }
  # Update the URL, version and checksum together when refreshing WebView2.
  $runtimeVersion = '159.0.4402.78'
  $uri = 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/bedba21e-005c-4139-81c2-3d01146d4940/Microsoft.WebView2.FixedVersionRuntime.159.0.4402.78.x64.cab'
  $expected = 'D54077F554CD2C9091184320396A4264DC21507C21C5985B487287AB9840682A'
  $runtime = Join-Path $root 'src-tauri\WebView2'
  if (!(Test-Path -LiteralPath $runtime)) {
    $tools = New-Item -ItemType Directory -Path 'src-tauri\target\.tauri' -Force
    $cab = Join-Path $tools.FullName "WebView2.$runtimeVersion.x64.cab"
    if (!(Test-Path -LiteralPath $cab)) {
      Invoke-WebRequest -Uri $uri -UseBasicParsing -OutFile $cab
    }
    if ((Get-FileHash -LiteralPath $cab -Algorithm SHA256).Hash -ne $expected) {
      throw "WebView2 CAB checksum mismatch. Check $cab before retrying."
    }
    $staging = New-Item -ItemType Directory -Path (Join-Path $tools.FullName ([guid]::NewGuid().ToString()))
    expand.exe $cab '-F:*' $staging.FullName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to extract WebView2.' }
    $source = (Resolve-Path -LiteralPath (Join-Path $staging.FullName "Microsoft.WebView2.FixedVersionRuntime.$runtimeVersion.x64")).Path
    if (!$source.StartsWith($staging.FullName + '\') -or !$runtime.StartsWith($root + '\src-tauri\')) {
      throw 'Unexpected WebView2 build directory.'
    }
    Move-Item -LiteralPath $source -Destination $runtime
  }
  $exe = Get-Item -LiteralPath "$runtime\msedgewebview2.exe"
  $signature = Get-AuthenticodeSignature -LiteralPath $exe.FullName
  if ($exe.VersionInfo.FileVersion -ne $runtimeVersion -or $signature.Status -ne 'Valid' -or
      $signature.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation,') {
    throw 'Check the WebView2 version and Microsoft signature.'
  }
  if (!$UseExistingBuild) {
    # Prefer a standard Rust installation. A local toolchain also works.
    if (!(Get-Command cargo.exe -ErrorAction SilentlyContinue)) {
      $cache = Join-Path $root 'node_modules\.cache\winbuild'
      if (!(Test-Path -LiteralPath "$cache\cargo\bin\cargo.exe")) {
        throw 'Install the Rust x64 MSVC toolchain before building Typewriter.'
      }
      $env:CARGO_HOME = Join-Path $cache 'cargo'
      $env:RUSTUP_HOME = Join-Path $cache 'rustup'
      $env:Path = "$cache\cargo\bin;$oldPath"
    }
    npm.cmd run build:windows
    if ($LASTEXITCODE -ne 0) { throw 'Windows build failed.' }
  }

  $release = 'src-tauri\target\release'
  $setup = Get-Item -LiteralPath "$release\bundle\nsis\Typewriter_$($version)_x64-setup.exe"
  $nsis = Get-Content -LiteralPath "$release\nsis\x64\installer.nsi" -Raw
  if (!$nsis.Contains('WebView2\msedgewebview2.exe') -or !$nsis.Contains('!define INSTALLWEBVIEW2MODE ""')) {
    throw 'The installer must include the local WebView2 runtime.'
  }

  $folder = New-Item -ItemType Directory -Path "release\v$version" -Force
  $name = "Typewriter-$version-x64-Setup.exe"
  $output = Join-Path $folder.FullName $name
  Copy-Item -LiteralPath $setup.FullName -Destination $output
  $hash = (Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash
  Set-Content -LiteralPath (Join-Path $folder.FullName 'SHA256SUMS.txt') -Value "$hash  $name" -Encoding ascii
  Write-Output "Installer: $output"
  Write-Output "SHA-256: $hash"
} finally {
  $env:Path = $oldPath
  $env:CARGO_HOME = $oldCargoHome
  $env:RUSTUP_HOME = $oldRustupHome
  Pop-Location
}
