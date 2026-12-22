import { useRef } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  serializePortableSettings,
  parsePortableSettings
} from '../../../../../shared/settings/portable-settings'

function downloadPreferences(settings: GlobalSettings): void {
  const blob = new Blob([serializePortableSettings(settings)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.download = 'orca-settings.json'
    a.href = url
    a.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}

async function readPreferences(file: File) {
  if (file.size > 65536) {
    throw new Error('Oversized file')
  }
  return parsePortableSettings(await file.text())
}

export function PortableSettingsGroup({ settings }: { settings: GlobalSettings }) {
  const input = useRef<HTMLInputElement>(null)
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const save = () => {
    try {
      downloadPreferences(settings)
    } catch {
      toast.error(t('settings.portable.saveError', 'Could not export preferences.'))
    }
  }
  const load = async (file: File) => {
    let updates
    try {
      updates = await readPreferences(file)
    } catch {
      toast.error(t('settings.portable.invalid', 'Choose a valid Orca preferences JSON file.'))
      return
    }
    if (
      !(await confirm({
        title: t('settings.portable.review', 'Apply these preferences?'),
        description: t('settings.portable.merge', 'Only the preferences listed below will change.'),
        details: (
          <pre className="max-h-64 overflow-auto scrollbar-sleek text-xs">
            {JSON.stringify(updates, null, 2)}
          </pre>
        ),
        confirmLabel: t('settings.portable.apply', 'Apply'),
        initialFocus: 'cancel'
      }))
    ) {
      return
    }
    try {
      await appStoreActions.updateSettingsOrThrow(updates)
      toast.success(t('settings.portable.success', 'Preferences imported.'))
    } catch {
      toast.error(t('settings.portable.saveFailed', 'Could not save preferences.'))
    }
  }
  return (
    <SettingsGroup title={t('settings.portable.title', 'Portable preferences')}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <p className="flex-1 text-sm text-muted-foreground">
          {t(
            'settings.portable.help',
            'Transfer appearance, editor and terminal preferences as JSON. Accounts, credentials and commands stay on this device.'
          )}
        </p>
        <input
          hidden
          ref={input}
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) {
              void load(file)
            }
          }}
        />
        <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
          {t('settings.portable.import', 'Import')}
        </Button>
        <Button variant="outline" size="sm" onClick={save}>
          {t('settings.portable.export', 'Export')}
        </Button>
      </div>
    </SettingsGroup>
  )
}
