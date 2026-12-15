# Security and data storage

Elysium is an early desktop browser. It has not been independently reviewed. Test with disposable accounts and do not rely on this build for sensitive browsing or as the only copy of a password.

## Local vault

- On Windows, `logins.vault` stores an authenticated AES-256-GCM envelope protected again by Electron’s asynchronous safeStorage API. If Windows protection is unavailable, the vault is disabled.
- The master passphrase is used with scrypt, a random 16-byte salt, N = 131072, r = 8 and p = 1 to derive a 32-byte key. Each save uses a fresh 12-byte nonce and a 16-byte authentication tag. The inner encrypted data includes websites, usernames and passwords. The master passphrase is never written to the vault.
- A temporary encrypted file is flushed before replacement. The main process retains a derived key while unlocked. Locking wipes that key buffer. JavaScript strings and copies in process memory cannot be reliably erased.
- Closing the vault, losing window focus, suspending Windows, locking the screen or going five minutes without a vault action locks it. A revealed password is hidden again after 15 seconds. The vault never writes to the clipboard automatically.
- The vault has no recovery, export, sync or account migration. Keep your passphrase and Windows profile safe. There is no protection against a compromised operating system, malicious software running as you, a compromised browser process, or someone using an unlocked vault.

## Site access

Remote pages have no browser-control bridge or Node.js integration. The shell checks the sending frame on privileged IPC. Browser tabs use a separate persistent partition with sandboxing, context isolation and normal certificate checks. New top-level addresses must use HTTP or HTTPS. Site permission requests are denied. Some websites, sign-in windows and downloads may not work.

Only a user-initiated fill sends the chosen login to the site. Elysium checks the complete HTTPS origin, including the port, in the main process and again in a top-level isolated preload. Filling requires a single visible password input in a same-origin POST form. The site receives the values and can read them before submission. Verify the destination every time. Never enter your vault passphrase into a website.

In split view, the toolbar and password vault follow the active pane. Opening a vault or a full panel detaches both page views from the visible interface. The site in the other pane keeps running. Both panes use the same persistent site partition.

## Filtering and local search

Elysium uses bundled network and cosmetic rules. It matches requests in the browser process, without uploading browsing details to a filter service. It applies ordinary hiding CSS in the main document and does not execute filter scriptlets. The main-frame URL restriction stays in effect with filtering disabled.

The ad blocker stores per-site exceptions by exact hostname in preferences. Blocked hostname counts are kept in memory for the current page. Clearing the history list resets the counters. To delete site exceptions, remove them in the shield panel. Filters are a dated snapshot and may miss ads or break pages.

The tab canvas uses titles, addresses and parent relationships. The command palette searches local browser data and excludes vault contents. Neither feature sends queries to a search engine. Switching to a tab or navigating to a result can cause normal site requests.

## Other local data

- The app profile is under Electron’s user data directory, normally `%APPDATA%\Elysium`. Preferences, shortcuts and bookmarks are ordinary JSON outside the vault. Bookmarking a URL also saves its query string.
- The history list and recently closed tabs are held in memory. Chromium stores site data, cookies and caches on disk. A session history list is not a private browsing mode.
- **Menu → Clear browsing data** closes tabs and clears the site partition and session lists after confirmation. It leaves bookmarks, preferences, the password vault and downloaded files intact.
- The packaged executable uses an ASAR integrity hash. Archive integrity checks cannot establish the identity of the publisher. There is no code signing or automatic update service. Keep Electron and the build dependencies current.

## References

The implementation follows [Electron’s security guidance](https://www.electronjs.org/docs/latest/tutorial/security) and uses [safeStorage on Windows](https://www.electronjs.org/docs/latest/api/safe-storage). The key derivation parameters follow [OWASP’s scrypt guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt). Packaging uses [Electron ASAR integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity).
