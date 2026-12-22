import { AutomationGroupButtons, type AutomationGroupActions } from './AutomationListGroupSection'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import React from 'react'
import type { AutomationHostCatalogEntry } from '../hosts/automation-host-catalog-types'
import type { AutomationListArrowKey } from './automation-list-keyboard-navigation'
import { clampAutomationListSearchQueryInput } from './automation-list-search-query'
import type { AutomationListFilter } from './automation-list-view'
import { AutomationListSearchField } from './AutomationListSearchField'
import { AutomationListFilterMenu } from './AutomationListFilterMenu'

type AutomationListToolbarProps = {
  byProject: boolean
  groupFolds?: AutomationGroupActions
  setByProject: (next: boolean) => void
  listSearchQuery: string
  isListSearchQueryTooLarge: boolean
  onListSearchQueryChange: (query: string) => void
  onSearchArrowNavigate: (key: AutomationListArrowKey) => void
  onSearchEnter: () => void
  listFilter: AutomationListFilter
  onListFilterChange: (filter: AutomationListFilter) => void
  hostEntries: readonly AutomationHostCatalogEntry[]
}

export function AutomationListToolbar({
  byProject,
  groupFolds,
  setByProject,
  listSearchQuery,
  isListSearchQueryTooLarge,
  onListSearchQueryChange,
  onSearchArrowNavigate,
  onSearchEnter,
  listFilter,
  onListFilterChange,
  hostEntries
}: AutomationListToolbarProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={byProject}
        onClick={() => setByProject(!byProject)}
      >
        {byProject
          ? t('auto.components.automations.listGroups.byProject', 'Group by project')
          : t('auto.components.automations.listGroups.byStatus', 'Group by status')}
      </Button>
      {groupFolds ? <AutomationGroupButtons {...groupFolds} /> : null}
      <AutomationListFilterMenu
        filter={listFilter}
        onChange={onListFilterChange}
        hostEntries={hostEntries}
      />
      <AutomationListSearchField
        query={listSearchQuery}
        isTooLarge={isListSearchQueryTooLarge}
        onQueryChange={(query) =>
          onListSearchQueryChange(clampAutomationListSearchQueryInput(query))
        }
        onClear={() => onListSearchQueryChange('')}
        onArrowNavigate={onSearchArrowNavigate}
        onEnter={onSearchEnter}
      />
    </>
  )
}
