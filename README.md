# Elysium

A Windows desktop browser built with Electron, React and TypeScript. Start with a color palette, pick a search engine and add shortcuts to the sites you use.

![Elysium new tab in Amethyst](docs/elysium.png)

## Elysium 0.1.0

[Browse the original Windows preview](https://github.com/IGotMikuPoster/Elysium/tree/fc5687ac0f3aedc5d2bbe3cb4c7e32dba72028eb) or [download its source as a ZIP](https://github.com/IGotMikuPoster/Elysium/archive/fc5687ac0f3aedc5d2bbe3cb4c7e32dba72028eb.zip). Both links stay on version 0.1.0 as development continues on `main`.

- Browse in Chromium tabs, move through page history, find text, zoom, switch tabs and reopen closed tabs.
- Search with Google, DuckDuckGo, Bing or Brave. Right-click a shortcut to edit it.
- Save bookmarks, view this session’s history and manage downloads.
- Choose Amethyst, Graphite, Forest, Ocean, Rose or Pearl. Toggle the background glow, clock and shortcuts independently.
- Create a local password vault, generate and edit logins, and choose when to fill a matching site.

**Experimental preview. Use test accounts and disposable passwords.** This project has no independent security review, automatic updater or signed distribution. Read [Security and data storage](SECURITY.md) before trying the vault.

## Run on Windows

Use Node.js 24 and pnpm 11. For the latest code, clone the repository in PowerShell.

```powershell
git clone https://github.com/IGotMikuPoster/Elysium.git
Set-Location Elysium
```

If you downloaded the 0.1.0 ZIP, extract it and open PowerShell in the folder containing `package.json`. From either source folder, install dependencies and start the browser.

```powershell
pnpm install --frozen-lockfile
pnpm start
```

The first run downloads Electron. To make a local Windows build, run `pnpm package:win`. Launch `release\Elysium\Elysium.exe` and keep the entire folder together. The package is unsigned. Close the packaged app before rebuilding.

## Keyboard shortcuts

| Action | Keys |
| --- | --- |
| Focus the address bar | Ctrl + L |
| Focus new tab search | / |
| New tab, close tab, reopen tab | Ctrl + T, Ctrl + W, Ctrl + Shift + T |
| Search open tabs | Ctrl + Space |
| Switch tabs | Ctrl + Tab, Ctrl + Shift + Tab |
| Select a tab | Ctrl + 1 through 8, Ctrl + 9 for last |
| Navigate back or forward | Alt + Left, Alt + Right |
| Reload or stop | Ctrl + R, F5 |
| Find in page | Ctrl + F |
| Bookmark page, open bookmarks | Ctrl + D, Ctrl + B |
| History, downloads | Ctrl + H, Ctrl + J |
| Passwords | Ctrl + Shift + P |
| Customize | Ctrl + , |
| Zoom in, zoom out, reset | Ctrl + Plus, Ctrl + Minus, Ctrl + 0 |
| Dismiss panel | Esc |

## Passwords

Open **Passwords** with the key icon. Create a unique master passphrase of at least 15 characters. Keep it safe. The vault also depends on your Windows account and profile, and there is no recovery feature.

Choose **Add login** and enter an HTTPS site, username and password. The dice button generates a 24-character password. On the matching sign-in page, unlock the vault and check the full site address on the **Fill** button before clicking. Elysium never automatically saves or submits passwords. Some multi-step sign-in forms are incompatible.

## Development

| Command | Purpose |
| --- | --- |
| `pnpm typecheck` | Check the TypeScript sources |
| `pnpm test` | Test address parsing, preferences, encryption and locking |
| `pnpm smoke` | Launch an isolated Windows profile and exercise the UI, including a local synthetic HTTPS form |
| `pnpm build` | Bundle the renderer and Electron code in `dist` |
| `pnpm package:win` | Assemble a Windows folder with archive integrity verification |

Set `$env:ELYSIUM_NETWORK_TEST='1'` before `pnpm smoke` to include a request to example.com. The smoke test opens desktop windows and needs an interactive Windows session.

The main process owns native tabs, site permissions, storage and vault operations. The trusted interface uses a local protocol and a restricted bridge. Site tabs use separate sandboxed WebContentsViews. The browser uses a single window. Site permission requests, including camera, location and microphone, are currently denied. Some sites may require features this version lacks.

## Design

The new tab page uses CSS colors, a vector mark, Manrope, Lucide icons and Simple Icons site marks. No wallpaper packs ship in this build. Brand names and marks belong to their respective owners.
