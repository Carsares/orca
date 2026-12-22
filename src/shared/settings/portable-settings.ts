import { lazyZodSchema } from '../schema/lazy-zod-schema'
import * as z from 'zod'
import type { GlobalSettings } from './global-settings-types'

const preferences = lazyZodSchema(() => {
  const toggle = z.boolean()
  const mode = z.enum(['auto', 'on', 'off'])
  // Only closed enums, booleans and bounded numbers may cross the profile boundary.
  return z
    .object({
      theme: z.enum(['system', 'light', 'dark']),
      editorAutoSave: toggle,
      editorAutoSaveDelayMs: z.number().int().min(0).max(600000),
      editorMinimapEnabled: toggle,
      editorInlineBlame: toggle,
      editorWordWrap: toggle,
      editorPreviewTabsEnabled: toggle,
      richMarkdownSpellcheckEnabled: toggle,
      markdownDefaultViewMode: z.enum(['source', 'rich']),
      markdownReviewToolsEnabled: toggle,
      diffDefaultView: z.enum(['side-by-side', 'inline']),
      terminalFontSize: z.number().min(6).max(96),
      terminalFontWeight: z.number().int().min(100).max(1000),
      terminalFontWeightBold: z.number().int().min(100).max(1000),
      terminalLineHeight: z.number().min(1).max(3),
      terminalGpuAcceleration: mode,
      terminalLigatures: mode,
      terminalCursorStyle: z.enum(['bar', 'block', 'underline']),
      terminalCursorBlink: toggle,
      terminalFocusFollowsMouse: toggle,
      terminalCopyTrimsGutter: toggle,
      confirmClosePinnedTab: toggle
    } satisfies Partial<Record<keyof GlobalSettings, z.ZodType>>)
    .partial()
})

const documentSchema = lazyZodSchema(() =>
  z.object({ version: z.literal(1), settings: preferences.strict() }).strict()
)
export function serializePortableSettings(settings: Partial<GlobalSettings>): string {
  return `${JSON.stringify({ version: 1, settings: preferences.parse(settings) }, null, 2)}\n`
}
export function parsePortableSettings(text: string): Partial<GlobalSettings> {
  const { settings } = documentSchema.parse(JSON.parse(text))
  if (!Object.keys(settings).length) {
    throw new Error('Empty configuration')
  }
  return settings
}

export function parseSettingsOverlay(text: string): Partial<GlobalSettings> {
  const document = z.record(z.string(), z.unknown()).parse(JSON.parse(text))
  const values =
    'version' in document
      ? z
          .object({ version: z.literal(1), settings: z.record(z.string(), z.unknown()) })
          .parse(document).settings
      : document
  const valid: Partial<GlobalSettings> = {}
  for (const [key, schema] of Object.entries(preferences.shape)) {
    if (!Object.hasOwn(values, key)) {
      continue
    }
    const result = schema.safeParse(values[key])
    if (result.success) {
      Object.assign(valid, { [key]: result.data })
    }
  }
  return valid
}
