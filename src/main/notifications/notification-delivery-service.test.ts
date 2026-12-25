import { describe, expect, it, vi } from 'vitest'
import { getDefaultNotificationSettings } from '../../shared/notifications/notification-settings-defaults'
import { createNotificationDeliveryService } from './notification-delivery-service'

function createTestDelivery(mutedNotificationProjectKeys: string[] = []) {
  const deliverNative = vi.fn(() => ({ delivered: true }) as const)
  const dispatchMobileNotification = vi.fn()
  const service = createNotificationDeliveryService({
    readNotificationSettings: () => ({
      ...getDefaultNotificationSettings(),
      suppressWhenFocused: false,
      mutedNotificationProjectKeys
    }),
    findActiveWindow: () => null,
    isWindowVisible: () => true,
    isAppFocused: () => true,
    setTrayAttention: () => {},
    isNotificationSupported: () => true,
    dispatchMobileNotification,
    readAuthorizationStatus: async () => 'authorized',
    recordDeliveryOutcome: () => {},
    deliverNative,
    platform: 'linux',
    now: () => 1_000
  })
  return { service, deliverNative, dispatchMobileNotification }
}

describe('notification-delivery-service project mute', () => {
  it('mutes a project on this desktop before any other desktop gate, and leaves phones and other projects alone', () => {
    const { service, deliverNative, dispatchMobileNotification } = createTestDelivery([
      'runtime:alpha\0app'
    ])
    const base = { source: 'agent-task-complete' as const, worktreeId: 'app::/app' }
    const muted = {
      ...base,
      executionHost: 'runtime:alpha' as const,
      notificationProjectKey: 'runtime:alpha\0app'
    }
    expect(service.dispatch(muted)).toEqual({ delivered: false, reason: 'project-muted' })
    // A muted alert spends no desktop cooldown, so a repeat is still muted, not collapsed.
    expect(service.dispatch(muted)).toEqual({ delivered: false, reason: 'project-muted' })
    expect(deliverNative).not.toHaveBeenCalled()
    expect(dispatchMobileNotification).toHaveBeenCalledOnce()
    expect(
      service.dispatch({
        ...base,
        executionHost: 'runtime:beta',
        notificationProjectKey: 'runtime:beta\0app'
      })
    ).toEqual({ delivered: true })
    expect(
      service.dispatch({ source: 'agent-task-complete', worktreeId: 'global::/notice' })
    ).toEqual({ delivered: true })
    expect(deliverNative).toHaveBeenCalledTimes(2)
  })
})

it('a desktop-only worker burst leaves coordinator desktop, phone and tray alerts intact', () => {
  const phone: string[] = []
  let trayAttention = false
  const service = createNotificationDeliveryService({
    readNotificationSettings: () => ({
      ...getDefaultNotificationSettings(),
      mutedNotificationProjectKeys: ['local\0app']
    }),
    findActiveWindow: () => null,
    isWindowVisible: () => false,
    isAppFocused: () => false,
    setTrayAttention: (attention) => {
      trayAttention = attention
    },
    isNotificationSupported: () => true,
    dispatchMobileNotification: (event) => {
      if (event.type === 'notification' && event.notificationId) {
        phone.push(event.notificationId)
      }
    },
    readAuthorizationStatus: async () => 'authorized',
    recordDeliveryOutcome: () => {},
    deliverNative: () => ({ delivered: true }),
    platform: 'linux',
    now: () => 1
  })
  const done = { source: 'agent-task-complete', agentState: 'done', worktreeId: 'ws' } as const
  expect(
    service.dispatch({ ...done, desktopOnly: true, notificationProjectKey: 'local\0app' })
  ).toEqual({ delivered: false, reason: 'project-muted' })
  expect(service.dispatch({ ...done, notificationId: 'worker', desktopOnly: true })).toEqual({
    delivered: true
  })
  expect(service.dispatch({ ...done, notificationId: 'worker-2', desktopOnly: true })).toEqual({
    delivered: false,
    reason: 'cooldown'
  })
  expect(trayAttention).toBe(false)
  expect(service.dispatch({ ...done, notificationId: 'coordinator' })).toEqual({ delivered: true })
  expect(phone).toEqual(['coordinator'])
  expect(trayAttention).toBe(true)
})
