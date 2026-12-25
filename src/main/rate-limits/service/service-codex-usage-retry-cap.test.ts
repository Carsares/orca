import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'

const { httpFetch, spawn } = vi.hoisted(() => ({ httpFetch: vi.fn(), spawn: vi.fn() }))
vi.mock('../../network/http-client', () => ({ getMainHttpClient: () => ({ fetch: httpFetch }) }))
vi.mock('../../worker-thread-child-process/worker-thread-child-process', () => ({
  spawnProcessOnWorkerThread: spawn
}))

import {
  resolveCodexHomeProcessLockKey,
  withCodexHomeProcessLock
} from '../../codex-cli/codex-home-process-lock'
import { resolveStructuredAgentCommandAsync } from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { fetchCodexRateLimits } from '../providers/codex/codex-fetcher'
import {
  chatgptAuth,
  CODEX_PROXY_ENV_KEYS,
  createCodexTestHomeTracker,
  usageRpcChild
} from '../providers/codex/codex-app-server-usage.test-fixture'
import { RateLimitService } from './rate-limit-service'

const { homeWithAuth, cleanup } = createCodexTestHomeTracker('codex-configured-exec-')
afterAll(cleanup)

const NOW_SECONDS = 1_800_000_000
let nextExpiry = NOW_SECONDS + 3600

function newHome(): string {
  return homeWithAuth(chatgptAuth(++nextExpiry))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW_SECONDS * 1000)
  for (const key of CODEX_PROXY_ENV_KEYS) {
    vi.stubEnv(key, '')
  }
  spawn.mockReset()
  httpFetch.mockReset()
  httpFetch.mockRejectedValue(new TypeError('fetch failed'))
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

it('launches a usage refresh with the configured executable and profile before the probe flags', async () => {
  const home = newHome()
  const program = join(home, process.platform === 'win32' ? 'Custom Codex.exe' : 'Custom Codex')
  writeFileSync(program, '', { mode: 0o755 })
  const settings = { agentCmdOverrides: { codex: `"${program}" --profile "Usage Fixture"` } }
  const service = new RateLimitService()
  service.setCodexHomePathResolver(async () => ({ kind: 'ready', codexHomePath: home }))
  service.setCodexHostCommandResolver(async (signal) => ({
    ...(await resolveStructuredAgentCommandAsync('codex', settings, { signal })),
    env: { CODEX_HOME: join(home, 'other'), WRAPPER_MODE: 'usage' }
  }))
  spawn.mockImplementation(() => usageRpcChild(37))
  try {
    const state = await service.refreshCodexForUser()

    expect(state.codex?.session?.usedPercent).toBe(37)
    const launch = spawn.mock.calls[0][0]
    expect(launch.program).toBe(program)
    expect(launch.args.slice(0, 4)).toEqual([
      '--profile',
      'Usage Fixture',
      '-c',
      'cli_auth_credentials_store=file'
    ])
    expect(launch.args.at(-1)).toBe('app-server')
    expect(launch.env.CODEX_HOME).toBe(home)
    expect(launch.env.WRAPPER_MODE).toBe('usage')
  } finally {
    service.stop()
  }
})

it('releases the home lock on cancellation while command lookup is still pending', async () => {
  const codexHomePath = newHome()
  const controller = new AbortController()
  const started = Promise.withResolvers<void>()
  const lookup = Promise.withResolvers<null>()
  const reading = fetchCodexRateLimits({
    codexHomePath,
    signal: controller.signal,
    resolveHostCommand: () => {
      started.resolve()
      return lookup.promise
    }
  })
  await started.promise
  const next = withCodexHomeProcessLock(resolveCodexHomeProcessLockKey(codexHomePath), async () => {
    lookup.resolve(null)
  })
  controller.abort()

  await next
  expect((await reading).error).toBe('Rate-limit fetch aborted')
})
