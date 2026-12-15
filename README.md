# Elysium

A Windows desktop browser with a zoomable tab canvas, live split view and local ad blocking. Built with Electron, React and TypeScript.

![Elysium new tab in Amethyst](docs/elysium.png)

## Elysium 0.2.0

**Tab canvas** · Press **Ctrl + Space** to see how tabs connect. Opening a link in another tab connects the new tab to its parent. You can also right-click a tab and choose **New linked tab**. Drag cards to arrange them, drag the background to pan, scroll to zoom, or switch to the searchable list. **Arrange** resets the layout.

![Tab canvas showing six open pages and their connections](docs/canvas.png)

**Split view** · Press **Ctrl + Shift + S** to pair the active tab with an open tab, a search or a new page. Drag the divider to resize. Double-click to center it. Use the pane controls to swap sides or expand one tab. Switching to a third tab temporarily hides the pair. Return to either member to see both again. One pair is supported at a time.

**Command palette** · Press **Ctrl + K** to search actions, tabs, bookmarks and session history locally. Use the arrow keys to select a result and Enter to open it. Use **Ctrl + L** for web searches.

**Tab controls** · Drag tabs along the strip to reorder them. Right-click a tab to pin, mute, duplicate or split it. Pinning keeps the tab at the front for this session. The canvas stores positions in memory and never takes page screenshots.

### Ad blocker

Click the **shield** in the address bar to see blocked requests for the active page and the current session. Blocking is on by default. Turn it off for an exact hostname if a page breaks, or use the global switch. **Reload tab** refreshes already loaded content. Expand **Site exceptions** to remove individual exceptions.

The browser uses the [Ghostery filtering engine](https://github.com/ghostery/adblocker) and bundled [EasyList and EasyPrivacy](https://easylist.to/) snapshots. Filtering runs locally. The counter tracks network cancellations. Hiding an element does not increase that number. This build applies network and basic cosmetic filtering. It skips filter scripts, advanced selectors and top-level page blocking. Some first-party and video ads can still appear. Filter snapshots ship with the build and stay fixed until updated.

<details>
<summary>Ad blocker and command palette screenshots</summary>

![The ad blocker on a local test page](docs/blocker.png)

![Local command palette](docs/commands.png)

</details>

## Browser essentials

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
| Open the tab canvas | Ctrl + Space |
| Open the command palette | Ctrl + K |
| Start or exit split view | Ctrl + Shift + S |
| Switch pane | F6 |
| Resize a focused divider, reset | Left or Right, Home |
| Mute or unmute | Ctrl + Shift + M |
| Move a tab | Ctrl + Shift + Page Up or Page Down |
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
| `pnpm test` | Test address parsing, preferences, encryption, locking and tab geometry |
| `pnpm smoke` | Run isolated Windows tests for browsing, vault filling, split view, canvas, commands and ad filtering |
| `pnpm filters:update` | Refresh and compile both upstream lists. Review the [filter attribution and update notes](filters/README.md) |
| `pnpm build` | Bundle the renderer and Electron code in `dist` |
| `pnpm package:win` | Assemble a Windows folder with archive integrity verification |

Set `$env:ELYSIUM_NETWORK_TEST='1'` before `pnpm smoke` to include a request to example.com. The smoke test opens desktop windows and needs an interactive Windows session.

The main process owns native tabs, site permissions, storage and vault operations. The trusted interface uses a local protocol and a restricted bridge. Site tabs use separate sandboxed WebContentsViews. The browser uses a single window. Site permission requests, including camera, location and microphone, are currently denied. Some sites may require features this version lacks.

## Elysium 0.1.0

[Browse the original Windows preview](https://github.com/IGotMikuPoster/Elysium/tree/fc5687ac0f3aedc5d2bbe3cb4c7e32dba72028eb) or [download its source as a ZIP](https://github.com/IGotMikuPoster/Elysium/archive/fc5687ac0f3aedc5d2bbe3cb4c7e32dba72028eb.zip). Both links stay on version 0.1.0 as development continues on `main`.

## Design

The new tab page uses CSS colors, a vector mark, Manrope, Lucide icons and Simple Icons site marks. No wallpaper packs ship in this build. Brand names and marks belong to their respective owners.
