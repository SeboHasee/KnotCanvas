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
function Save-Diagnostics($Label, $LogFile) {
  try {
    $directory = Join-Path $PWD 'smoke-diagnostics'
    New-Item $directory -ItemType Directory -Force | Out-Null
    if ($LogFile -and (Test-Path $LogFile)) {
      Copy-Item $LogFile (Join-Path $directory "$Label-knotcanvas.log")
      Write-Host "Application log ($Label):`n$(Get-Content $LogFile -Raw)"
    }
    $processes = Get-Process | Where-Object { $_.ProcessName -match 'KnotCanvas|msedgewebview2' } |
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

$work = Join-Path $env:RUNNER_TEMP 'knotcanvas-smoke'
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item $work -ItemType Directory | Out-Null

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

$installedLog = Join-Path $profileData 'logs\knotcanvas.log'
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'ui-check-windows.ps1') -App $installed -ExpectLogFile $installedLog
if ($LASTEXITCODE -ne 0) { Save-Diagnostics 'installed-editor-failure' $installedLog }
Assert ($LASTEXITCODE -eq 0) 'the installed application passed the editor check'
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

$portableLog = Join-Path $dataDir 'logs\knotcanvas.log'
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'ui-check-windows.ps1') -App $portable -ExpectDataDir $dataDir -ExpectLogFile $portableLog
if ($LASTEXITCODE -ne 0) { Save-Diagnostics 'portable-editor-failure' $portableLog }
Assert ($LASTEXITCODE -eq 0) 'the portable application passed the editor check'
Stop-KnotCanvas
Assert (-not (Test-Path $profileData)) 'portable mode wrote nothing to the user profile'

Write-Host 'Windows smoke test passed.'
