import {
  formatOptionalPrimaryShortcutLabel,
  formatPrimaryShortcutLabel
} from '@/lib/keyboard/useShortcutLabel'
import type { KeybindingOverrides } from '../../../../../shared/keybindings/types'

export function terminalMenuShortcuts(keybindings: KeybindingOverrides) {
  return {
    copy: formatPrimaryShortcutLabel('terminal.copySelection', keybindings),
    selectAll: formatPrimaryShortcutLabel('terminal.selectAll', keybindings),
    paste: formatPrimaryShortcutLabel('terminal.paste', keybindings),
    splitRight: formatPrimaryShortcutLabel('terminal.splitRight', keybindings),
    splitDown: formatPrimaryShortcutLabel('terminal.splitDown', keybindings),
    equalize: formatPrimaryShortcutLabel('terminal.equalizePaneSizes', keybindings),
    expand: formatPrimaryShortcutLabel('terminal.expandPane', keybindings),
    setTitle: formatPrimaryShortcutLabel('terminal.setTitle', keybindings),
    clearPaneTitle: formatPrimaryShortcutLabel('terminal.clearPaneTitle', keybindings),
    copySessionId: formatOptionalPrimaryShortcutLabel('terminal.copySessionId', keybindings),
    close: formatPrimaryShortcutLabel('terminal.closePane', keybindings),
    nativeChat: formatOptionalPrimaryShortcutLabel('terminal.toggleNativeChat', keybindings)
  }
}
