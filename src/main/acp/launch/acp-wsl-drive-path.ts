import { delimiter } from 'node:path'
import { withoutWindowsDriveMountDirs } from '../../wsl/filesystem/wsl-guest-windows-drive-path'
export const WINDOWS_DRIVE_MOUNT = /^\/mnt\/[a-z]\//i

export function stripWslDriveMountDirs(
  pathValue: string | null,
  guestMounts: readonly string[],
  isWslGuest: boolean
): string | null {
  if (guestMounts.length > 0) {
    const value = pathValue ?? process.env.PATH ?? null
    return value === null ? null : withoutWindowsDriveMountDirs(value, guestMounts)
  }
  if (!isWslGuest) {
    return pathValue
  }
  const value = pathValue ?? process.env.PATH ?? null
  if (value === null) {
    return null
  }
  return value
    .split(delimiter)
    .filter((dir) => !WINDOWS_DRIVE_MOUNT.test(`${dir.replace(/\/+$/, '')}/`))
    .join(delimiter)
}
