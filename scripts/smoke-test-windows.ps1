# Installs, launches, checks and uninstalls a KnotCanvas build on Windows.
# Runs on a CI runner; it is not a substitute for the manual checklist in
# docs/WINDOWS_RELEASE.md.
param(
  [Parameter(Mandatory)] [string] $Installer,
  [Parameter(Mandatory)] [string] $PortableZip
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$Installer = (Resolve-Path $Installer).Path
$PortableZip = (Resolve-Path $PortableZip).Path

function Assert($Condition, $Message) {
  if (-not $Condition) { throw "FAILED: $Message" }
  Write-Host "ok - $Message"
}

# Record what is on screen and which processes are alive. Never fails the test itself.
function Save-Diagnostics($Label) {
  try {
    $directory = Join-Path $PWD 'smoke-diagnostics'
    New-Item $directory -ItemType Directory -Force | Out-Null
    $processes = Get-Process | Where-Object { $_.ProcessName -match 'KnotCanvas|msedgewebview2|msedgedriver|tauri-driver' } |
      Select-Object Id, ProcessName, MainWindowTitle | Format-Table -AutoSize | Out-String
    Write-Host "Processes ($Label):`n$processes"
    $processes | Set-Content (Join-Path $directory "$Label-processes.txt")
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $screen = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $bitmap = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen($screen.Left, $screen.Top, 0, 0, $bitmap.Size)
    $bitmap.Save((Join-Path $directory "$Label.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose(); $bitmap.Dispose()
  } catch {
    Write-Host "Could not save diagnostics for ${Label}: $_"
  }
}

function Stop-KnotCanvas {
  Get-Process -Name KnotCanvas -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 2
}

# msedgedriver must match the installed WebView2 runtime.
$clientKeys = @(
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
  'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
  'HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
)
$webview = $null
foreach ($key in $clientKeys) {
  $item = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
  if ($item -and $item.PSObject.Properties['pv'] -and $item.pv -ne '0.0.0.0') { $webview = $item.pv; break }
}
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

$profileData = Join-Path $env:LOCALAPPDATA 'io.github.sebohasee.knotcanvas'
Remove-Item $profileData -Recurse -Force -ErrorAction SilentlyContinue

# Plain launch, as a user would: the process must stay up and initialise WebView2.
$app = Start-Process $installed -PassThru
Start-Sleep -Seconds 15
$app.Refresh()
Save-Diagnostics 'installed-launch'
Assert (-not $app.HasExited) 'the installed application stays running after launch'
Assert (Test-Path (Join-Path $profileData 'EBWebView')) 'the installed application initialised WebView2 in the user profile'
Stop-KnotCanvas

node scripts/smoke-test.mjs --app $installed --native-driver $nativeDriver
if ($LASTEXITCODE -ne 0) { Save-Diagnostics 'installed-webdriver-failure' }
Assert ($LASTEXITCODE -eq 0) 'the installed application passed the WebDriver check'
Stop-KnotCanvas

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

Remove-Item $profileData -Recurse -Force -ErrorAction SilentlyContinue

$app = Start-Process $portable -PassThru
Start-Sleep -Seconds 15
$app.Refresh()
Save-Diagnostics 'portable-launch'
Assert (-not $app.HasExited) 'the portable application stays running after launch'
Assert (Test-Path (Join-Path $dataDir 'EBWebView')) 'the portable application initialised WebView2 in KnotCanvasData'
Stop-KnotCanvas

node scripts/smoke-test.mjs --app $portable --native-driver $nativeDriver --expect-data-dir $dataDir
if ($LASTEXITCODE -ne 0) { Save-Diagnostics 'portable-webdriver-failure' }
Assert ($LASTEXITCODE -eq 0) 'the portable application passed the WebDriver check'
Stop-KnotCanvas
Assert (-not (Test-Path $profileData)) 'portable mode wrote nothing to the user profile'

Write-Host 'Windows smoke test passed.'
