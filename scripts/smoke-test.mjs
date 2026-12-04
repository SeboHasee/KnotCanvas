// Launches a built KnotCanvas executable through tauri-driver (WebDriver) and
// checks that the editor renders and responds. No npm dependencies.
//
//   node scripts/smoke-test.mjs --app <path to executable>
//        [--native-driver <path to msedgedriver.exe>]   (Windows)
//        [--expect-data-dir <folder that must exist and be non-empty afterwards>]
//        [--port 4444]
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: options } = parseArgs({
  options: {
    app: { type: 'string' },
    'native-driver': { type: 'string' },
    'expect-data-dir': { type: 'string' },
    port: { type: 'string', default: '4444' },
  },
})
if (!options.app) throw new Error('--app is required')
const application = resolve(options.app)
if (!existsSync(application)) throw new Error(`Application not found: ${application}`)

const base = `http://127.0.0.1:${options.port}`
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'
const sleep = ms => new Promise(done => setTimeout(done, ms))

async function call(method, path, body) {
  const response = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}: ${JSON.stringify(payload.value ?? payload)}`)
  return payload.value
}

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

const driverArgs = ['--port', options.port]
if (options['native-driver']) driverArgs.push('--native-driver', resolve(options['native-driver']))
const driver = spawn('tauri-driver', driverArgs, { stdio: 'inherit' })
driver.on('error', error => { console.error(`Could not start tauri-driver: ${error.message}`); process.exit(1) })

let session
try {
  await retry('tauri-driver did not start', () => call('GET', '/status'), 30_000)
  const created = await call('POST', '/session', {
    capabilities: { alwaysMatch: { browserName: 'wry', 'tauri:options': { application } } },
  })
  session = `/session/${created.sessionId}`
  const find = async selector => (await call('POST', `${session}/element`, { using: 'css selector', value: selector }))[ELEMENT]
  const text = async selector => call('GET', `${session}/element/${await find(selector)}/text`)
  const run = script => call('POST', `${session}/execute/sync`, { script, args: [] })

  await retry('the pattern canvas did not render', () => find('canvas[aria-label="Pattern canvas"]'))
  check(true, 'the editor canvas rendered')
  check(await run('return document.querySelector(".app").dataset.platform') === 'desktop', 'the desktop platform layer is active')
  check((await run('const c = document.querySelector("canvas"); return c.width * c.height')) > 0, 'the canvas has a drawing surface')
  check((await text('.status span:nth-child(3)')) === '1 colors', 'a new pattern starts with one colour')

  await call('POST', `${session}/element/${await find('.panel-title button')}/click`, {})
  await retry('adding a colour did not update the status bar', async () => {
    if (await text('.status span:nth-child(3)') !== '2 colors') throw new Error('still one colour')
  }, 10_000)
  check(true, 'the editor responds to input')
  check((await text('.save-state')) === 'Unsaved changes', 'the edit is tracked as unsaved')

  // Reach the native side without opening a dialog: invalid input must be rejected by the command itself.
  const rejection = await call('POST', `${session}/execute/async`, {
    script: `const done = arguments[arguments.length - 1];
      window.__TAURI_INTERNALS__.invoke('save_file', new Uint8Array([1]), { headers: {
        'x-suggested-name': 'smoke.txt', 'x-filter-name': 'Text', 'x-extensions': '../bad' } })
        .then(() => done('unexpectedly accepted'), error => done(String(error)))`,
    args: [],
  })
  check(rejection === 'invalid file extension', `the native save command is reachable and validates input (${rejection})`)

  // Recovery is written 500 ms after a change; give it time before the app is killed.
  await retry('recovery was not written', async () => {
    if (!await run('return localStorage.getItem("knotcanvas-recovery-v1") !== null')) throw new Error('no recovery yet')
  }, 10_000)
  check(true, 'recovery data was written to local storage')
} finally {
  if (session) await call('DELETE', session).catch(error => console.error(`Could not close the session: ${error.message}`))
  driver.kill()
}

if (options['expect-data-dir']) {
  const directory = resolve(options['expect-data-dir'])
  check(existsSync(directory) && readdirSync(directory).length > 0, `data was stored in ${directory}`)
}
console.log('Smoke test passed.')
