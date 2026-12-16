# Elysium

Elysium is a Windows browser for people who open a lot of tabs. You can spread them out on a canvas, follow a trail of links back to where you started, or put two pages side by side.

**[Download for Windows x64](https://github.com/IGotMikuPoster/Elysium/releases/download/v0.33.0/Elysium-0.33.0-Setup-x64.exe)** · [Get the ZIP](https://github.com/IGotMikuPoster/Elysium/releases/download/v0.33.0/Elysium-0.33.0-Windows-x64.zip) · [What’s new](https://github.com/IGotMikuPoster/Elysium/releases/latest)

![Elysium with grouped tabs and shortcuts on the new tab page](docs/icon-tabs.png)

## Open links in Elysium

Run the installer, then open Elysium from the Start menu. If you already have 0.32.0, close it and run the new installer once. Your profile stays in place.

1. Press **Alt + F** and choose **Settings**.
2. Beside **Default browser**, click **Make default**.
3. Choose **Elysium** in Windows Settings. If Windows lists link types separately, choose it for both **HTTP** and **HTTPS**.

When you come back, Settings shows which links Elysium opens. Links from other apps open in your last regular Space, even if you’re browsing in Private.

**Future updates** appear in the browser. Choose **Install and restart** when you’re ready, or **Later** to keep browsing. You can also check for updates in Settings. To reopen your tabs after a restart, turn on **Restore tabs on startup** in Spaces first.

Want to try it without installing? Extract the ZIP and open `Elysium.exe`. The ZIP shares your Windows profile with the installed browser. It skips Windows registration and automatic updates.

## A few things to try

Press **Ctrl + Space** after opening a few links in new tabs. The canvas draws a line back to the tab each link came from. Drag the cards around, zoom out, or pick a tab to jump back in.

![The tab canvas with lines connecting related pages](docs/canvas.png)

- **Compare two pages.** Press **Ctrl + Shift + S** to pair your tab with another one. Visit a third tab and come back to the same split.
- **Keep work and weekend tabs apart.** Click **Personal** to create another Space. Give it a color, add your own background and decide whether to keep its history. Regular Spaces share site logins and bookmarks.
- **Read on the train.** Save an article in Reader before you head out. If the page won’t load later, choose **Open saved copy** to pick up where you left off, with your highlights and notes.
- **Tidy up a busy page.** Ad blocking starts out on. Click the shield to see what it blocked, make an exception or hide something yourself.

Can’t find a tool? Press **Ctrl + K** and type its name.

## A note on passwords

Windows may warn you about the unsigned installer. Elysium is still young, and the browser and its password vault haven’t had an independent security review. Use test accounts for now and keep your everyday passwords somewhere you trust.

[Keyboard shortcuts](docs/shortcuts.md) · [Privacy and storage](SECURITY.md) · [Build and test Elysium](docs/development.md)
