KnotCanvas portable

Run KnotCanvas.exe. Nothing is installed and no administrator rights are needed.

Requirements
  The Microsoft Edge WebView2 Runtime must already be installed. It is part of
  Windows 11 and of most up-to-date Windows 10 PCs. If it is missing, KnotCanvas
  tells you on start-up. Get the "Evergreen" runtime from
  https://developer.microsoft.com/microsoft-edge/webview2/

Where your data goes
  Settings and recovery data are kept in the KnotCanvasData folder next to
  KnotCanvas.exe. Nothing is written to your Windows user profile. Keep this
  folder somewhere you can write to; if KnotCanvas cannot write there it says so
  and stops instead of storing data elsewhere.

  Project files are saved wherever you choose in the Save dialog.

  A log for troubleshooting is kept in KnotCanvasData\logs. It records what
  the app did (for example "image converted") but not your patterns. Use
  "Open log folder" in the app to find it and attach knotcanvas.log to a
  bug report.

Do not delete KnotCanvas.portable. That file is what switches portable mode on.

This build is not code-signed, so Windows SmartScreen may show a warning the
first time you start it.
