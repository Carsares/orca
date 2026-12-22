import {
  normalizeJiraSavedFilterState,
  mutateJiraSavedFilterState
} from '../../../../../shared/jira/jira-saved-filters'
import { JiraSavedFilterMutationParam } from '../../../../../shared/rpc-contract/jira/jira-saved-filter-params'
import {
  mutateAiVaultBookmarkState,
  normalizeAiVaultBookmarkState
} from '../../../../../shared/ai-vault/bookmarks/ai-vault-bookmarks'
import { AiVaultBookmarkMutationParam } from '../../../../../shared/rpc-contract/ai-vault/ai-vault-bookmark-params'
import { defineMethod } from '../../core'
export const SAVED_LIST_METHODS = [
  defineMethod({
    name: 'ui.getJiraSavedFilters',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) =>
      normalizeJiraSavedFilterState(runtime.getUIState().jiraSavedFilterState)
  }),
  defineMethod({
    name: 'ui.mutateJiraSavedFilters',
    permission: 'workspace',
    share: 'not-shared',
    params: JiraSavedFilterMutationParam,
    handler: (params, { runtime }) => {
      const state = mutateJiraSavedFilterState(runtime.getUIState().jiraSavedFilterState, params)
      runtime.updateUIState({ jiraSavedFilterState: state })
      return state
    }
  }),
  defineMethod({
    name: 'ui.getAiVaultBookmarks',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) =>
      normalizeAiVaultBookmarkState(runtime.getUIState().aiVaultBookmarks)
  }),
  defineMethod({
    name: 'ui.mutateAiVaultBookmarks',
    permission: 'workspace',
    share: 'not-shared',
    params: AiVaultBookmarkMutationParam,
    handler: (params, { runtime }) => {
      const state = mutateAiVaultBookmarkState(runtime.getUIState().aiVaultBookmarks, params)
      runtime.updateUIState({ aiVaultBookmarks: state })
      return state
    }
  })
] as const
