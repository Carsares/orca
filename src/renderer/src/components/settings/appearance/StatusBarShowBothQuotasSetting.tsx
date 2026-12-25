import type React from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import {
  getStatusBarShowBothQuotasEntry,
  STATUS_BAR_SHOW_BOTH_QUOTAS_SETTING_ID
} from './appearance-status-bar-show-both-quotas-search'

export function StatusBarShowBothQuotasSetting(): React.JSX.Element {
  const enabled = useAppStoreKey('statusBarShowBothQuotas')
  const entry = getStatusBarShowBothQuotasEntry()
  return (
    <SearchableSetting
      id={STATUS_BAR_SHOW_BOTH_QUOTAS_SETTING_ID}
      title={entry.title}
      description={entry.description}
      keywords={entry.keywords}
    >
      <SettingsSwitchRow
        label={entry.title}
        description={entry.description}
        checked={enabled}
        onChange={appStoreActions.setStatusBarShowBothQuotas}
      />
    </SearchableSetting>
  )
}
