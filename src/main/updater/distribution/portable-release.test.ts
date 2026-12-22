import { describe, expect, it } from 'vitest'
import { parsePortableReleaseAtom, parseSha256Sums, portableReleaseUrls } from './portable-release'

describe('parsePortableReleaseAtom', () => {
  it('picks the newest stable orca release entry', () => {
    const xml = `<feed>
      <entry><title>orca-v1.4.317</title></entry>
      <entry><title>orca-v1.4.318</title></entry>
      <entry><title>orca-v1.4.99</title></entry>
      <entry><title>orca-v1.4.319-rc.1</title></entry>
    </feed>`

    expect(parsePortableReleaseAtom(xml)).toEqual({
      version: '1.4.318',
      tag: 'orca-v1.4.318'
    })
  })

  it('returns null when the feed has no orca release', () => {
    expect(
      parsePortableReleaseAtom('<feed><entry><title>argus-v0.8.0</title></entry></feed>')
    ).toBe(null)
  })
})

describe('portableReleaseUrls', () => {
  it('builds release download and checksum URLs', () => {
    expect(portableReleaseUrls('1.4.318')).toEqual({
      tag: 'orca-v1.4.318',
      zipName: 'orca-v1.4.318-windows-x64.zip',
      zipUrl:
        'https://github.com/iceblyte/portable-releases/releases/download/orca-v1.4.318/orca-v1.4.318-windows-x64.zip',
      checksumUrl:
        'https://github.com/iceblyte/portable-releases/releases/download/orca-v1.4.318/SHA256SUMS.txt',
      releaseUrl: 'https://github.com/iceblyte/portable-releases/releases/tag/orca-v1.4.318'
    })
  })
})

describe('parseSha256Sums', () => {
  const hash = 'a'.repeat(64)

  it('finds the checksum for the exact archive name', () => {
    const text = `${'b'.repeat(64)}  orca-v1.4.317-windows-x64.zip\n${hash}  orca-v1.4.318-windows-x64.zip\n`
    expect(parseSha256Sums(text, 'orca-v1.4.318-windows-x64.zip')).toBe(hash)
  })

  it('rejects missing or malformed checksum lines', () => {
    expect(parseSha256Sums(`${hash}  other.zip`, 'orca-v1.4.318-windows-x64.zip')).toBeNull()
    expect(
      parseSha256Sums('not-a-hash  orca-v1.4.318-windows-x64.zip', 'orca-v1.4.318-windows-x64.zip')
    ).toBeNull()
  })
})
