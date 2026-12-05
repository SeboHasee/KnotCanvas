import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { captureGlobalErrors, log, setLogSink } from './logging/logger'
import { platform } from './platform'
import './style.css'

if (platform.appendLog) setLogSink(platform.appendLog)
captureGlobalErrors(window)
log.info('KnotCanvas started', { version: __APP_VERSION__, platform: platform.kind, userAgent: navigator.userAgent })

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
)
