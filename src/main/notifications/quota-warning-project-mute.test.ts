import { afterEach, expect, it, vi } from 'vitest'
import type { RateLimitState } from '../../shared/agent-usage/rate-limits/rate-limit-types'
import { getDefaultNotificationSettings } from '../../shared/notifications/notification-settings-defaults'
import type { NotificationSettings } from '../../shared/notifications/notification-settings-types'
import { createClaudeUsageLimitNotices } from '../claude-accounts/claude-usage-limit-notice'
import {
  setRuntimeDesktopSurface,
  type RuntimeDesktopSurface
} from '../runtime/construction/runtime-desktop-surface'
import { RuntimeMobileNotificationController } from '../runtime/push/notifications/runtime-mobile-notification-controller'
import { createNotificationDeliveryService } from './notification-delivery-service'

const PROJECT_KEY = 'local\0app'

afterEach(() => setRuntimeDesktopSurface(null))

const usage = (usedPercent: number): Pick<RateLimitState, 'claude' | 'claudeTarget'> => ({
  claude: {
    provider: 'claude',
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null,
    status: 'ok'
  },
  claudeTarget: { runtime: 'host', wslDistro: null }
})

it('shows account quota warnings on the desktop and phones while the project that spends it is muted', () => {
  const notifications: NotificationSettings = {
    ...getDefaultNotificationSettings(),
    mutedNotificationProjectKeys: [PROJECT_KEY]
  }
  const showNotification = vi.fn<RuntimeDesktopSurface['showNotification']>(() => true)
  setRuntimeDesktopSurface({
    showNotification,
    hasWindow: () => true,
    hasLiveRenderer: () => true,
    sendToWindow: () => true,
    requestRenderer: () => Promise.reject(new Error('unused'))
  })
  const controller = new RuntimeMobileNotificationController()
  const phone: string[] = []
  controller.onDispatched((event) => {
    if (event.type === 'notification') {
      phone.push(event.title)
    }
  })
  const deliverNative = vi.fn(() => ({ delivered: true }) as const)
  const service = createNotificationDeliveryService({
    readNotificationSettings: () => notifications,
    findActiveWindow: () => null,
    isWindowVisible: () => true,
    isAppFocused: () => true,
    setTrayAttention: () => {},
    isNotificationSupported: () => true,
    dispatchMobileNotification: null,
    readAuthorizationStatus: async () => 'authorized',
    recordDeliveryOutcome: () => {},
    deliverNative,
    platform: 'linux',
    now: () => 1
  })
  expect(
    service.dispatch({
      source: 'agent-task-complete',
      worktreeId: 'app::/app',
      notificationProjectKey: PROJECT_KEY
    })
  ).toEqual({ delivered: false, reason: 'project-muted' })
  expect(deliverNative).not.toHaveBeenCalled()

  const onUsage = createClaudeUsageLimitNotices({
    settings: () => ({ notifications }),
    notify: (notice) => controller.dispatchOwnerNotice(notice, notifications)
  })
  onUsage(usage(96))
  expect(showNotification.mock.calls.map(([{ body }]) => body)).toEqual([
    'Your Claude account has used 96% of its 5-hour limit.',
    'Your Claude account has used 96% of its weekly limit.'
  ])
  expect(phone).toHaveLength(2)
})
