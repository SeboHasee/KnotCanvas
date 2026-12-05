# Drives a built KnotCanvas executable the way a user or a screen reader does:
# through Windows UI Automation. Nothing is injected into the application and
# it is started exactly as a user starts it.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/ui-check-windows.ps1 `
#     -App <KnotCanvas.exe> [-ExpectDataDir <folder that must be non-empty afterwards>]
#
# Written for Windows PowerShell 5.1, which always has the UI Automation assemblies.
param(
  [Parameter(Mandatory = $true)] [string] $App,
  [string] $ExpectDataDir
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$Automation = [System.Windows.Automation.AutomationElement]
$Everything = [System.Windows.Automation.Condition]::TrueCondition
$Descendants = [System.Windows.Automation.TreeScope]::Descendants

$App = (Resolve-Path $App).Path
$script:process = $null
$script:window = $null

function Check($Condition, $Message) {
  if (-not $Condition) { throw "FAILED: $Message" }
  Write-Host "ok - $Message"
}

# The native window and its accessibility provider can change during startup.
function Update-Window {
  $script:process.Refresh()
  $handle = $script:process.MainWindowHandle
  if ($handle -eq [IntPtr]::Zero) {
    $script:window = $null
    return $false
  }
  $script:window = $Automation::FromHandle($handle)
  return $true
}

# Names of everything in the window: buttons, labels and text.
function Get-Names {
  if (-not (Update-Window)) { return }
  $names = New-Object System.Collections.Generic.List[string]
  foreach ($element in $script:window.FindAll($Descendants, $Everything)) {
    try { $name = $element.Current.Name } catch { continue }
    if ($name) { $names.Add($name.Trim()) }
  }
  # Emit individual names so pipeline filters match one label at a time.
  return $names
}

function Find-Named($Name) {
  if (-not (Update-Window)) { return $null }
  $condition = New-Object System.Windows.Automation.PropertyCondition($Automation::NameProperty, $Name)
  return $script:window.FindFirst($Descendants, $condition)
}

# Repeat $Probe until it returns something, or fail with what the window contains.
function Wait-For($Description, [scriptblock] $Probe, $TimeoutSeconds = 60) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $lastError = $null
  while ((Get-Date) -lt $deadline) {
    if ($script:process.HasExited) { throw "FAILED: the application exited with code $($script:process.ExitCode) while waiting for: $Description" }
    try {
      $result = & $Probe
      if ($result) { return $result }
    } catch { $lastError = $_ }
    Start-Sleep -Milliseconds 500
  }
  $seen = try { (Get-Names | Select-Object -First 80) -join ' | ' } catch { "unavailable: $_" }
  throw "FAILED: timed out waiting for: $Description. Last error: $lastError. The window contains: $seen"
}

function Start-Editor {
  $script:process = Start-Process $App -PassThru
  $script:window = $null
  Wait-For 'the application window' {
    Update-Window
  } | Out-Null
  Wait-For 'the pattern canvas' { Find-Named 'Pattern canvas' } | Out-Null
}

function Stop-Editor {
  if ($script:process -and -not $script:process.HasExited) { Stop-Process -Id $script:process.Id -Force }
  Start-Sleep -Seconds 3
}

function Invoke-Button($Name) {
  $button = Wait-For "the $Name button" { Find-Named $Name } 20
  $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}

function Get-ColorCount {
  foreach ($name in Get-Names) {
    if ($name -match '^([0-9]+) colors$') {
      $count = 0
      if ([int]::TryParse($Matches[1], [ref]$count) -and $count -ge 1) { return $count }
    }
  }
  return $null
}

# The native save dialog belongs to the application but is a window of its own.
function Find-SaveDialog {
  if (-not (Update-Window)) { return $null }
  $dialogClass = New-Object System.Windows.Automation.PropertyCondition($Automation::ClassNameProperty, '#32770')
  $owned = $script:window.FindFirst($Descendants, $dialogClass)
  if ($owned) { return $owned }
  foreach ($candidate in $Automation::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $dialogClass)) {
    if ($candidate.Current.ProcessId -eq $script:process.Id) { return $candidate }
  }
  return $null
}

try {
  Start-Editor
  Check $true 'the editor rendered inside the application window'
  $names = Get-Names
  Check ($names -contains 'Recovery is stored locally on this PC.') 'the desktop platform layer is active'
  $count = Wait-For 'a positive palette count in the status bar' { Get-ColorCount } 15
  Check $true "the status bar shows the palette ($count colors)"

  Invoke-Button '+ Add'
  $expected = "$($count + 1) colors"
  Wait-For "the status bar to show $expected" { (Get-Names) -contains $expected } 15 | Out-Null
  Check $true 'the editor responds to input'
  Check ((Get-Names) -contains 'Unsaved changes') 'the edit is tracked as unsaved'

  Invoke-Button 'Save project'
  $dialog = Wait-For 'the native save dialog' { Find-SaveDialog } 30
  Check $true "the native save command opened a Windows dialog ($($dialog.Current.Name))"
  try {
    $dialog.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close()
  } catch {
    $cancel = New-Object System.Windows.Automation.PropertyCondition($Automation::NameProperty, 'Cancel')
    $dialog.FindFirst($Descendants, $cancel).GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  }
  Wait-For 'the save dialog to close' { -not (Find-SaveDialog) } 15 | Out-Null
  Check ((Get-Names) -contains 'Unsaved changes') 'cancelling the dialog saves nothing and keeps the editor running'

  # Recovery is written half a second after an edit; give the webview time to put it on disk.
  Start-Sleep -Seconds 6
  Stop-Editor
  Start-Editor
  Wait-For "the restarted editor to show $expected" { (Get-Names) -contains $expected } 30 | Out-Null
  Check $true 'the edit was recovered after the application was closed and started again'
  Stop-Editor

  if ($ExpectDataDir) {
    $stored = (Test-Path $ExpectDataDir) -and @(Get-ChildItem $ExpectDataDir -Force).Count -gt 0
    Check $stored "data was stored in $ExpectDataDir"
  }
  Write-Host 'Editor check passed.'
  exit 0
} catch {
  # The application is left running so the caller can take a screenshot of it.
  Write-Host $_.Exception.ToString()
  Write-Host $_.ScriptStackTrace
  try {
    $script:process.Refresh()
    Write-Host "Application: $App; PID: $($script:process.Id); window handle: $($script:process.MainWindowHandle); title: $($script:process.MainWindowTitle)"
    if (Update-Window) {
      Write-Host "UI Automation root: $($script:window.Current.Name); class: $($script:window.Current.ClassName); process: $($script:window.Current.ProcessId)"
      Write-Host "Accessible names: $((Get-Names | Select-Object -First 80) -join ' | ')"
    }
  } catch { Write-Host "Could not inspect the application window: $_" }
  exit 1
}
