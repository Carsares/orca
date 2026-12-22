// @protected-copy scope=file
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { OrcaHookTrustKind as ScriptKind } from '../../../../../../shared/workspace-setup/hooks/orca-hook-trust-entries'
export function getScriptHeading(
  kind: ScriptKind,
  previouslyApproved: boolean,
  t: Translate = translate
): string {
  switch (kind) {
    case 'setup':
      return previouslyApproved
        ? t('auto.components.sidebar.OrcaYamlTrustDialog.newSetupScript', 'New setup script')
        : t('auto.components.sidebar.OrcaYamlTrustDialog.setupScript', 'Setup script')
    case 'initialize':
      return previouslyApproved
        ? t(
            'auto.components.sidebar.OrcaYamlTrustDialog.newInitializeScript',
            'New initialize script'
          )
        : t('auto.components.sidebar.OrcaYamlTrustDialog.initializeScript', 'Initialize script')
    case 'refresh':
      return previouslyApproved
        ? t('auto.components.sidebar.OrcaYamlTrustDialog.newRefreshScript', 'New refresh script')
        : t('auto.components.sidebar.OrcaYamlTrustDialog.refreshScript', 'Refresh script')
    case 'quickCommands':
    case 'commands':
      return previouslyApproved
        ? t('auto.components.sidebar.OrcaYamlTrustDialog.newCommands', 'New project commands')
        : t('auto.components.sidebar.OrcaYamlTrustDialog.commands', 'Project commands')
    case 'archive':
      return previouslyApproved
        ? t('auto.components.sidebar.OrcaYamlTrustDialog.newArchiveScript', 'New archive script')
        : t('auto.components.sidebar.OrcaYamlTrustDialog.archiveScript', 'Archive script')
    case 'issueCommand':
      return previouslyApproved
        ? t('auto.components.sidebar.OrcaYamlTrustDialog.newIssueCommand', 'New issue command')
        : t('auto.components.sidebar.OrcaYamlTrustDialog.issueCommand', 'Issue command')
    case 'vmRecipe':
      return previouslyApproved
        ? t('auto.components.sidebar.OrcaYamlTrustDialog.newVmRecipe', 'New VM recipe')
        : t('auto.components.sidebar.OrcaYamlTrustDialog.vmRecipe', 'VM recipe')
  }
}
