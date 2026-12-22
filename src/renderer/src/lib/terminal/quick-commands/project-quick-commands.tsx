import { useTranslate } from '@/i18n/use-translate'
import { useCallback, useEffect, useState } from 'react'
import { confirmScriptContent } from '@/runtime/repo-hooks/hook-script-confirmation'
import {
  enqueueTrustPrompt,
  showOrcaYamlReviewInspectionError
} from '@/runtime/repo-hooks/hook-trust-prompt-queue'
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
import { supportsTerminalAgentQuickCommand } from '../../../../../shared/terminal/quick-commands/terminal-quick-commands'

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
      .catch(() => showOrcaYamlReviewInspectionError())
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
        const content = JSON.stringify(rows, null, 2)
        const commands: Shared[] = []
        for (const [index, row] of rows.slice(0, 40).entries()) {
          const scope = { type: 'repo' as const, repoId: repo.id }
          const base = {
            id: `orca-yaml:${index}-${encodeURIComponent(row.label).slice(0, 48)}`,
            scope,
            label: t('quickCommands.projectLabel', 'orca.yaml · {{label}}', {
              label: row.label.slice(0, 60)
            })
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
            return enqueueTrustPrompt(async () => {
              const unchanged = async () =>
                ownerCurrent() &&
                JSON.stringify(await read(host, repo.id, false), null, 2) === content &&
                ownerCurrent()
              if (!(await unchanged())) {
                showOrcaYamlReviewInspectionError()
                return false
              }
              const approval = await confirmScriptContent(
                useAppStore.getState(),
                repo.id,
                'quickCommands',
                content,
                host,
                () => !ownerCurrent()
              )
              if (approval.decision !== 'run') {
                return false
              }
              if (!(await unchanged())) {
                showOrcaYamlReviewInspectionError()
                return false
              }
              return true
            })
          }
          commands.push(command)
        }
        setSnapshot({ repo, worktreeId, commands })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [repo, host, worktreeId, revision, t])
  return {
    commands:
      repo && snapshot?.repo === repo && snapshot.worktreeId === worktreeId
        ? snapshot.commands
        : [],
    refresh
  }
}
