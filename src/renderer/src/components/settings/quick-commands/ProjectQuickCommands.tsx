import { useProjectQuickCommands } from '@/lib/terminal/quick-commands/project-quick-commands'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { createTerminalQuickCommandDraft } from '@/components/terminal-quick-commands/terminal-quick-command-dialog-draft'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { TerminalQuickCommand } from '../../../../../shared/terminal/quick-commands/terminal-quick-command-types'
import { getTerminalQuickCommandBody } from '../../../../../shared/terminal/quick-commands/terminal-quick-commands'

export function ProjectQuickCommands({
  host,
  repoId,
  query,
  onCopy
}: {
  host: ExecutionHostId
  repoId: string | null
  query: string
  onCopy: (command: TerminalQuickCommand) => void
}) {
  const t = useTranslate()
  const { commands } = useProjectQuickCommands(host, repoId)
  return commands
    .filter((c) => c.label.toLowerCase().includes(query.trim().toLowerCase()))
    .map((c) => (
      <div key={c.id} className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm">{c.label}</div>
          <pre className="truncate text-xs text-muted-foreground">
            {getTerminalQuickCommandBody(c)}
          </pre>
        </div>
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            const base = {
              id: createTerminalQuickCommandDraft().id,
              label: c.label.slice('orca.yaml · '.length),
              scope: c.scope
            }
            onCopy(
              c.action === 'agent-prompt'
                ? { ...base, action: c.action, agent: c.agent, prompt: c.prompt }
                : { ...base, command: c.command, appendEnter: c.appendEnter }
            )
          }}
        >
          {t('quickCommands.copyProject', 'Copy to my commands')}
        </Button>
      </div>
    ))
}
