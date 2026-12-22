import { it, expect, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSettingsOverlay } from './loading-store/profile-preferences/settings-overlay'
import { closeTestStores, createStore, testState, writeDataFile } from './persistence-test-harness'

it('keeps dotfile overrides out of SQLite across a full settings write and restart', async () => {
  const home = mkdtempSync(join(tmpdir(), 'orca-overlay-'))
  testState.dir = join(home, 'profile')
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  try {
    mkdirSync(join(home, '.orca'))
    const path = join(home, '.orca', 'settings.json')
    writeDataFile({ settings: { theme: 'light', terminalFontSize: 17 } })
    writeFileSync(
      path,
      JSON.stringify({
        theme: 'dark',
        terminalFontSize: -1,
        agentCmdOverrides: { claude: 'unsafe' },
        workspaceDir: '/unsafe',
        activeCodexAccountId: 'unsafe',
        githubToken: 'unsafe'
      })
    )
    const store = createStore({ settingsOverlay: await loadSettingsOverlay() })
    expect(store.getSettings()).toMatchObject({ theme: 'dark', terminalFontSize: 17 })
    expect(JSON.stringify(store.getSettings())).not.toContain('unsafe')
    const next = await store.updateSettingsAndFlush({
      ...store.getSettings(),
      terminalFontSize: 19
    })
    expect(next.theme).toBe('dark')
    await closeTestStores()
    unlinkSync(path)
    expect(
      createStore({ settingsOverlay: await loadSettingsOverlay() }).getSettings()
    ).toMatchObject({ theme: 'light', terminalFontSize: 19 })
  } finally {
    vi.unstubAllEnvs()
    await closeTestStores()
    rmSync(home, { recursive: true })
  }
})
