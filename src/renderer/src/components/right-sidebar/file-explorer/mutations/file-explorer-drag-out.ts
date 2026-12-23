import { filesystemPathToFileUri } from '../../../../../../shared/file-links/file-uri-path'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import type { TreeNode } from '../tree/file-explorer-types'

// Chromium's DownloadURL lets external apps receive the file while Orca targets keep reading the internal MIME types.
const DOWNLOAD_URL_MIME = 'DownloadURL'
const WINDOWS_DRIVE_PREFIX = /^[A-Za-z]:[\\/]/
const UNC_PREFIX = /^(?:\\\\|\/\/)/

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      return true
    }
  }
  return false
}

function hasTraversalOrEmptySegment(value: string): boolean {
  const segments = value.split(/[\\/]/)
  return segments.some((segment) => segment === '.' || segment === '..')
}

function isSafeDragOutName(name: string): boolean {
  return (
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    // DownloadURL splits on ':', so a colon in the name would corrupt the file URL.
    !name.includes(':') &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !hasControlChar(name)
  )
}

function isContainedLocalRelativePath(relativePath: string): boolean {
  if (
    !relativePath ||
    hasControlChar(relativePath) ||
    relativePath.startsWith('/') ||
    relativePath.startsWith('\\') ||
    /^[A-Za-z]:/.test(relativePath)
  ) {
    return false
  }
  return !hasTraversalOrEmptySegment(relativePath)
}

function isSafeLocalAbsolutePath(filePath: string): boolean {
  if (!filePath || hasControlChar(filePath) || UNC_PREFIX.test(filePath)) {
    return false
  }
  const isAbsolute = filePath.startsWith('/') || WINDOWS_DRIVE_PREFIX.test(filePath)
  return isAbsolute && !hasTraversalOrEmptySegment(filePath)
}

/** The row's operation owner, not the repo's connection, decides whether the file is on this disk. */
export function canDragOutFile(node: TreeNode, dragPathCount: number): boolean {
  return (
    !node.isDirectory &&
    !node.isSymlink &&
    !node.outsideProject &&
    dragPathCount === 1 &&
    node.operationOwner?.kind === 'local' &&
    isSafeDragOutName(node.name) &&
    isContainedLocalRelativePath(node.relativePath) &&
    isSafeLocalAbsolutePath(node.path) &&
    !isPairedWebClientWindow()
  )
}

export function writeFileExplorerDragOut(
  dataTransfer: Pick<DataTransfer, 'setData'>,
  node: TreeNode
): void {
  if (!canDragOutFile(node, 1)) {
    return
  }
  dataTransfer.setData(
    DOWNLOAD_URL_MIME,
    `application/octet-stream:${node.name}:${filesystemPathToFileUri(node.path)}`
  )
}
