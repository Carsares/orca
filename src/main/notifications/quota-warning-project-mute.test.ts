import { afterEach, expect, it, vi } from 'vitest'
import { getDefaultNotificationSettings } from '../../shared/notifications/notification-settings-defaults'
import type { NotificationSettings } from '../../shared/notifications/notification-settings-types'
import {
  setRuntimeDesktopSurface,
  type RuntimeDesktopSurface
} from '../runtime/construction/runtime-desktop-surface'
import { RuntimeMobileNotificationController } from '../runtime/push/notifications/runtime-mobile-notification-controller'
import { createNotificationDeliveryService } from './notification-delivery-service'

const PROJECT_KEY = 'local\0app'

afterEach(() => setRuntimeDesktopSurface(null))

it('shows owner notices on the desktop and phones while a project is muted', () => {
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

  controller.dispatchOwnerNotice(
    {
      id: 'owner-notice:account',
      title: 'Account notice',
      body: 'Host-level owner notice carries no project key.'
    },
    notifications
  )
  expect(showNotification.mock.calls.map(([{ body }]) => body)).toEqual([
    'Host-level owner notice carries no project key.'
  ])
  expect(phone).toEqual(['Account notice'])
})
