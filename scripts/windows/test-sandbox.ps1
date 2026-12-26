#Requires -Version 5.1
# Requires the Windows Sandbox CLI (Windows 11 24H2 or later).
[CmdletBinding()]
param(
  [Parameter(Mandatory)]
  [string]$Installer
)

$ErrorActionPreference = 'Stop'
$wsb = (Get-Command wsb.exe -CommandType Application).Source
$setup = Get-Item -LiteralPath $Installer
if ($setup.PSIsContainer -or $setup.Extension -ne '.exe') {
  throw 'Pass the path to the Typewriter NSIS setup executable.'
}

# Only the test inputs are exposed. The separate output folder starts empty.
$id = [guid]::NewGuid().ToString()
$run = Join-Path $env:TEMP "Typewriter-test-$id"
$inputs = Join-Path $run 'inputs'
$results = Join-Path $run 'results'
New-Item -ItemType Directory -Path $run, $inputs, $results | Out-Null
$copy = Join-Path $inputs 'setup.exe'
Copy-Item -LiteralPath $setup.FullName -Destination $copy
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'sandbox-guest.ps1') -Destination $inputs
Write-Output "Offline test results: $results"
Write-Output "Installer SHA-256: $((Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash)"

[xml]$config = @"
<Configuration>
  <Networking>Disable</Networking>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <MappedFolders>
    <MappedFolder>
      <HostFolder>$([Security.SecurityElement]::Escape($inputs))</HostFolder>
      <SandboxFolder>C:\TypewriterInput</SandboxFolder>
      <ReadOnly>true</ReadOnly>
    </MappedFolder>
    <MappedFolder>
      <HostFolder>$([Security.SecurityElement]::Escape($results))</HostFolder>
      <SandboxFolder>C:\TypewriterResults</SandboxFolder>
      <ReadOnly>false</ReadOnly>
    </MappedFolder>
  </MappedFolders>
  <LogonCommand>
    <Command>powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File C:\TypewriterInput\sandbox-guest.ps1</Command>
  </LogonCommand>
</Configuration>
"@

try {
  & $wsb start --id $id --config $config.OuterXml
  if ($LASTEXITCODE -ne 0) { throw "Windows Sandbox could not start ($LASTEXITCODE)." }
  try {
    # A desktop session triggers LogonCommand in the isolated guest.
    Start-Process -FilePath $wsb -ArgumentList 'connect', '--id', $id -WindowStyle Hidden
    $status = Join-Path $results 'status.txt'
    $log = Join-Path $results 'test.log'
    $deadline = (Get-Date).AddMinutes(8)
    while (!(Test-Path -LiteralPath $status) -and (Get-Date) -lt $deadline) {
      Start-Sleep -Seconds 2
    }
    if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log }
    if (!(Test-Path -LiteralPath $status)) { throw "Sandbox test timed out. See $results" }
    if ((Get-Content -LiteralPath $status -Raw).Trim() -ne 'PASS') {
      throw "Offline installer test failed. See $results"
    }
    Write-Output 'PASS: Offline installation, application launch, close and uninstall.'
  } finally {
    & $wsb stop --id $id
    if ($LASTEXITCODE -ne 0) { Write-Warning "Check sandbox $id with wsb.exe list." }
  }
} finally {
  # Keep just the small diagnostic files. Never delete a user-supplied path.
  Remove-Item -LiteralPath $copy
}
