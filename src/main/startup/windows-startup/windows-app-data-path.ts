import { mkdirSync } from 'node:fs'
import { win32 } from 'node:path'
import {
  getInstallKind,
  getPortableDataDir,
  isPortableDistribution
} from '../../distribution/install-kind'
import { PORTABLE_DATA_DIR_ENV } from '../../distribution/orca-home-dir'

export type WindowsAppDataPathHost = {
  getPath(name: 'appData' | 'userData' | 'logs' | 'crashDumps' | 'temp' | 'sessionData'): string
  setPath(
    name: 'appData' | 'userData' | 'logs' | 'crashDumps' | 'temp' | 'sessionData',
    value: string
  ): void
  getName(): string
  commandLine: { hasSwitch(name: string): boolean }
}

export function deriveWindowsAppDataPath(env: NodeJS.ProcessEnv): string {
  const appData = env.APPDATA?.trim()
  if (appData && win32.isAbsolute(appData)) {
    return appData
  }
  const userProfile = env.USERPROFILE?.trim()
  if (userProfile && win32.isAbsolute(userProfile)) {
    return win32.join(userProfile, 'AppData', 'Roaming')
  }
  throw new Error(
    'Orca could not find the Windows roaming AppData folder: Windows did not report it, and neither APPDATA nor USERPROFILE is set.'
  )
}

function readNativeAppDataPath(host: WindowsAppDataPathHost): string | null {
  try {
    return host.getPath('appData') || null
  } catch {
    return null
  }
}

function configurePortableDataPaths(host: WindowsAppDataPathHost): boolean {
  if (!isPortableDistribution(getInstallKind())) {
    return false
  }
  const dataDir = getPortableDataDir()
  process.env[PORTABLE_DATA_DIR_ENV] = dataDir
  const dirs: {
    name: 'userData' | 'sessionData' | 'logs' | 'crashDumps' | 'temp'
    path: string
  }[] = [
    { name: 'userData', path: dataDir },
    { name: 'sessionData', path: dataDir },
    { name: 'logs', path: win32.join(dataDir, 'logs') },
    { name: 'crashDumps', path: win32.join(dataDir, 'Crashpad') },
    { name: 'temp', path: win32.join(dataDir, 'temp') }
  ]
  for (const { name, path } of dirs) {
    mkdirSync(path, { recursive: true })
    host.setPath(name, path)
  }
  return true
}

/** Pin Windows profile paths before resolution: absent SSH/user profiles can make Chromium dereference null before Crashpad connects. */
export function ensureWindowsAppDataPath(
  host: WindowsAppDataPathHost,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): void {
  if (platform !== 'win32') {
    return
  }
  if (host.commandLine.hasSwitch('user-data-dir')) {
    return
  }
  if (configurePortableDataPaths(host)) {
    return
  }
  let appData = readNativeAppDataPath(host)
  if (!appData) {
    appData = deriveWindowsAppDataPath(env)
    mkdirSync(appData, { recursive: true })
    host.setPath('appData', appData)
  }
  // Use Electron's own value while bypassing its unsafe provider.
  host.setPath('userData', win32.join(appData, host.getName()))
}
