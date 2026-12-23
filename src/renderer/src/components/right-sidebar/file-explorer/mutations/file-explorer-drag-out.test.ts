import { describe, expect, it, vi } from 'vitest'
import type { TreeNode } from '../tree/file-explorer-types'
import { canDragOutFile, writeFileExplorerDragOut } from './file-explorer-drag-out'

vi.mock('@/app-shell/chrome/desktop-window-chrome', () => ({
  isPairedWebClientWindow: () => false
}))

function makeNode(overrides: Partial<TreeNode> = {}): TreeNode {
  return {
    name: 'readme.md',
    path: '/workspace/project/docs/readme.md',
    relativePath: 'docs/readme.md',
    isDirectory: false,
    depth: 1,
    operationOwner: { kind: 'local' },
    ...overrides
  }
}

describe('file-explorer-drag-out security boundaries', () => {
  it('allows contained regular local files and writes a DownloadURL payload', () => {
    const node = makeNode()
    expect(canDragOutFile(node, 1)).toBe(true)

    const setData = vi.fn()
    writeFileExplorerDragOut({ setData }, node)
    expect(setData).toHaveBeenCalledWith(
      'DownloadURL',
      'application/octet-stream:readme.md:file:///workspace/project/docs/readme.md'
    )
  })

  it('blocks symlinks and files listed outside the project root', () => {
    expect(canDragOutFile(makeNode({ isSymlink: true }), 1)).toBe(false)
    expect(canDragOutFile(makeNode({ outsideProject: true }), 1)).toBe(false)

    const setData = vi.fn()
    writeFileExplorerDragOut({ setData }, makeNode({ isSymlink: true }))
    expect(setData).not.toHaveBeenCalled()
  })

  it('blocks path traversal, UNC paths, colons, separators, and control characters', () => {
    expect(canDragOutFile(makeNode({ relativePath: '../secret.txt' }), 1)).toBe(false)
    expect(canDragOutFile(makeNode({ path: '/workspace/../etc/passwd' }), 1)).toBe(false)
    expect(canDragOutFile(makeNode({ path: '//evil-host/share/file.txt' }), 1)).toBe(false)
    expect(canDragOutFile(makeNode({ path: '\\\\evil-host\\share\\file.txt' }), 1)).toBe(false)
    expect(canDragOutFile(makeNode({ name: 'bad:name.txt' }), 1)).toBe(false)
    expect(canDragOutFile(makeNode({ name: 'a/b.txt' }), 1)).toBe(false)
    expect(canDragOutFile(makeNode({ name: 'bad\nname.txt' }), 1)).toBe(false)
  })

  it('blocks directories, multi-file drags, and non-local owners', () => {
    expect(canDragOutFile(makeNode({ isDirectory: true }), 1)).toBe(false)
    expect(canDragOutFile(makeNode(), 2)).toBe(false)
    expect(
      canDragOutFile(makeNode({ operationOwner: { kind: 'ssh', connectionId: 's1' } }), 1)
    ).toBe(false)
  })
})
