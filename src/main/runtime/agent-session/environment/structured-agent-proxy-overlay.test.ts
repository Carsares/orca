import { expect, it } from 'vitest'
import {
  applyPtyConfiguredProxyEnv,
  overlayWithScrubbedProxyEnv,
  proxyDeletionsAbsentFrom
} from './structured-agent-launch-env'

it('keeps a relay bypass in the final environment while removing inherited proxy aliases', () => {
  const inherited = {
    https_proxy: 'old',
    HTTP_PROXY: 'old',
    ALL_PROXY: 'old',
    no_proxy: 'old',
    KEEP: 'y'
  }
  const explicit = { HTTPS_PROXY: 'new' }
  const env = overlayWithScrubbedProxyEnv(
    inherited,
    { ...explicit, NO_PROXY: 'localhost' },
    explicit,
    'linux'
  )
  expect(env).toEqual({ HTTPS_PROXY: 'new', NO_PROXY: 'localhost', KEEP: 'y' })
  expect(proxyDeletionsAbsentFrom(explicit, env, inherited, 'linux').sort()).toEqual([
    'ALL_PROXY',
    'HTTP_PROXY',
    'all_proxy',
    'http_proxy',
    'https_proxy',
    'no_proxy'
  ])
  expect(inherited.https_proxy).toBe('old')
})
it('replaces only matching aliases for narrower PTY overrides, including mixed case on Windows', () => {
  const env = { Http_Proxy: 'old', https_proxy: 'preserve', NO_PROXY: 'local' }
  applyPtyConfiguredProxyEnv(env, undefined, { HTTP_PROXY: 'override' }, 'win32')
  expect(env).toEqual({ HTTP_PROXY: 'override', https_proxy: 'preserve', NO_PROXY: 'local' })
})
