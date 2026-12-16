# Elysium

A Windows browser for people who open a lot of tabs. You can spread them out on a canvas, read two pages side by side and save articles for later.

**[Download the Windows x64 installer](https://github.com/IGotMikuPoster/Elysium/releases/download/v0.32.0/Elysium-0.32.0-Setup-x64.exe)** · [Get the ZIP](https://github.com/IGotMikuPoster/Elysium/releases/download/v0.32.0/Elysium-0.32.0-Windows-x64.zip)

Run the installer and open Elysium from the Start menu. If you picked the ZIP, extract the whole folder and open `Elysium.exe`. To update, close Elysium and run the [latest installer](https://github.com/IGotMikuPoster/Elysium/releases/latest).

![Elysium with grouped tabs and shortcuts on the new tab page](docs/icon-tabs.png)

## A few things to try

**See where a rabbit hole started.** Open a few links in new tabs, then press **Ctrl + Space**. The canvas draws a line back to the tab each link came from. Drag the cards around, zoom out, or pick a tab to jump back in.

![The tab canvas with lines connecting related pages](docs/canvas.png)

**Put two pages side by side.** Press **Ctrl + Shift + S** to pair your current tab with another one. Drag the divider to resize them. You can visit a third tab and come back to the same split.

**Keep work and weekend tabs apart.** Click **Personal** to create another Space. Give it a color, add your own background and decide whether to keep its history. Regular Spaces share logins and bookmarks.

**Read on the train.** Save an article in Reader before you head out. If the page won’t load later, choose **Open saved copy**. Your highlights, notes and reading position come with it.

**Tidy up a busy page.** Ad blocking is on from the start. Click the shield to see what it blocked, make an exception or hide a page element yourself.

## Before you switch

This is an early Windows release. The installer is unsigned, so Windows may show a warning. The browser and its password vault haven’t had an independent security review. Keep sensitive logins in a password manager you trust and use test accounts here.

Both downloads use the same Windows profile. Uninstalling Elysium leaves that profile in place.

[Privacy and storage](SECURITY.md) · [Release notes](docs/releases/0.32.0.md)

## Run from source

On Windows with Node.js 24 and pnpm 11, run these commands from the project folder.

```powershell
pnpm install --frozen-lockfile
pnpm start
```

Run `pnpm typecheck`, `pnpm test` and `pnpm smoke` to check a change. The desktop tests run on separate Windows desktops with temporary profiles.
