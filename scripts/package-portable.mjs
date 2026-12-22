#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = packageJson.version
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error(`package.json version must be a stable semver, got: ${version}`)
}

const args = process.argv.slice(2)
const readArg = (name, fallback) => {
  const index = args.indexOf(name)
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback
}
const inputDir = resolve(readArg('--input', join(root, 'dist', 'win-unpacked')))
const outputDir = resolve(readArg('--out', join(root, 'dist', 'portable')))
const topLevelName = `orca-v${version}-windows-x64`
const stageDir = join(outputDir, topLevelName)
const zipPath = join(outputDir, `${topLevelName}.zip`)

if (!existsSync(join(inputDir, 'Orca.exe'))) {
  throw new Error(`Missing packaged app at ${join(inputDir, 'Orca.exe')}`)
}
if (!existsSync(join(root, 'LICENSE'))) {
  throw new Error('Missing LICENSE in repository root')
}

rmSync(stageDir, { recursive: true, force: true })
rmSync(zipPath, { force: true })
mkdirSync(outputDir, { recursive: true })
cpSync(inputDir, stageDir, { recursive: true })
if (existsSync(join(stageDir, 'data'))) {
  rmSync(join(stageDir, 'data'), { recursive: true, force: true })
}
writeFileSync(join(stageDir, 'portable'), '')
cpSync(join(root, 'LICENSE'), join(stageDir, 'LICENSE'))

const zipEntries = readdirSync(stageDir)
if (!zipEntries.includes('Orca.exe') || !zipEntries.includes('portable')) {
  throw new Error('Staged portable directory is missing Orca.exe or the portable marker')
}

const tarProgram = process.platform === 'win32' ? 'tar.exe' : 'tar'
const zipResult = spawnSync(tarProgram, ['-a', '-cf', zipPath, '-C', outputDir, topLevelName], {
  stdio: 'inherit'
})
if (zipResult.error || zipResult.status !== 0) {
  throw new Error(`Failed to create ${zipPath}`)
}

const listResult = spawnSync(tarProgram, ['-tf', zipPath], { encoding: 'utf8' })
if (listResult.status !== 0) {
  throw new Error(`Failed to list ${zipPath}`)
}
const entries = listResult.stdout
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
if (entries.some((entry) => !entry.startsWith(`${topLevelName}/`))) {
  throw new Error('Portable zip must contain a single top-level folder')
}

const hash = createHash('sha256').update(readFileSync(zipPath)).digest('hex')
const sizeMb = (statSync(zipPath).size / 1024 / 1024).toFixed(1)
console.log(`Created ${zipPath} (${sizeMb} MB)`)
console.log(`SHA-256: ${hash}`)
console.log(`Top-level folder: ${topLevelName}`)
