import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { getInstallKind, getPortableDataDir, isPortableDistribution } from './install-kind'

export const PORTABLE_DATA_DIR_ENV = 'ORCA_PORTABLE_DATA_DIR'

/** Orca-owned home state lives in `~/.orca` normally, and beside the portable data in portable/Scoop builds. */
export function getOrcaHomeDir(): string {
  const portableDataDir = process.env[PORTABLE_DATA_DIR_ENV]?.trim()
  if (portableDataDir) {
    return join(portableDataDir, '.orca')
  }
  if (isPortableDistribution(getInstallKind())) {
    return join(getPortableDataDir(), '.orca')
  }
  return join(homedir(), '.orca')
}

/** Resolve the `.orca` directory for a caller-supplied home; portable/Scoop runs share the redirect. */
export function resolveOrcaHomeDir(home: string, actualHome: string = homedir()): string {
  if (
    isPortableDistribution(getInstallKind()) &&
    resolve(home).toLowerCase() === resolve(actualHome).toLowerCase()
  ) {
    return getOrcaHomeDir()
  }
  return join(home, '.orca')
}
