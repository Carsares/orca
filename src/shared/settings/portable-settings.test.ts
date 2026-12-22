import { expect, it } from 'vitest'
import { parsePortableSettings, serializePortableSettings } from './portable-settings'

it('only transfers allowlisted values and rejects an unsafe import as a whole', () => {
  const input = {
    theme: 'dark' as const,
    editorWordWrap: false,
    terminalDefaultShell: 'secret',
    token: 'sensitive',
    terminalQuickCommands: [{ id: 'id', label: 'test', command: 'secret', appendEnter: true }]
  }
  const file = serializePortableSettings(input)
  expect(JSON.parse(file)).toEqual({
    version: 1,
    settings: { theme: 'dark', editorWordWrap: false }
  })
  expect(parsePortableSettings(file)).toEqual({ theme: 'dark', editorWordWrap: false })
  expect(() => parsePortableSettings(JSON.stringify({ version: 1, settings: input }))).toThrow()
  expect(() => parsePortableSettings('{"version":1,"settings":{"terminalFontSize":-1}}')).toThrow()
})
