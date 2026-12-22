import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PORTABLE_MARKER_FILE_NAME, detectInstallKind, getPortableDataDir } from './install-kind'

const roots: string[] = []

function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'orca-install-kind-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('detectInstallKind', () => {
  it('detects a portable build from the marker beside the executable', () => {
    const root = makeRoot()
    const appDir = join(root, 'orca-v1.4.318-windows-x64')
    mkdirSync(appDir, { recursive: true })
    writeFileSync(join(appDir, PORTABLE_MARKER_FILE_NAME), '')
    const execPath = join(appDir, 'Orca.exe')

    expect(detectInstallKind({ platform: 'win32', isPackaged: true, execPath })).toBe('portable')
    expect(getPortableDataDir(execPath)).toBe(join(appDir, 'data'))
  })

  it('detects Scoop from the current junction under apps\\orca', () => {
    const root = makeRoot()
    const execPath = join(root, 'apps', 'orca', 'current', 'Orca.exe')

    expect(detectInstallKind({ platform: 'win32', isPackaged: true, execPath })).toBe('scoop')
  })

  it('detects Scoop versioned installs and prefers them over the marker', () => {
    const root = makeRoot()
    const appDir = join(root, 'apps', 'orca', '1.4.318')
    mkdirSync(appDir, { recursive: true })
    writeFileSync(join(appDir, PORTABLE_MARKER_FILE_NAME), '')
    const execPath = join(appDir, 'Orca.exe')

    expect(detectInstallKind({ platform: 'win32', isPackaged: true, execPath })).toBe('scoop')
    expect(getPortableDataDir(execPath)).toBe(join(root, 'apps', 'orca', 'current', 'data'))
  })

  it('keeps installed builds standard without a portable marker', () => {
    const root = makeRoot()
    const execPath = join(root, 'Programs', 'Orca', 'Orca.exe')

    expect(detectInstallKind({ platform: 'win32', isPackaged: true, execPath })).toBe('standard')
  })

  it('does not treat non-Windows or unpackaged launches as portable', () => {
    const root = makeRoot()
    const execPath = join(root, 'apps', 'orca', 'current', 'Orca.exe')

    expect(detectInstallKind({ platform: 'linux', isPackaged: true, execPath })).toBe('standard')
    expect(detectInstallKind({ platform: 'win32', isPackaged: false, execPath })).toBe('standard')
  })
})
