# Building Elysium on Windows

Use 64-bit Windows, Node.js 24 and pnpm 11. If you just want to try the browser, grab the [Windows installer or ZIP](https://github.com/IGotMikuPoster/Elysium/releases/latest).

## Get started

Open PowerShell and build the app without launching it.

```powershell
git clone https://github.com/IGotMikuPoster/Elysium.git
Set-Location Elysium
pnpm install --frozen-lockfile
pnpm build
```

The build goes into `dist`. Run `pnpm start` when you want to open Elysium on your desktop. It rebuilds the app first.

## Test a change

```powershell
pnpm typecheck
pnpm test
pnpm smoke
```

The first two commands check types and run unit tests. The smoke tests open Elysium with a temporary profile on a separate [Windows desktop](https://learn.microsoft.com/en-us/windows/win32/winstation/desktops). The launcher checks each window before showing it and stops if isolation fails. It never switches your active desktop.

To check desktop isolation on its own, run `node tests/desktop.mjs`. If the launcher fails to compile, check that `$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe` exists. The launcher lives in `.tmp` and stays out of the release.

- Set `$env:ELYSIUM_NETWORK_TEST = '1'` before `pnpm smoke` to include a visit to example.com.
- Run `pnpm test:memory` to compare memory use before and after putting eight tabs to sleep.
- For changes to the ad blocker, see [Updating the filter lists](../filters/README.md).

## Make a Windows build

Close any copy running from `release\Elysium` before rebuilding.

- `pnpm package:win` creates `release\Elysium\Elysium.exe`. Keep the whole folder together.
- `pnpm release:win` builds that folder, the installer and the ZIP in `release`. It downloads the NSIS installer compiler on the first run. The builds are unsigned.
- After building the installer, run `pnpm test:installer` to check that reinstalling restores a missing file and uninstalling leaves user files alone. This runs on separate desktops in a temporary folder and skips the Start menu and registry.

## Publish an update

Use a new three-part version in `package.json` for every release. Update the download links in the README and write the release notes in `docs/releases`. Build and test the installer and ZIP before tagging the commit.

1. Publish the release on GitHub with both files from `release`. Keep their filenames unchanged. Check that the installer downloads correctly.
2. On the Windows account that holds the publisher key, run `node scripts/sign-update.mjs` with PowerShell 7.2 or newer available as `pwsh`. Use the exact installer you uploaded.
3. Commit `updates/windows.json` to `main` once the release is public. This tells installed browsers that an update is ready.

The signing key lives in the original publisher’s Windows key store. Only its public key ships with Elysium. If the private key is lost, existing installs need a manual upgrade before they’ll accept a new key. Signing the update information doesn’t sign the Windows executable.
