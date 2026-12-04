# Installs, launches, checks and uninstalls a KnotCanvas build on Windows.
# Runs on a CI runner; it is not a substitute for the manual checklist in
# docs/WINDOWS_RELEASE.md.
param(
  [Parameter(Mandatory)] [string] $Installer,
  [Parameter(Mandatory)] [string] $PortableZip
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Assert($Condition, $Message) {
  if (-not $Condition) { throw "FAILED: $Message" }
  Write-Host "ok - $Message"
}

# msedgedriver must match the installed WebView2 runtime.
$clientKeys = @(
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
  'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
  'HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
)
$webview = $clientKeys | ForEach-Object { (Get-ItemProperty -Path $_ -Name pv -ErrorAction SilentlyContinue).pv } |
  Where-Object { $_ -and $_ -ne '0.0.0.0' } | Select-Object -First 1
Assert $webview 'the WebView2 runtime is installed on the runner'
Write-Host "WebView2 runtime $webview"

$work = Join-Path $env:RUNNER_TEMP 'knotcanvas-smoke'
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item $work -ItemType Directory | Out-Null
$driverZip = Join-Path $work 'edgedriver.zip'
Invoke-WebRequest "https://msedgedriver.microsoft.com/$webview/edgedriver_win64.zip" -OutFile $driverZip
Expand-Archive $driverZip (Join-Path $work 'edgedriver')
$nativeDriver = Join-Path $work 'edgedriver\msedgedriver.exe'
Assert (Test-Path $nativeDriver) 'msedgedriver was downloaded'

# --- Installed application -------------------------------------------------
$installDir = Join-Path $env:LOCALAPPDATA 'KnotCanvas'
$installed = Join-Path $installDir 'KnotCanvas.exe'
$uninstaller = Join-Path $installDir 'uninstall.exe'
Assert (-not (Test-Path $installed)) 'KnotCanvas is not installed before the test'

$process = Start-Process $Installer -ArgumentList '/S' -Wait -PassThru
Assert ($process.ExitCode -eq 0) 'the installer completed silently'
Assert (Test-Path $installed) "the application was installed to $installDir"
Assert (Test-Path $uninstaller) 'an uninstaller was installed'
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\KnotCanvas.lnk'
Assert (Test-Path $shortcut) 'a Start menu shortcut was created'

node scripts/smoke-test.mjs --app $installed --native-driver $nativeDriver
Assert ($LASTEXITCODE -eq 0) 'the installed application passed the WebDriver check'

# `_?=` makes the NSIS uninstaller run in place so -Wait covers the whole uninstall.
$process = Start-Process $uninstaller -ArgumentList '/S', "_?=$installDir" -Wait -PassThru
Assert ($process.ExitCode -eq 0) 'the uninstaller completed silently'
Assert (-not (Test-Path $installed)) 'the application was removed'

# --- Portable application --------------------------------------------------
$portableRoot = Join-Path $work 'portable'
Expand-Archive $PortableZip $portableRoot
$portable = Join-Path $portableRoot 'KnotCanvas\KnotCanvas.exe'
$dataDir = Join-Path $portableRoot 'KnotCanvas\KnotCanvasData'
Assert (Test-Path $portable) 'the portable ZIP contains KnotCanvas.exe'
Assert (Test-Path (Join-Path $portableRoot 'KnotCanvas\KnotCanvas.portable')) 'the portable ZIP contains the portable marker'
Assert (-not (Test-Path $dataDir)) 'the portable ZIP ships without a data folder'

$profileData = Join-Path $env:LOCALAPPDATA 'io.github.sebohasee.knotcanvas'
Remove-Item $profileData -Recurse -Force -ErrorAction SilentlyContinue

node scripts/smoke-test.mjs --app $portable --native-driver $nativeDriver --expect-data-dir $dataDir
Assert ($LASTEXITCODE -eq 0) 'the portable application passed the WebDriver check'
Assert (-not (Test-Path $profileData)) 'portable mode wrote nothing to the user profile'

Write-Host 'Windows smoke test passed.'
