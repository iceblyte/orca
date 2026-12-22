import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdir, open, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { session, type Session } from 'electron'
import { getPortableDataDir } from '../../distribution/install-kind'
import { getZipExtractorCommand } from '../../../shared/archives/zip-extractor-command'
import { prepareElectronUpdaterProxySession } from '../lifecycle/electron-updater-proxy-session'
import {
  PORTABLE_RELEASES_ATOM_URL,
  PortableUpdateError,
  parsePortableReleaseAtom,
  parseSha256Sums,
  portableReleaseUrls,
  type PortableReleaseInfo
} from './portable-release'

type UpdaterFetchResponse = Awaited<ReturnType<Session['fetch']>>

function getUpdaterFetchSession(): Session {
  try {
    return prepareElectronUpdaterProxySession()
  } catch {
    return session.defaultSession
  }
}

async function fetchText(url: string): Promise<string> {
  const updaterSession = getUpdaterFetchSession()
  let response: UpdaterFetchResponse
  try {
    response = await updaterSession.fetch(url, { redirect: 'follow' })
  } catch {
    throw new PortableUpdateError('portableUpdateUnreachable')
  }
  if (!response.ok) {
    throw new PortableUpdateError('portableUpdateUnreachable')
  }
  return response.text()
}

export async function fetchLatestPortableRelease(): Promise<PortableReleaseInfo> {
  const xml = await fetchText(PORTABLE_RELEASES_ATOM_URL)
  const latest = parsePortableReleaseAtom(xml)
  if (!latest) {
    throw new PortableUpdateError('portableUpdateUnreachable')
  }
  return latest
}

async function downloadFile(
  url: string,
  destination: string,
  onProgress?: (percent: number) => void
): Promise<void> {
  const updaterSession = getUpdaterFetchSession()
  let response: UpdaterFetchResponse
  try {
    response = await updaterSession.fetch(url, { redirect: 'follow' })
  } catch {
    throw new PortableUpdateError('portableUpdateUnreachable')
  }
  if (!response.ok || !response.body) {
    throw new PortableUpdateError('portableUpdateUnreachable')
  }
  const total = Number.parseInt(response.headers.get('content-length') ?? '', 10)
  let received = 0
  const reader = response.body.getReader()
  const file = await open(destination, 'w')
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      if (!value) {
        continue
      }
      await file.write(value)
      received += value.byteLength
      if (Number.isFinite(total) && total > 0) {
        onProgress?.((received / total) * 100)
      }
    }
  } finally {
    await file.close()
  }
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024)
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
      if (bytesRead === 0) {
        break
      }
      hash.update(buffer.subarray(0, bytesRead))
    }
  } finally {
    await handle.close()
  }
  return hash.digest('hex')
}

function runExtractor(zipPath: string, extractDir: string): Promise<void> {
  const command = getZipExtractorCommand(zipPath, extractDir)
  return new Promise((resolve, reject) => {
    const child = spawn(command.file, command.args, {
      stdio: 'ignore',
      windowsHide: true
    })
    child.once('error', () => reject(new PortableUpdateError('portableUpdateArchiveInvalid')))
    child.once('exit', (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new PortableUpdateError('portableUpdateArchiveInvalid'))
      }
    })
  })
}

export async function downloadAndStagePortableUpdate(
  version: string,
  onProgress?: (percent: number) => void
): Promise<string> {
  const urls = portableReleaseUrls(version)
  const updatesDir = join(getPortableDataDir(), 'updates')
  const downloadsDir = join(updatesDir, 'downloads')
  const stagingRoot = join(updatesDir, 'staging')
  await mkdir(downloadsDir, { recursive: true })
  await rm(join(stagingRoot, version), { recursive: true, force: true })
  await mkdir(stagingRoot, { recursive: true })

  const zipPath = join(downloadsDir, urls.zipName)
  await rm(zipPath, { force: true })
  try {
    onProgress?.(0)
    await downloadFile(urls.zipUrl, zipPath, onProgress)
    const checksumText = await fetchText(urls.checksumUrl)
    const expectedHash = parseSha256Sums(checksumText, urls.zipName)
    if (!expectedHash) {
      throw new PortableUpdateError('portableUpdateArchiveInvalid')
    }
    const actualHash = await sha256File(zipPath)
    if (actualHash !== expectedHash) {
      throw new PortableUpdateError('portableUpdateHashMismatch')
    }
    const extractDir = join(stagingRoot, version)
    await mkdir(extractDir, { recursive: true })
    await runExtractor(zipPath, extractDir)
    const entries = await readdir(extractDir, { withFileTypes: true })
    const topLevelDirs = entries.filter((entry) => entry.isDirectory())
    const expectedDirName = `orca-v${version}-windows-x64`
    if (
      topLevelDirs.length !== 1 ||
      topLevelDirs[0].name !== expectedDirName ||
      entries.some((entry) => !entry.isDirectory())
    ) {
      throw new PortableUpdateError('portableUpdateArchiveInvalid')
    }
    const stagedDir = join(extractDir, expectedDirName)
    const stagedEntries = await readdir(stagedDir, { withFileTypes: true })
    if (!stagedEntries.some((entry) => entry.isFile() && entry.name.toLowerCase() === 'orca.exe')) {
      throw new PortableUpdateError('portableUpdateArchiveInvalid')
    }
    await rm(zipPath, { force: true })
    onProgress?.(100)
    return stagedDir
  } catch (error) {
    await rm(zipPath, { force: true }).catch(() => {})
    await rm(join(stagingRoot, version), { recursive: true, force: true }).catch(() => {})
    if (error instanceof PortableUpdateError) {
      throw error
    }
    throw new PortableUpdateError('portableUpdateArchiveInvalid')
  }
}

function quotePowerShell(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

export async function writePortableApplyScript(options: {
  version: string
  stagingDir: string
  appDir?: string
  exePath?: string
  waitPid?: number
}): Promise<string> {
  const appDir = options.appDir ?? dirname(process.execPath)
  const exePath = options.exePath ?? process.execPath
  const waitPid = options.waitPid ?? process.pid
  const applyDir = join(getPortableDataDir(), 'updates', 'apply')
  await mkdir(applyDir, { recursive: true })
  const scriptPath = join(applyDir, `apply-orca-${options.version}.ps1`)
  const script = `$ErrorActionPreference = 'SilentlyContinue'
$appDir = ${quotePowerShell(appDir)}
$stagingDir = ${quotePowerShell(options.stagingDir)}
$exePath = ${quotePowerShell(exePath)}
$waitPid = ${waitPid}

try {
  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline) {
    $proc = Get-Process -Id $waitPid -ErrorAction SilentlyContinue
    if (-not $proc) { break }
    Start-Sleep -Milliseconds 200
  }
  Start-Sleep -Milliseconds 500
  Get-CimInstance Win32_Process | Where-Object {
    $_.ProcessId -ne $PID -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($appDir, [System.StringComparison]::OrdinalIgnoreCase)
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500
  $entries = Get-ChildItem -LiteralPath $appDir -Force
  foreach ($entry in $entries) {
    if ($entry.Name -ieq 'data') { continue }
    Remove-Item -LiteralPath $entry.FullName -Recurse -Force -ErrorAction SilentlyContinue
  }
  $staged = Get-ChildItem -LiteralPath $stagingDir -Force
  foreach ($entry in $staged) {
    $dest = Join-Path $appDir $entry.Name
    if ($entry.PSIsContainer) {
      Copy-Item -LiteralPath $entry.FullName -Destination $dest -Recurse -Force -ErrorAction SilentlyContinue
    } else {
      Copy-Item -LiteralPath $entry.FullName -Destination $dest -Force -ErrorAction SilentlyContinue
    }
  }
  Start-Process -FilePath $exePath -WorkingDirectory $appDir
} finally {
  Remove-Item -LiteralPath (Join-Path $appDir 'data\\updates') -Recurse -Force -ErrorAction SilentlyContinue
}
`
  await writeFile(scriptPath, script, 'utf8')
  return scriptPath
}

export function spawnDetachedPowerShell(scriptPath: string): void {
  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-File',
      scriptPath
    ],
    { detached: true, stdio: 'ignore', windowsHide: true }
  )
  child.unref()
}
