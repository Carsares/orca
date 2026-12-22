import type { AiVaultRefreshArgs } from '../scanning/ai-vault-pending-refresh'

export function mirrorProjectCli(refresh: (args: AiVaultRefreshArgs) => Promise<void>) {
  let running = false
  const tick = async () => {
    if (document.visibilityState !== 'visible' || running) {
      return
    }
    running = true
    try {
      await refresh({ poll: true, background: true, force: true, reuseLoadedDepth: true })
    } finally {
      running = false
    }
  }
  const timer = window.setInterval(() => void tick(), 30000)
  document.addEventListener('visibilitychange', tick)
  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', tick)
  }
}
