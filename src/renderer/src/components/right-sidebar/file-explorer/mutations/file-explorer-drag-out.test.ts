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
    isSymlink: false,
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
    // Search rows do not know whether their file is a link.
    expect(canDragOutFile(makeNode({ isSymlink: undefined }), 1)).toBe(false)

    const setData = vi.fn()
    writeFileExplorerDragOut({ setData }, makeNode({ isSymlink: true }))
    expect(setData).not.toHaveBeenCalled()
  })

  it.each([
    ['parent segment', { relativePath: '../secret.txt' }],
    ['nested parent segment', { relativePath: 'docs/../../secret.txt' }],
    ['backslash parent segment', { relativePath: 'docs\\..\\secret.txt' }],
    ['absolute relative path', { relativePath: '/etc/passwd' }],
    ['drive relative path', { relativePath: 'C:secret.txt' }],
    ['empty relative path', { relativePath: '' }],
    ['parent segment in the absolute path', { path: '/workspace/../etc/passwd' }],
    ['non-absolute path', { path: 'docs/readme.md' }],
    ['forward-slash UNC path', { path: '//evil-host/share/file.txt' }],
    ['backslash UNC path', { path: '\\\\evil-host\\share\\file.txt' }],
    ['mixed-separator UNC path', { path: '/\\evil-host\\share\\file.txt' }],
    ['device path', { path: '\\\\?\\C:\\file.txt' }],
    ['control character in the path', { path: '/workspace/a\u0000b.txt' }],
    ['colon in the name', { name: 'bad:name.txt' }],
    ['separator in the name', { name: 'a/b.txt' }],
    ['backslash in the name', { name: 'a\\b.txt' }],
    ['newline in the name', { name: 'bad\nname.txt' }],
    ['delete character in the name', { name: 'bad\u007fname.txt' }],
    ['dot-dot name', { name: '..' }],
    ['empty name', { name: '' }]
  ])('blocks a %s at both entry points', (_label, overrides) => {
    const node = makeNode(overrides)
    expect(canDragOutFile(node, 1)).toBe(false)

    const setData = vi.fn()
    writeFileExplorerDragOut({ setData }, node)
    expect(setData).not.toHaveBeenCalled()
  })

  it('allows a Windows drive path and a name that merely contains dots', () => {
    const node = makeNode({
      name: 'v1..2.md',
      path: 'C:\\work\\docs\\v1..2.md',
      relativePath: 'docs\\v1..2.md'
    })
    expect(canDragOutFile(node, 1)).toBe(true)
  })

  it('blocks directories, multi-file drags, and non-local owners', () => {
    expect(canDragOutFile(makeNode({ isDirectory: true }), 1)).toBe(false)
    expect(canDragOutFile(makeNode(), 2)).toBe(false)
    expect(
      canDragOutFile(makeNode({ operationOwner: { kind: 'ssh', connectionId: 's1' } }), 1)
    ).toBe(false)
  })
})
