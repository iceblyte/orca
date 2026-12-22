import type { UpdaterFailureCode } from '../../../shared/updater/updater-failure-copy'

export const PORTABLE_RELEASES_REPOSITORY = 'iceblyte/portable-releases'
export const PORTABLE_RELEASES_ATOM_URL = `https://github.com/${PORTABLE_RELEASES_REPOSITORY}/releases.atom`
export const PORTABLE_RELEASE_APP = 'orca'

export class PortableUpdateError extends Error {
  readonly code: UpdaterFailureCode

  constructor(code: UpdaterFailureCode) {
    super(code)
    this.name = 'PortableUpdateError'
    this.code = code
  }
}

export type PortableReleaseInfo = {
  version: string
  tag: string
}

export type PortableReleaseUrls = {
  tag: string
  zipName: string
  zipUrl: string
  checksumUrl: string
  releaseUrl: string
}

function compareNumericVersions(left: string, right: string): number {
  const leftParts = left.split('.').map((part) => Number.parseInt(part, 10) || 0)
  const rightParts = right.split('.').map((part) => Number.parseInt(part, 10) || 0)
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const diff = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (diff !== 0) {
      return diff
    }
  }
  return 0
}

/** Parse the release Atom feed and return the newest stable `orca-v<version>` entry. */
export function parsePortableReleaseAtom(xml: string): PortableReleaseInfo | null {
  const entries = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [xml]
  const versions: string[] = []
  for (const entry of entries) {
    const match = /<title[^>]*>\s*orca-v(\d+\.\d+\.\d+)\s*<\/title>/i.exec(entry)
    if (match) {
      versions.push(match[1])
    }
  }
  const unique = [...new Set(versions)]
  if (unique.length === 0) {
    const fallback = /orca-v(\d+\.\d+\.\d+)/i.exec(xml)
    return fallback ? { version: fallback[1], tag: `orca-v${fallback[1]}` } : null
  }
  unique.sort((left, right) => compareNumericVersions(right, left))
  const version = unique[0]
  return { version, tag: `orca-v${version}` }
}

export function portableReleaseUrls(version: string): PortableReleaseUrls {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new PortableUpdateError('portableUpdateUnreachable')
  }
  const tag = `orca-v${version}`
  const zipName = `${tag}-windows-x64.zip`
  const base = `https://github.com/${PORTABLE_RELEASES_REPOSITORY}/releases/download/${tag}`
  return {
    tag,
    zipName,
    zipUrl: `${base}/${zipName}`,
    checksumUrl: `${base}/SHA256SUMS.txt`,
    releaseUrl: `https://github.com/${PORTABLE_RELEASES_REPOSITORY}/releases/tag/${tag}`
  }
}

export function parseSha256Sums(text: string, fileName: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const match = /^([a-fA-F0-9]{64})\s+\*?(.+?)\s*$/.exec(line.trim())
    if (match && match[2] === fileName) {
      return match[1].toLowerCase()
    }
  }
  return null
}
