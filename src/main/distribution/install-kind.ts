import { existsSync } from 'node:fs'
import { win32 } from 'node:path'

export type InstallKind = 'standard' | 'portable' | 'scoop'

export type DetectInstallKindOptions = {
  platform?: NodeJS.Platform
  execPath?: string
  isPackaged?: boolean
}

export const PORTABLE_MARKER_FILE_NAME = 'portable'
export const PORTABLE_DATA_DIR_NAME = 'data'

let cachedInstallKind: InstallKind | undefined

function isScoopAppsLayout(execDir: string): boolean {
  const segments = win32.resolve(execDir).toLowerCase().split(win32.sep).filter(Boolean)
  const count = segments.length
  if (count < 3 || segments[count - 3] !== 'apps' || segments[count - 2] !== 'orca') {
    return false
  }
  const leaf = segments[count - 1]
  return leaf === 'current' || /^\d+\.\d+\.\d+/.test(leaf)
}

/** Windows portable builds ship a `portable` marker beside the executable; Scoop links `current` under `apps\orca`. */
export function detectInstallKind(options: DetectInstallKindOptions = {}): InstallKind {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') {
    return 'standard'
  }
  if (options.isPackaged === false) {
    return 'standard'
  }
  const execPath = options.execPath ?? process.execPath
  const execDir = win32.dirname(execPath)
  if (isScoopAppsLayout(execDir)) {
    return 'scoop'
  }
  if (existsSync(win32.join(execDir, PORTABLE_MARKER_FILE_NAME))) {
    return 'portable'
  }
  return 'standard'
}

export function getInstallKind(): InstallKind {
  cachedInstallKind ??= detectInstallKind()
  return cachedInstallKind
}

export function isPortableDistribution(kind: InstallKind = getInstallKind()): boolean {
  return kind === 'portable' || kind === 'scoop'
}

export function getPortableDataDir(execPath: string = process.execPath): string {
  const execDir = win32.dirname(execPath)
  if (isScoopAppsLayout(execDir)) {
    // Scoop creates the persist junction on `current\data`; a versioned launch path must share it.
    const segments = win32.resolve(execDir).split(win32.sep).filter(Boolean)
    return win32.join(...segments.slice(0, -1), 'current', PORTABLE_DATA_DIR_NAME)
  }
  return win32.join(execDir, PORTABLE_DATA_DIR_NAME)
}

export function resetInstallKindCacheForTests(): void {
  cachedInstallKind = undefined
}
