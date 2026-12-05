# Drives a built KnotCanvas executable the way a user or a screen reader does:
# through Windows UI Automation. Nothing is injected into the application and
# it is started exactly as a user starts it.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/ui-check-windows.ps1 `
#     -App <KnotCanvas.exe> [-ExpectDataDir <folder that must be non-empty afterwards>]
#     [-ExpectLogFile <log file the run must have written>]
#
# Written for Windows PowerShell 5.1, which always has the UI Automation assemblies.
param(
  [Parameter(Mandatory = $true)] [string] $App,
  [string] $ExpectDataDir,
  [string] $ExpectLogFile
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KnotCanvasNative {
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll", EntryPoint = "SendMessageW", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessageText(IntPtr window, uint message, IntPtr wParam, string lParam);
}
'@
$Automation = [System.Windows.Automation.AutomationElement]
$Everything = [System.Windows.Automation.Condition]::TrueCondition
$Descendants = [System.Windows.Automation.TreeScope]::Descendants

$App = (Resolve-Path $App).Path
$script:process = $null
$script:window = $null
$script:confirmationCandidates = @()
$image = $null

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

# Native dialogs (save, open, confirmation) belong to the application but are windows of their own.
function Find-Dialog {
  if (-not (Update-Window)) { return $null }
  $dialogClass = New-Object System.Windows.Automation.PropertyCondition($Automation::ClassNameProperty, '#32770')
  $owned = $script:window.FindFirst($Descendants, $dialogClass)
  if ($owned) { return $owned }
  # The file picker of an HTML file input is shown by the WebView2 browser process, not by KnotCanvas.
  $owners = @($script:process.Id) + @(Get-Process -Name msedgewebview2 -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  foreach ($candidate in $Automation::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $dialogClass)) {
    if ($owners -contains $candidate.Current.ProcessId) { return $candidate }
  }
  return $null
}

function Find-In($Element, $Conditions) {
  $all = [System.Windows.Automation.AndCondition]::new([System.Windows.Automation.Condition[]]$Conditions)
  return $Element.FindFirst($Descendants, $all)
}

function Property($Property, $Value) {
  return New-Object System.Windows.Automation.PropertyCondition($Property, $Value)
}

# Answer the native OK/Cancel confirmation with the named button.
function Answer-Confirmation($Button) {
  $message = 'Replace the current pattern? Export your project first if you need to keep it. You can also undo this change in this session.'
  $dialog = Wait-For 'the confirmation dialog' {
    if (Find-Named $message) { return $script:window }
    $candidate = Find-Dialog
    if ($candidate -and $candidate.FindFirst($Descendants, (Property $Automation::NameProperty $message))) { return $candidate }
  } 20
  # The native message box may not expose Invoke. Try, in order: Invoke, a Win32 button click, then the keyboard.
  $script:confirmationCandidates = @()
  $answered = $false
  foreach ($element in $dialog.FindAll($Descendants, (Property $Automation::NameProperty $Button))) {
    try {
      $pattern = $null
      $handle = $element.Current.NativeWindowHandle
      $script:confirmationCandidates += "name=[$($element.Current.Name)] type=[$($element.Current.ControlType.ProgrammaticName)] class=[$($element.Current.ClassName)] handle=$handle invoke=$($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern))"
      if ($pattern) { $pattern.Invoke(); $answered = $true; break }
      if ($handle -ne 0) { [KnotCanvasNative]::SendMessage([IntPtr]$handle, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null; $answered = $true; break }
    } catch {
      $script:confirmationCandidates += "unavailable: $_"
    }
  }
  if (-not $answered) {
    # Escape cancels and Enter chooses the default OK button of a message box.
    $box = Find-Dialog
    if (-not $box) { $box = $dialog }
    try { $box.SetFocus() } catch { $script:confirmationCandidates += "focus failed: $_" }
    Start-Sleep -Milliseconds 500
    [System.Windows.Forms.SendKeys]::SendWait($(if ($Button -eq 'Cancel') { '{ESC}' } else { '{ENTER}' }))
  }
  Wait-For 'the confirmation to close' {
    $candidate = Find-Dialog
    -not ((Find-Named $message) -or ($candidate -and $candidate.FindFirst($Descendants, (Property $Automation::NameProperty $message))))
  } 15 | Out-Null
}

# Type a full path into the native Open dialog and confirm it.
function Choose-File($Path) {
  $dialog = Wait-For 'the native open dialog' { Find-Dialog } 30
  $edit = Wait-For 'the file name box' {
    # Modern common dialogs put ID 1148 on a ComboBox containing the Edit.
    $container = $dialog.FindFirst($Descendants, (Property $Automation::AutomationIdProperty '1148'))
    if ($container) {
      if ($container.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit) { return $container }
      $child = $container.FindFirst($Descendants, (Property $Automation::ControlTypeProperty ([System.Windows.Automation.ControlType]::Edit)))
      if ($child) { return $child }
    }
    $named = Find-In $dialog @((Property $Automation::NameProperty 'File name:'), (Property $Automation::ControlTypeProperty ([System.Windows.Automation.ControlType]::Edit)))
    if ($named) { return $named }
    Find-In $dialog @((Property $Automation::AutomationIdProperty '1148'), (Property $Automation::ClassNameProperty 'Edit'))
  } 15
  $valuePattern = $null
  if ($edit.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valuePattern)) {
    $valuePattern.SetValue($Path)
  } else {
    $handle = $edit.Current.NativeWindowHandle
    if ($handle -eq 0 -or [KnotCanvasNative]::SendMessageText([IntPtr]$handle, 0x000C, [IntPtr]::Zero, $Path) -eq [IntPtr]::Zero) {
      throw 'FAILED: could not set the native file name box'
    }
  }
  $open = Wait-For 'the Open button' {
    $button = Find-In $dialog @((Property $Automation::AutomationIdProperty '1'), (Property $Automation::ControlTypeProperty ([System.Windows.Automation.ControlType]::Button)))
    if ($button) { return $button }
    $named = Find-In $dialog @((Property $Automation::NameProperty 'Open'), (Property $Automation::ControlTypeProperty ([System.Windows.Automation.ControlType]::Button)))
    if ($named) { return $named }
    Find-In $dialog @((Property $Automation::AutomationIdProperty '1'), (Property $Automation::ClassNameProperty 'Button'))
  } 15
  $invokePattern = $null
  if ($open.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invokePattern)) {
    $invokePattern.Invoke()
  } else {
    $handle = $open.Current.NativeWindowHandle
    if ($handle -eq 0) { throw 'FAILED: the native Open button has no window handle' }
    [KnotCanvasNative]::SendMessage([IntPtr]$handle, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
  }
  Wait-For 'the open dialog to close' { -not (Find-Dialog) } 15 | Out-Null
}

function Find-NameLike($Pattern) {
  return (Get-Names | Where-Object { $_ -like $Pattern } | Select-Object -First 1)
}

# A small picture with four colour blocks, wider than tall.
function New-TestImage {
  Add-Type -AssemblyName System.Drawing
  $path = Join-Path ([System.IO.Path]::GetTempPath()) "knotcanvas-ui-check-$PID.png"
  $bitmap = New-Object System.Drawing.Bitmap 120, 80
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.FillRectangle([System.Drawing.Brushes]::RoyalBlue, 0, 0, 60, 40)
  $graphics.FillRectangle([System.Drawing.Brushes]::Gold, 60, 0, 60, 40)
  $graphics.FillRectangle([System.Drawing.Brushes]::SeaGreen, 0, 40, 60, 40)
  $graphics.FillRectangle([System.Drawing.Brushes]::Crimson, 60, 40, 60, 40)
  $graphics.Dispose()
  $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()
  return $path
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
  $dialog = Wait-For 'the native save dialog' { Find-Dialog } 30
  Check $true "the native save command opened a Windows dialog ($($dialog.Current.Name))"
  try {
    $dialog.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close()
  } catch {
    $cancel = New-Object System.Windows.Automation.PropertyCondition($Automation::NameProperty, 'Cancel')
    $dialog.FindFirst($Descendants, $cancel).GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  }
  Wait-For 'the save dialog to close' { -not (Find-Dialog) } 15 | Out-Null
  Check ((Get-Names) -contains 'Unsaved changes') 'cancelling the dialog saves nothing and keeps the editor running'

  # Recovery is written half a second after an edit; give the webview time to put it on disk.
  Start-Sleep -Seconds 6
  Stop-Editor
  Start-Editor
  Wait-For "the restarted editor to show $expected" { (Get-Names) -contains $expected } 30 | Out-Null
  Check $true 'the edit was recovered after the application was closed and started again'

  # Replacing the pattern goes through the native confirmation dialog.
  Invoke-Button 'New blank pattern'
  Answer-Confirmation 'Cancel'
  Check ((Get-Names) -contains $expected) 'cancelling New blank pattern keeps the pattern'
  Invoke-Button 'New blank pattern'
  Answer-Confirmation 'OK'
  Wait-For 'the new blank pattern' { Find-NameLike 'New blank pattern created*' } 15 | Out-Null
  Check ((Get-Names) -contains '1 colors') 'New blank pattern replaced the pattern after OK'

  $image = New-TestImage
  Invoke-Button 'Choose image'
  Choose-File $image
  Wait-For 'the image to load' { Find-NameLike '*loaded. The pattern now follows*' } 20 | Out-Null
  Check $true 'an image was chosen in the native dialog and decoded'
  # The pattern follows the image settings by itself: nothing has to be pressed to convert.
  Wait-For 'the pattern to follow the image' { -not ((Get-Names) -contains '1 colors') } 30 | Out-Null
  Check $true 'the image became the pattern without a Convert button'
  Check ((Get-Names) -contains 'Knot resolution') 'the knot resolution can be set beside the image'
  Check ((Get-Names) -contains 'Color key') 'the working guide lists the colors with their codes'
  Invoke-Button 'Finish adjusting'
  Wait-For 'the adjustment to finish' { Find-NameLike 'Image adjustment finished*' } 30 | Out-Null
  Check (-not ((Get-Names) -contains '1 colors')) 'the pattern is kept after the adjustment is finished'

  # The chart opens as one connected working chart; nothing is written or sent to a printer.
  Invoke-Button 'Chart, print and PDF'
  Wait-For 'the connected chart' { Find-Named 'Save one-page chart PDF' } 30 | Out-Null
  Check ((Get-Names) -contains 'Save row checklist (text)') 'the chart opens as one connected chart with its one-page PDF and row checklist'
  Invoke-Button 'Close preview'
  Wait-For 'the print preview to close' { -not ((Get-Names) -contains 'Close preview') } 15 | Out-Null
  # Let the log batch reach the file before the process is stopped.
  Start-Sleep -Seconds 2
  Stop-Editor

  if ($ExpectDataDir) {
    $stored = (Test-Path $ExpectDataDir) -and @(Get-ChildItem $ExpectDataDir -Force).Count -gt 0
    Check $stored "data was stored in $ExpectDataDir"
  }
  if ($ExpectLogFile) {
    Check (Test-Path $ExpectLogFile) "a log file was written to $ExpectLogFile"
    $logText = Get-Content $ExpectLogFile -Raw
    Check ($logText -match 'native: KnotCanvas .* started') 'the native side logged its start'
    Check ($logText -match 'image converted') 'the editor logged the conversion'
    Check ($logText -match 'image preview ready .*"mode":"worker"') 'the preview was converted in the background worker'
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
      if ($script:confirmationCandidates) { Write-Host "Confirmation candidates: $($script:confirmationCandidates -join ' | ')" }
      $dialog = Find-Dialog
      if ($dialog) {
        Write-Host "Native dialog controls:"
        foreach ($element in $dialog.FindAll($Descendants, $Everything)) {
          try {
            $current = $element.Current
            $patterns = ($element.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName }) -join ','
            Write-Host "name=[$($current.Name)] id=[$($current.AutomationId)] type=[$($current.ControlType.ProgrammaticName)] class=[$($current.ClassName)] patterns=[$patterns]"
          } catch { Write-Host "Could not inspect dialog control: $_" }
        }
      }
    }
  } catch { Write-Host "Could not inspect the application window: $_" }
  exit 1
} finally {
  if ($image) { Remove-Item -LiteralPath $image -ErrorAction SilentlyContinue }
}
