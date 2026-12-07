import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Only runs its register(...) call when NODE_ENV === 'production' - stub
// that so the module actually exercises its real logic here, and mock
// register-service-worker itself so we can capture the config object it's
// called with and invoke `updated()` directly, exactly like the real
// library would once a new service worker activates.
let capturedConfig
const registerMock = vi.fn((swUrl, config) => { capturedConfig = config })
vi.mock('register-service-worker', () => ({
  register: (...args) => registerMock(...args)
}))

const logError = vi.fn()
const logWarn = vi.fn()
vi.mock('@/services/ErrorLogService.js', () => ({ default: { error: (...a) => logError(...a), warn: (...a) => logWarn(...a) } }))

const commitMock = vi.fn()
vi.mock('@/store/index', () => ({
  default: { commit: (...args) => commitMock(...args) }
}))

describe('registerServiceWorker - updated hook', () => {
  let originalNodeEnv

  beforeEach(async () => {
    vi.resetModules()
    registerMock.mockClear()
    commitMock.mockClear()
    logError.mockClear()
    logWarn.mockClear()
    capturedConfig = undefined
    originalNodeEnv = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    await import('@/registerServiceWorker.js')
  })

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv
  })

  it('registers the service worker', () => {
    expect(registerMock).toHaveBeenCalledTimes(1)
    expect(capturedConfig).toBeDefined()
  })

  it('flags updateAvailable instead of forcing a reload (bug fix: this used to call window.location.reload() unconditionally, yanking the page out from under whatever the user was doing - e.g. mid-run of the box office backfill button)', () => {
    const reloadSpy = vi.fn()
    const originalLocation = window.location
    delete window.location
    window.location = { ...originalLocation, reload: reloadSpy }

    capturedConfig.updated({ waiting: null })

    expect(reloadSpy).not.toHaveBeenCalled()

    window.location = originalLocation
  })

  // Bug report (Matt, 2026-09-29): "I'm stuck in the new app refresh loop."
  // A worker parked in `waiting` fires updated() on every launch, even when
  // the page already runs the live deploy - so it must only ask for the
  // bundle comparison, never flag an update by itself.
  it('a waiting worker asks for a bundle check instead of flagging an update', () => {
    const postMessage = vi.fn()
    capturedConfig.updated({ waiting: { postMessage } })

    expect(commitMock).toHaveBeenCalledWith('requestUpdateCheck')
    expect(commitMock).not.toHaveBeenCalledWith('setUpdateAvailable', true)
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('survives being called without a registration', () => {
    expect(() => capturedConfig.updated()).not.toThrow()
    expect(commitMock).toHaveBeenCalledWith('requestUpdateCheck')
  })
})

// Sentry (2026-11-22): Chrome on Windows couldn't download the worker script
// while the live file served fine - a network failure, not a bug. It is a
// warning (in-app log only); console.error would reach Sentry via captureConsole.
describe('registerServiceWorker - error hook', () => {
  let originalNodeEnv
  let consoleError
  let consoleWarn

  beforeEach(async () => {
    vi.resetModules()
    logError.mockClear()
    logWarn.mockClear()
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    originalNodeEnv = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    await import('@/registerServiceWorker.js')
  })

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv
    consoleError.mockRestore()
    consoleWarn.mockRestore()
  })

  it('a failed script download is a warning, not an error', () => {
    capturedConfig.error(new TypeError("Failed to register a ServiceWorker for scope ('https://cinemaroll.org/') with script ('https://cinemaroll.org/service-worker.js'): An unknown error occurred when fetching the script."))
    expect(consoleError).not.toHaveBeenCalled()
    expect(logError).not.toHaveBeenCalled()
    expect(logWarn).toHaveBeenCalledTimes(1)
  })

  // Sentry (2026-12-07): an automated Chrome on Linux blocked service workers
  // without setting navigator.webdriver; register() resolved with nothing and
  // the library crashed reading .waiting off it. Not a user's problem.
  it('an empty registration (service workers blocked) is a warning, not an error', () => {
    capturedConfig.error(new TypeError("Cannot read properties of undefined (reading 'waiting')"))
    expect(consoleError).not.toHaveBeenCalled()
    expect(logError).not.toHaveBeenCalled()
    expect(logWarn).toHaveBeenCalledTimes(1)
  })

  it('any other registration failure still reports as an error', () => {
    capturedConfig.error(new TypeError("Failed to register a ServiceWorker: The script has an unsupported MIME type ('text/html')."))
    expect(consoleError).toHaveBeenCalledTimes(1)
    expect(logError).toHaveBeenCalledTimes(1)
  })
})
