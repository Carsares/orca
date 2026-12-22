import { expect, it } from 'vitest'
import { overlayEnvironmentVariables } from './environment-overlay'

it('drops inherited proxy aliases only for explicitly replaced schemes', () => {
  const inherited = {
    https_proxy: 'old',
    Https_Proxy: 'other',
    no_proxy: 'old',
    all_proxy: 'keep',
    path: 'a'
  }
  expect(
    overlayEnvironmentVariables(inherited, { HTTPS_PROXY: 'new', NO_PROXY: '', PATH: 'b' }, 'linux')
  ).toEqual({ HTTPS_PROXY: 'new', NO_PROXY: '', all_proxy: 'keep', path: 'a', PATH: 'b' })
  expect(overlayEnvironmentVariables(inherited, { HTTPS_PROXY: 'new' }, 'win32')).toEqual({
    HTTPS_PROXY: 'new',
    no_proxy: 'old',
    all_proxy: 'keep',
    path: 'a'
  })
})
