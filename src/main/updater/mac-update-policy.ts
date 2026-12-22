import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

export function macUpdatesBlocked(): boolean {
  if (process.platform !== 'darwin' || !app.isPackaged) {
    return false
  }
  try {
    const metadata = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8'))
    return metadata.name !== 'orca' || metadata.orcaPersonalMac !== undefined
  } catch {
    return true
  }
}
