import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// Inspect the registration commands without registering a browser on the test machine.
const script = await readFile(new URL('../scripts/installer.nsi', import.meta.url), 'utf8')
const defines = new Map()
const lines = []
for (const line of script.split(/\r?\n/)) {
  const command = line.trim().replace(/\$\{(\w+)\}/g, (original, key) => defines.get(key) ?? original)
  const define = command.match(/^!define (\w+) (["'])(.*)\2$/)
  if (define) defines.set(define[1], define[3])
  else if (command && !command.startsWith(';')) lines.push(command)
}

const client = 'Software\\Clients\\StartMenuInternet\\Elysium'
const capabilities = client + '\\Capabilities'
const url = 'Software\\Classes\\ElysiumURL'
const registered = 'Software\\RegisteredApplications'
const uninstall = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ElysiumBrowser'
const browser = '"$INSTDIR\\Elysium.exe"'
const openLink = browser + ' -- "%1"'

test('Windows can offer Elysium for web links without making it the default', () => {
  assert(lines.includes('RequestExecutionLevel user'))
  assert.doesNotMatch(script, /UserChoice|FileAssociations|MimeAssociations|HKLM|HKCR/i)
  const writes = lines.filter((line) => line.startsWith('WriteReg'))
  for (const line of writes) {
    const key = line.match(/^WriteReg\w+ HKCU "([^"]+)"/)?.[1]
    assert(
      [client, url, registered, uninstall].some((root) => key === root || key?.startsWith(root + '\\')),
      line,
    )
  }
  assert(writes.includes(`WriteRegStr HKCU "${registered}" "Elysium" "${capabilities}"`))
  assert(writes.includes(`WriteRegStr HKCU "${capabilities}" "ApplicationName" "Elysium"`))
  assert(writes.includes(`WriteRegStr HKCU "${capabilities}" "ApplicationIcon" '${browser},0'`))
  assert(writes.includes(`WriteRegStr HKCU "${capabilities}\\Startmenu" "StartMenuInternet" "Elysium"`))
  assert(writes.includes(`WriteRegStr HKCU "${client}\\shell\\open\\command" "" '${browser}'`))
  assert(writes.includes(`WriteRegStr HKCU "${url}" "URL Protocol" ""`))
  assert(writes.includes(`WriteRegStr HKCU "${url}\\shell\\open\\command" "" '${openLink}'`))
  assert.deepEqual(
    writes.filter((line) => line.includes('URLAssociations')).sort(),
    ['http', 'https'].map(
      (scheme) => `WriteRegStr HKCU "${capabilities}\\URLAssociations" "${scheme}" "ElysiumURL"`,
    ),
  )
})

test('uninstall checks ownership before it removes each registration', () => {
  const remove = lines.slice(lines.indexOf('Section "Uninstall"'))
  const checks = [
    [`"${uninstall}" "InstallLocation"`, '"$INSTDIR"'],
    [`"${client}\\shell\\open\\command" ""`, `'${browser}'`],
    [`"${registered}" "Elysium"`, `"${capabilities}"`],
    [`"${url}\\shell\\open\\command" ""`, `'${openLink}'`],
  ]
  for (const [location, value] of checks) {
    const i = remove.indexOf(`ReadRegStr $0 HKCU ${location}`)
    assert(i >= 0)
    assert.equal(remove[i + 1], '${If} $0 == ' + value)
  }
  assert.deepEqual(
    remove.filter((line) => line.startsWith('DeleteReg')),
    [
      `DeleteRegValue HKCU "${registered}" "Elysium"`,
      `DeleteRegKey HKCU "${client}"`,
      `DeleteRegKey HKCU "${url}"`,
      `DeleteRegKey HKCU "${uninstall}"`,
    ],
  )
})

test('isolated installs skip the registry, Start menu, shell notifications and relaunch', () => {
  assert.match(script, /"\/NOINTEGRATION" \$R1\s+\$\{IfNot\} \$\{Errors\}\s+StrCpy \$Integrate 0/)
  const guards = []
  for (const line of lines) {
    if (/^\$\{If(Not)?\}/.test(line)) guards.push(line)
    if (line === '${EndIf}') guards.pop()
    if (/^(ReadReg|WriteReg|DeleteReg|CreateShortcut|Exec|System::Call)|\$SMPROGRAMS/.test(line)) {
      assert(guards.includes('${If} $Integrate == 1'), line)
    }
  }
})

test('only an explicit silent update can reopen the browser after success', () => {
  const success = lines.slice(lines.indexOf('Function .onInstSuccess'), lines.indexOf('Section "Uninstall"'))
  assert.deepEqual(
    lines.filter((line) => line.startsWith('Exec')),
    [`Exec '${browser}'`],
  )
  assert(success.includes('${AndIf} $IsUpdate == 1'))
  assert(success.includes('${AndIf} ${Silent}'))
  const flag = success.indexOf('${GetOptions} $R0 "/RELAUNCH" $R1')
  assert(flag >= 0)
  assert.deepEqual(success.slice(flag + 1, flag + 4), [
    '${IfNot} ${Errors}',
    '${AndIf} $R1 == ""',
    `Exec '${browser}'`,
  ])
  assert(lines.indexOf('StrCpy $IsUpdate 1') < lines.indexOf('!include "${WORK}\\install.nsh"'))
  assert.match(script, /"InstallLocation"\s+\$\{If\} \$0 == "\$INSTDIR"\s+StrCpy \$IsUpdate 1/)
})
