// Starts a built KnotCanvas executable and checks that the editor renders and
// responds. No npm dependencies.
//
//   node scripts/smoke-test.mjs --app <path to executable> [--driver cdp|webdriver]
//        [--expect-data-dir <folder that must exist and be non-empty afterwards>]
//        [--port <number>]
//
// Drivers:
//   cdp        The app is started with WebView2 remote debugging on a local
//              port and driven over the Chrome DevTools Protocol. On GitHub's
//              Windows runners that port never opened, so CI checks Windows
//              builds with scripts/ui-check-windows.ps1 instead.
//   webdriver  Linux. The app is driven through tauri-driver (WebKitWebDriver).
//
// For checking this script itself against an ordinary browser:
//   --attach-cdp <port> --expect-platform browser
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: options } = parseArgs({
  options: {
    app: { type: 'string' },
    driver: { type: 'string', default: process.platform === 'win32' ? 'cdp' : 'webdriver' },
    'expect-data-dir': { type: 'string' },
    'expect-platform': { type: 'string', default: 'desktop' },
    'attach-cdp': { type: 'string' },
    port: { type: 'string' },
  },
})
const attachPort = options['attach-cdp']
const application = options.app && resolve(options.app)
if (!attachPort) {
  if (!application) throw new Error('--app is required')
  if (!existsSync(application)) throw new Error(`Application not found: ${application}`)
}
const sleep = ms => new Promise(done => setTimeout(done, ms))

async function retry(description, action, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      return await action()
    } catch (error) {
      lastError = error
      await sleep(500)
    }
  }
  throw new Error(`Timed out: ${description}. Last error: ${lastError?.message}`)
}

function check(condition, description) {
  if (!condition) throw new Error(`FAILED: ${description}`)
  console.log(`ok - ${description}`)
}

/** Each driver returns `evaluate(expression)`, which resolves promises and returns JSON values, and `close()`. */
async function startCdp() {
  const port = attachPort ?? options.port ?? '9333'
  let child
  if (!attachPort) {
    child = spawn(application, [], {
      stdio: 'inherit',
      env: {
        ...process.env,
        // Read by WebView2 when the app creates its webview. Local test use only.
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-allow-origins=*`,
      },
    })
    child.on('error', error => { console.error(`Could not start the application: ${error.message}`); process.exit(1) })
  }
  try {
    const target = await retry('no debuggable page appeared', async () => {
      if (child && child.exitCode !== null) throw new Error(`the application exited with code ${child.exitCode}`)
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const page = targets.find(item => item.type === 'page' && item.webSocketDebuggerUrl && !item.url.startsWith('devtools:'))
      if (!page) throw new Error(`no page among ${targets.length} targets`)
      return page
    })
    console.log(`Attached to ${target.url}`)
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((opened, failed) => {
      socket.addEventListener('open', opened, { once: true })
      socket.addEventListener('error', () => failed(new Error('could not open the DevTools connection')), { once: true })
    })
    let nextId = 1
    const pending = new Map()
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data)
      const waiter = pending.get(message.id)
      if (!waiter) return
      pending.delete(message.id)
      if (message.error) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
    })
    const send = (method, params) => new Promise((resolveCall, reject) => {
      const id = nextId++
      pending.set(id, { resolve: resolveCall, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
    return {
      async evaluate(expression) {
        const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
        return result.value
      },
      async close() {
        socket.close()
        child?.kill()
      },
    }
  } catch (error) {
    child?.kill()
    throw error
  }
}

async function startWebDriver() {
  const port = options.port ?? '4444'
  const base = `http://127.0.0.1:${port}`
  const call = async (method, path, body) => {
    const response = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}: ${JSON.stringify(payload.value ?? payload)}`)
    return payload.value
  }
  const driver = spawn('tauri-driver', ['--port', port], { stdio: 'inherit' })
  driver.on('error', error => { console.error(`Could not start tauri-driver: ${error.message}`); process.exit(1) })
  try {
    await retry('tauri-driver did not start', () => call('GET', '/status'), 30_000)
    const created = await call('POST', '/session', {
      capabilities: { alwaysMatch: { browserName: 'wry', 'tauri:options': { application } } },
    })
    const session = `/session/${created.sessionId}`
    return {
      async evaluate(expression) {
        const outcome = await call('POST', `${session}/execute/async`, {
          script: `const done = arguments[arguments.length - 1];
            try { Promise.resolve(${expression}).then(value => done({ value }), error => done({ error: String(error) })) }
            catch (error) { done({ error: String(error) }) }`,
          args: [],
        })
        if (outcome.error !== undefined) throw new Error(outcome.error)
        return outcome.value
      },
      async close() {
        await call('DELETE', session).catch(error => console.error(`Could not close the session: ${error.message}`))
        driver.kill()
      },
    }
  } catch (error) {
    driver.kill()
    throw error
  }
}

if (options.driver !== 'cdp' && options.driver !== 'webdriver') throw new Error(`Unknown driver: ${options.driver}`)
const page = await (options.driver === 'cdp' || attachPort ? startCdp() : startWebDriver())
try {
  const text = selector => page.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`)
  const expectedPlatform = options['expect-platform']

  await retry('the pattern canvas did not render', async () => {
    if (!await page.evaluate('document.querySelector(\'canvas[aria-label="Pattern canvas"]\') !== null')) throw new Error('no canvas yet')
  })
  check(true, 'the editor canvas rendered')
  check(await page.evaluate('document.querySelector(".app").dataset.platform') === expectedPlatform, `the ${expectedPlatform} platform layer is active`)
  check(await page.evaluate('(() => { const c = document.querySelector("canvas"); return c.width * c.height })()') > 0, 'the canvas has a drawing surface')
  const colors = await text('.status span:nth-child(3)')
  const count = Number.parseInt(colors, 10)
  check(Number.isInteger(count) && count >= 1, `the status bar shows the palette (${colors})`)

  await page.evaluate('document.querySelector(".panel-title button").click()')
  await retry('adding a colour did not update the status bar', async () => {
    if (await text('.status span:nth-child(3)') !== `${count + 1} colors`) throw new Error('colour count unchanged')
  }, 10_000)
  check(true, 'the editor responds to input')
  check(await text('.save-state') === 'Unsaved changes', 'the edit is tracked as unsaved')

  if (expectedPlatform === 'desktop') {
    // Reach the native side without opening a dialog: invalid input must be rejected by the command itself.
    const rejection = await page.evaluate(`window.__TAURI_INTERNALS__.invoke('save_file', new Uint8Array([1]), { headers: {
      'x-suggested-name': 'smoke.txt', 'x-filter-name': 'Text', 'x-extensions': '../bad' } })
      .then(() => 'unexpectedly accepted', error => String(error))`)
    check(rejection === 'invalid file extension', `the native save command is reachable and validates input (${rejection})`)
  }

  // Recovery is written 500 ms after a change; give it time before the app is closed.
  await retry('recovery was not written', async () => {
    if (!await page.evaluate('localStorage.getItem("knotcanvas-recovery-v1") !== null')) throw new Error('no recovery yet')
  }, 10_000)
  check(true, 'recovery data was written to local storage')
} finally {
  await page.close()
}

if (options['expect-data-dir']) {
  const directory = resolve(options['expect-data-dir'])
  check(existsSync(directory) && readdirSync(directory).length > 0, `data was stored in ${directory}`)
}
console.log('Smoke test passed.')
