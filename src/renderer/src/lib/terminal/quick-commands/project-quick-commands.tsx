import { useCallback, useEffect, useState } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { checkRuntimeHooks } from '@/runtime/repo-hooks/runtime-hooks-client'
import { getKnownExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../../../shared/repository/repo-kind'
import type { TerminalQuickCommand } from '../../../../../shared/terminal/quick-commands/terminal-quick-command-types'
import {
  getTerminalQuickCommandBody,
  supportsTerminalAgentQuickCommand
} from '../../../../../shared/terminal/quick-commands/terminal-quick-commands'

const approve = Symbol('orca.yaml')
type Shared = TerminalQuickCommand & { [approve]?: () => Promise<boolean> }
export function runAfterProjectApproval(command: Shared, run: () => void): void {
  const review = command[approve]
  if (review) {
    void review()
      .then((ok) => {
        if (ok) {
          run()
        }
      })
      .catch(() => {})
  } else if (!isProjectCommand(command)) {
    run()
  }
}
export function isProjectCommand(command: TerminalQuickCommand): boolean {
  return command.id.startsWith('orca-yaml:')
}

async function read(host: ExecutionHostId, repoId: string, background: boolean) {
  const result = await checkRuntimeHooks(host, repoId, { background })
  if (result.status === 'error' || result.unavailable) {
    return null
  }
  return result.hooks?.quickCommands ?? []
}

export function useProjectQuickCommands(
  host: ExecutionHostId,
  repoId: string | null,
  worktreeId?: string
) {
  const confirm = useConfirmationDialog()
  const t = useTranslate()
  const repo = useAppStoreKey('repos', (repos) =>
    repos.find((r) => r.id === repoId && getRepoExecutionHostId(r) === host && !isFolderRepo(r))
  )
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  const [snapshot, setSnapshot] = useState<{
    repo: typeof repo
    worktreeId?: string
    commands: Shared[]
  }>()
  useEffect(() => {
    if (!repo) {
      return
    }
    let active = true
    const ownerCurrent = () => {
      const state = useAppStore.getState()
      return (
        state.repos.includes(repo) &&
        getRepoExecutionHostId(repo) === host &&
        (!worktreeId || getKnownExecutionHostIdForWorktree(state, worktreeId) === host)
      )
    }
    void read(host, repo.id, true)
      .then((rows) => {
        if (!rows || !active || !ownerCurrent()) {
          return
        }
        const content = JSON.stringify(rows)
        const commands: Shared[] = []
        for (const [index, row] of rows.slice(0, 40).entries()) {
          const scope = { type: 'repo' as const, repoId: repo.id }
          const base = {
            id: `orca-yaml:${index}-${encodeURIComponent(row.label).slice(0, 48)}`,
            scope,
            label: `orca.yaml · ${row.label.slice(0, 60)}`
          }
          let command: Shared
          if (row.action === 'agent-prompt') {
            if (
              !supportsTerminalAgentQuickCommand(row.agent) ||
              !row.prompt.trim() ||
              row.prompt.length > 4000
            ) {
              continue
            }
            command = { ...base, action: row.action, agent: row.agent, prompt: row.prompt }
          } else {
            if (!row.command.trim() || row.command.length > 4000) {
              continue
            }
            command = {
              ...base,
              action: 'terminal-command',
              command: row.command,
              appendEnter: row.appendEnter !== false
            }
          }
          command[approve] = async () => {
            if (!worktreeId || !ownerCurrent()) {
              return false
            }
            const ok = await confirm({
              surface: 'security',
              title: t('quickCommands.reviewProject', 'Review project command'),
              subtitle: repo.path,
              details: (
                <pre className="max-h-64 overflow-auto scrollbar-sleek whitespace-pre-wrap break-all">
                  {command.action === 'agent-prompt' ? `${command.agent}\n` : ''}
                  {getTerminalQuickCommandBody(command)}
                </pre>
              ),
              confirmLabel: t('quickCommands.allowOnce', 'Allow once'),
              initialFocus: 'cancel'
            })
            if (!ok || !ownerCurrent()) {
              return false
            }
            const current = await read(host, repo.id, false)
            return ownerCurrent() && JSON.stringify(current) === content
          }
          commands.push(command)
        }
        setSnapshot({ repo, worktreeId, commands })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [repo, host, worktreeId, confirm, t, revision])
  return {
    commands:
      repo && snapshot?.repo === repo && snapshot.worktreeId === worktreeId
        ? snapshot.commands
        : [],
    refresh
  }
}
