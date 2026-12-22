import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import {
  generateCustomTuiAgentId,
  normalizeCustomTuiAgents,
  type CustomTuiAgent
} from '../../../../../shared/agent-launch/catalog/custom-tui-agents'

export function CustomTuiAgents({
  agents,
  save
}: {
  agents: CustomTuiAgent[]
  save: (rows: CustomTuiAgent[]) => void
}) {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const edit = (agent?: CustomTuiAgent) =>
    void confirm({
      title: t('agents.custom.title', 'Custom terminal agent'),
      description: t(
        'agents.custom.help',
        'Enter a trusted shell command to run on the workspace host. Enter prompts in the agent after it starts.'
      ),
      confirmLabel: t('common.save', 'Save'),
      fields: {
        inputs: [
          { id: 'label', label: t('common.name', 'Name'), defaultValue: agent?.label },
          {
            id: 'detectCmd',
            label: t('agents.custom.probe', 'Executable to detect (optional)'),
            defaultValue: agent?.detectCmd
          },
          {
            id: 'command',
            label: t('agents.custom.command', 'Launch command'),
            defaultValue: agent?.command
          }
        ],
        onConfirmed: (values) => {
          const [next] = normalizeCustomTuiAgents([
            { ...agent, ...values, id: agent?.id ?? generateCustomTuiAgentId() }
          ])
          if (!next || agents.some((a) => a.id !== next.id && a.label === next.label)) {
            toast.error(
              t(
                'agents.custom.invalid',
                'Use a unique name, a single-line command and an optional executable name without a path.'
              )
            )
            return
          }
          save(agent ? agents.map((a) => (a.id === next.id ? next : a)) : [...agents, next])
        }
      }
    })
  const remove = async (agent: CustomTuiAgent) => {
    if (
      await confirm({
        title: t('agents.custom.remove', 'Remove custom agent?'),
        description: agent.label,
        confirmLabel: t('common.remove', 'Remove'),
        confirmVariant: 'destructive'
      })
    ) {
      save(agents.filter((a) => a.id !== agent.id))
    }
  }
  return (
    <SettingsGroup title={t('agents.custom.group', 'Custom terminal agents')}>
      {agents.map((agent) => (
        <div key={agent.id} className="flex items-center gap-2 px-3 py-2">
          <span className="min-w-0 flex-1 truncate">{agent.label}</span>
          <Button
            size="xs"
            variant={agent.newTabDefault ? 'secondary' : 'ghost'}
            aria-pressed={Boolean(agent.newTabDefault)}
            onClick={() =>
              save(
                agents.map((a) => ({
                  ...a,
                  newTabDefault: a.id === agent.id && !agent.newTabDefault ? true : undefined
                }))
              )
            }
          >
            {t('agents.custom.shortcut', 'New Agent shortcut')}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => edit(agent)}>
            {t('common.edit', 'Edit')}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => void remove(agent)}>
            {t('common.remove', 'Remove')}
          </Button>
        </div>
      ))}
      <div className="p-3">
        <Button size="sm" variant="outline" disabled={agents.length >= 64} onClick={() => edit()}>
          {t('agents.custom.add', 'Add terminal agent')}
        </Button>
      </div>
    </SettingsGroup>
  )
}
