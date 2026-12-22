import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'

export class MacUpdatePolicy {
  private readonly ready: Promise<void>
  private denied: boolean

  constructor() {
    this.denied = process.platform === 'darwin' && process.type === 'browser' && app.isPackaged
    this.ready = this.denied ? this.verifyPackage() : Promise.resolve()
  }

  get blocked(): boolean {
    return this.denied
  }

  whenAllowed(run: () => void, onDenied?: () => void): void {
    if (!this.denied) {
      run()
      return
    }
    void this.ready
      .then(() => (this.denied ? onDenied?.() : run()))
      .catch((error) => {
        console.warn('[updater] Mac updater operation failed', error)
      })
  }

  async allowed(): Promise<boolean> {
    await this.ready
    return !this.denied
  }

  private async verifyPackage(): Promise<void> {
    try {
      const metadata = JSON.parse(await readFile(join(app.getAppPath(), 'package.json'), 'utf8'))
      this.denied = metadata.name !== 'orca' || metadata.orcaPersonalMac !== undefined
    } catch {
      this.denied = true
    }
  }
}
