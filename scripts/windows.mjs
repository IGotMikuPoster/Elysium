import { cp, mkdir, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { createPackage, getRawHeader } from '@electron/asar'
import { flipFuses, FuseVersion, FuseV1Options as Fuse } from '@electron/fuses'
import { NtExecutable, NtExecutableResource, Data, Resource } from 'resedit'
import electron from 'electron'
import { writeNotices } from './notices.mjs'

if (process.platform !== 'win32') throw new Error('Package Elysium on Windows.')
const target = resolve('release', 'Elysium')
const path = join(target, 'Elysium.exe')
const archive = join(target, 'resources', 'app.asar')
const pkg = JSON.parse(await readFile('package.json', 'utf8'))
await mkdir('.tmp', { recursive: true })
const stage = await mkdtemp(resolve('.tmp/bundle-'))

try {
  await cp(dirname(electron), target, {
    recursive: true,
    filter: (source) => !['electron.exe', 'default_app.asar'].includes(basename(source)),
  })
  await cp('dist', join(stage, 'dist'), { recursive: true })
  const { name, version, productName, main } = pkg
  await writeFile(join(stage, 'package.json'), JSON.stringify({ name, version, productName, main }))
  await createPackage(stage, archive)
} finally {
  await rm(stage, { recursive: true, force: true })
}

const hash = createHash('sha256').update(getRawHeader(archive).headerString).digest('hex')
const integrity = JSON.stringify([{ file: 'resources\\app.asar', alg: 'sha256', value: hash }])
const binary = NtExecutable.from(await readFile(electron), { ignoreCert: true })
const resources = NtExecutableResource.from(binary)
resources.entries.push({
  type: 'INTEGRITY',
  id: 'ELECTRONASAR',
  lang: 1033,
  codepage: 0,
  bin: new TextEncoder().encode(integrity).buffer,
})
const icon = new Data.RawIconItem(await readFile('dist/icon.png'), 256, 256, 32)
Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, 1033, [icon])
const [info] = Resource.VersionInfo.fromEntries(resources.entries)
info.setFileVersion(pkg.version)
info.setProductVersion(pkg.version)
for (const language of info.getAllLanguagesForStringValues()) {
  info.setStringValues(language, {
    CompanyName: 'Elysium',
    ProductName: 'Elysium',
    FileDescription: 'Elysium Browser',
    InternalName: 'Elysium',
    OriginalFilename: 'Elysium.exe',
  })
}
info.outputToResourceEntries(resources.entries)
resources.outputResource(binary)
await writeFile(path, new Uint8Array(binary.generate()))
await flipFuses(path, {
  version: FuseVersion.V1,
  [Fuse.RunAsNode]: false,
  [Fuse.EnableCookieEncryption]: true,
  [Fuse.EnableNodeOptionsEnvironmentVariable]: false,
  [Fuse.EnableNodeCliInspectArguments]: false,
  [Fuse.EnableEmbeddedAsarIntegrityValidation]: true,
  [Fuse.OnlyLoadAppFromAsar]: true,
  [Fuse.GrantFileProtocolExtraPrivileges]: false,
})
await writeNotices(join(target, 'THIRD-PARTY-NOTICES.txt'))
console.log('Packaged ' + path)
