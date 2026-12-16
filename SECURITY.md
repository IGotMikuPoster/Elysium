# Security and data storage

**Use test accounts and disposable passwords for now.** Elysium hasn’t had an independent security review. Keep your everyday passwords somewhere you trust.

[Your profile](#your-windows-profile) · [Private browsing](#spaces-session-restore-and-private) · [Clearing data](#clearing-browsing-data) · [Passwords](#local-vault) · [Site permissions](#site-access) · [History](#history-and-recently-closed-tabs) · [Downloads](#downloads)

## Default browser and updates

The installer registers Elysium for web links under your Windows account. You decide which links to open with it in [Windows Settings](https://learn.microsoft.com/en-us/windows/apps/develop/launch/launch-default-apps-settings). Elysium accepts HTTP and HTTPS addresses from other apps. It opens them in your last regular Space. If you were in Private, that session stays open in the background.

The installed app checks GitHub for a new version shortly after startup and every six hours while running. Turn off **Check automatically** in Settings if you’d rather check yourself. Automatic checks wait while you’re in Private. The ZIP only checks when you ask.

GitHub receives a request for the same public update file for everyone. That request includes your IP address. Elysium sends no browsing history, page addresses, site cookies or account details with it.

Elysium checks the publisher’s signature on the update information. When you choose **Install and restart**, it downloads the installer from the project’s GitHub release and checks the file against the signed information before running it. It skips older versions. This check is separate from Windows code signing. The Windows installer is unsigned, so you may see a warning on first install.

Finish your downloads, save any drafts and end Private before restarting. Installers are staged under `updates` in your profile and cleaned up the next time the installed browser starts.

## Your Windows profile

Your profile usually lives in `%APPDATA%\Elysium`. The installer and the ZIP use the same profile. Uninstalling the app leaves it in place.

| File or folder | What's in it | Protection |
| --- | --- | --- |
| `preferences.json` | Bookmarks, notes, shortcuts, site rules, search engines, automatic update checks and layout settings | Plain text |
| `spaces.json` | Space names, icons, themes, colors, sleep timers and startup settings | Plain text |
| `history-<space>.bin` | Visits in a Space where you chose to keep history | Windows account |
| `tabs.session` | Tabs to reopen at startup, if enabled | Windows account |
| `saved-sessions/*.session` | Named sets of tabs you saved yourself | Windows account |
| `reading/*.article` | Saved articles, highlights, notes and reading progress | Windows account |
| `wallpapers/<space>.bin` | A copy of the picture you chose for a Space | Windows account |
| `logins.vault` | Websites, usernames and passwords | Master passphrase and Windows account |

Windows account protection uses [Electron's safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage#asynchronous-api). Other software running under your Windows account may be able to read those files. Only the password vault has its own passphrase.

### Other local data

Chromium also keeps regular cookies, site storage and cached files on disk, even with history set to **Session only**. A full web address can include a search, a private invitation or a link that grants access to a document. Check addresses before saving or sharing them.

## Spaces, session restore and Private

**Regular Spaces share sign-ins.** If you sign in to a website in one Space, you may already be signed in when you open it in another. Tabs can keep running after you switch Spaces or collapse a group.

**Private** starts a [separate session in memory](https://www.electronjs.org/docs/latest/api/session#sessionfrompartitionpartition-options) with caching disabled. Private tabs share cookies with each other. Opening Private locks the vault. You can't use the vault, saved sessions, regular bookmarks, offline articles or saved backgrounds there.

Private copies some settings, including your toolbar, shortcuts, default zoom and website icon preference. You may still see your usual start page shortcuts. Private starts with ad blocking on and empty lists for site rules, exceptions, custom themes, custom search engines and bookmarks. Changes to these private settings are temporary. Editing a regular Space or changing **Restore tabs on startup** still affects your regular profile.

**Switching Spaces leaves Private open.** Choose **End Private** or close the last private tab to finish. Elysium closes those tabs, cancels remaining downloads, discards the session and asks Chromium to clear site data and close connections. Downloaded files, exports, clipboard history and print jobs can outlast the session. Windows may keep other traces. Websites, network operators and monitoring software can still see activity.

### Startup tabs

**Restore tabs on startup** is off by default. When you turn it on, Elysium saves regular tabs' full addresses, order, groups, pins, mute settings, active tabs, split layouts and canvas positions and links. Forms, page contents, closed tabs and Back and Forward lists stay out of this file. Restoring a tab can contact its site again.

A crash can lose recent changes. If Elysium can't open the file, it pauses restore to avoid overwriting it. Restart to try again, or turn off restore to delete that file. [Named sessions](#saved-sessions) stay available either way.

## Clearing browsing data

From a regular Space, choose **Menu → Clear browsing data**. Wait for downloads to finish and save any drafts first.

- **Elysium closes** open tabs in every Space and clears cookies, site storage, cache, startup tabs, download records and browsing history. This signs you out of sites, ends Private and resets all Spaces to **Session only**.
- **You keep** your vault, bookmarks, named sessions, offline articles, backgrounds, preferences, site rules and any files you downloaded or exported.

To remove a saved item, open the library where you saved it. For example, use **Clear all sessions** in Saved sessions or **Remove** in Reading list. Deleting a file can't erase backups or copies someone already made.

## Local vault

The vault needs both your Windows profile and your master passphrase. If Windows protection is unavailable, the vault stays disabled. There's no passphrase recovery, export, sync or account migration. Never enter your vault passphrase on a website.

- The vault locks when you close it, leave the browser window, enter Private, lock the screen, suspend Windows or go five minutes without using the vault. A revealed password disappears after 15 seconds. The vault never copies a password automatically.
- **Fill** sends the selected login only when you ask. Elysium checks the exact HTTPS origin, including the port, twice. The main page must have one visible password field in a form that posts to the same origin. Check the address first. The site can read the credentials as soon as they're filled, before you submit the form.
- In split view the vault follows the active pane. Opening it hides both pages, but the sites can still run.

<details>
<summary>How the vault protects a saved login</summary>

Elysium derives a 32-byte key from the passphrase using scrypt with a random 16-byte salt, N = 131072, r = 8 and p = 1. Each save uses AES-256-GCM with a fresh 12-byte nonce and a 16-byte authentication tag. Windows protects the encrypted record again. Elysium flushes the temporary file before replacing the old one. The passphrase stays out of the file.

Locking clears the derived key buffer. Copies in JavaScript strings and process memory can remain. An unlocked vault, compromised browser or compromised operating system can expose your logins.

</details>

## Site access

Web pages run in a sandbox, separate from the browser controls, with no Node.js access. Elysium checks which frame sent each privileged request. Web addresses must use HTTP or HTTPS. Certificate checks stay on, even if you turn off ad blocking.

Elysium denies permission requests for the camera, microphone, location, notifications, keyboard lock and pointer lock. Some sites and sign-in flows won't work. The focused tab can [enter full screen](https://www.electronjs.org/docs/latest/api/session#sessetpermissionrequesthandlerhandler) after you interact with it. Elysium doesn't remember that permission.

The [full screen notice](https://www.electronjs.org/docs/latest/api/web-contents#event-enter-html-full-screen) shows the address of the frame that asked, which might be an embedded video player. Sites can imitate browser controls. Press **Esc** to leave full screen or **Ctrl + L** to see the main page's address.

### Link preview and site data

Hovering over a link shows [the destination Chromium reports](https://www.electronjs.org/docs/latest/api/web-contents#event-update-target-url). Elysium leaves out query strings and fragments and may shorten long links. The hint makes no request of its own.

**Opening a preview visits the site.** It runs scripts in a [separate view](https://www.electronjs.org/docs/latest/api/web-contents-view) with the current Space's cookies, filters and settings. Closing it can't undo an account change, a server request or a clipboard copy. Previews start muted and block pop-ups, downloads and full screen.

Switching tabs or Spaces, navigating the source page or closing the preview discards unsaved edits there. Discarded previews stay out of history and session saves. Keeping a preview as a tab adds its current address to regular history. Earlier pages remain in the tab's Back list and can show up in Recently closed or in history if you revisit them.

### Site controls

Regular Spaces share site settings, even if you never save history. Rules match an exact hostname across HTTP, HTTPS and all ports. For example, `example.com` and `www.example.com` have separate rules. **Reset site** removes that host's preferences and ad blocker exception. [Hidden elements](#hidden-page-elements) have their own list.

[Temporary zoom](https://www.electronjs.org/docs/latest/api/web-contents#contentssetzoommodemode) and temporary unmuting end when the tab changes host or closes. **Reduce motion** adds a [stylesheet](https://www.electronjs.org/docs/latest/api/web-contents#contentsinsertcsscss-options) when the main document is ready. Some movement can happen before then. Videos, embedded frames, scripts and animated images can still move or flash.

### Site icons

**Customize → Load icons from websites** is on by default. Elysium looks for embedded images and icons from the page's exact origin. There's no external icon service. [Icon requests](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit) omit cookies and referrers, skip the cache and reject redirects, but the site can still identify a visit using the icon address itself.

Automatic icons stay in memory while the page is open and awake. Previews only qualify when kept as tabs. Turning off icon loading clears these icons and stops Elysium's lookups. The site can still make its own requests.

A custom icon skips the lookup and saves the hostname, color and symbol in plain text. Choose **Site icon → Use default icon** to remove it. Always check the address before signing in. A site can choose any image.

### Hidden page elements

**Hide element** saves the hostname and a short CSS selector in plain text. Site authors sometimes put personal identifiers in element names. Review the selector before saving. A rule changes what's visible across that host's pages. It doesn't stop requests or erase the hidden content.

Page changes can cause the wrong item to disappear. Pause a rule or open **Shield → Hidden elements** to remove it. One previous list stays in memory for Undo until the next change, undo or restart. Private discards both lists when it ends.

## History and recently closed tabs

By default, each regular Space keeps its timeline in memory until you quit. **Keep history** lets you save 7, 30 or 90 calendar days, including today. It also saves visits already in that time range. Elysium records page titles, full addresses, the last visit time and daily counts. Each Space holds up to 2,000 entries or two million characters. Expired records may stay on disk until Elysium runs again.

If the history file won't open, Elysium leaves it alone and keeps new visits in memory. Restart to retry, or discard the unreadable file in History.

- **Recently closed** keeps up to 20 tabs per Space in memory. Forgetting a closed tab leaves its history intact. Removing a visit leaves the closed tab intact.
- **Clear history** clears both lists for the current Space and keeps your retention setting. **Session only** clears both lists and removes the saved history file. Merging a Space discards its history.
- **Tab history** shows up to 100 [Back and Forward entries](https://www.electronjs.org/docs/latest/api/navigation-history) from the current tab. Clearing browsing history for a Space leaves these open tabs and their navigation lists alone. Copies made by branching, duplicating or reopening a tab can keep up to 50 titles and addresses in memory. The selected page loads again without the old form values.
- **Private** keeps its timeline empty. You can still go back in an open tab or press **Ctrl + Shift + T** to reopen a closed tab before ending Private.

### Saved sessions

**Ctrl + Shift + O** opens the library shared by regular Spaces. Each named session saves the time, Space details, page titles, full addresses and tab layout. Private tabs, form contents, cookies, navigation history, scroll positions and page contents stay out of the copy. Previewing a session reads local data. Restoring tabs can contact sites, use current sign-ins and record new visits.

You can save 50 sessions with up to 200 tabs each, 8 MiB per file and 32 MiB total. Saving needs Windows account protection and a profile folder that supports hard links. Removing a Space leaves saved sessions intact. Unreadable records still count toward the limit. **Clear all sessions** removes them too.

### Tab switcher

The switcher uses existing titles, hostnames, icons and group names. It doesn't capture screenshots or request pages. Each Space's recent order stays in memory and resets when you quit, even with startup restore on. Private has its own list.

The sidebar, canvas and command palette also use local data. The command palette can search tabs from other regular Spaces. It keeps Private separate and skips the vault. Recording a shortcut saves the assigned key combination only. Once you release a combination, a website may handle it.

### Memory saver

Automatic sleep starts off. Each regular Space can save its own timer. **Keep awake** for a site persists across restarts. A single tab's setting lasts only for that tab. The memory estimate covers all Elysium processes, including Private. Closing the panel discards the total.

Save drafts before putting tabs to sleep. Elysium detects some edits without collecting the text and [asks sites whether they need to stay open](https://www.electronjs.org/docs/latest/api/web-contents#contentscloseopts). It can miss changes in editors and embedded frames.

A sleeping tab keeps its scroll position and a short [navigation list](https://www.electronjs.org/docs/latest/api/navigation-history#navigationhistoryrestoreoptions) of up to 50 addresses and titles in memory. Elysium leaves out Chromium's [saved page state](https://www.electronjs.org/docs/latest/api/structures/navigation-entry). Waking the tab reloads the address. Cookies remain, but drafts and app state can disappear.

### Tab cleanup

Two tabs with the same address can have different drafts. Cleanup compares full addresses locally in the current Space and uses the same checks as Memory saver. A page that asks to stay open stays in the tab strip. Leaving the panel midway can leave tabs asleep.

Undo keeps one batch per Space in memory, up to 100 tabs with their layout, addresses, navigation lists and scroll positions. It brings tabs back asleep and restores the previous Recently closed list. It can't recover form contents. A new cleanup, a change to the tab layout, forgetting a closed tab, clearing the Space's history or quitting can discard Undo. Ending Private drops its batch.

### Media controls

The panel reads player labels, playback details, titles and hosts from loaded tabs across regular Spaces, or from Private alone. It doesn't fetch artwork or media to build the list. Playing or seeking can contact the site. Closing the panel discards the list.

**Pause all** only affects listed players. Embedded frames and some custom players can keep playing. Mute the tab to silence the whole page.

## Filtering and local search

The ad blocker uses [bundled filter lists](filters/README.md) to check requests locally and hide page elements. It doesn't send browsing details to a filter service or run filter scripts. The lists can miss ads or break pages. Exceptions save the hostname in plain text. Blocked host counts stay in memory.

Typing in the address bar or new tab search box uses local suggestions. Conversions and arithmetic also run locally. **Submitting a search sends the words to the chosen provider.** The same applies when you search selected text. The resulting address can appear in history, bookmarks and saved tabs.

**Copy clean link** removes common tracking parameters like `utm_*`, `gclid` and `fbclid`. Private details can remain, and removing parameters can break links. Use ordinary Paste to check an address before opening it.

### Search engines

Regular Spaces share one default and up to 24 custom engines. Names, shortcuts and address templates are plain text. **Use current search** removes the original query values and fragment, but the path can still contain personal details. Previewing a template stays local. Check its destination before saving. A site can redirect a submitted search or receive existing cookies.

An unknown `!` shortcut won't send the search to another provider. Private inherits a built-in default. If your regular default is custom, Private starts with Google.

### Find across tabs

**Ctrl + Shift + F** searches loaded pages in the current Space without waking tabs or sending the phrase to sites. Results can expose sensitive text to anyone looking at the screen. Elysium skips standard forms, editable areas and embedded frames, but a page can display private details as ordinary text.

A search visits up to 20,000 nodes and 200,000 UTF-16 code units per page, down to 96 levels. Long pages may return partial results. The panel caches up to eight million characters in memory. Refresh, clear the phrase or close the panel to release that cache. Searches leave no separate index or query log on disk. Opening a match can [scroll the page](https://www.electronjs.org/docs/latest/api/web-contents#contentsfindinpagetext-options).

## Reader and offline copies

Reader uses [Mozilla Readability](https://github.com/mozilla/readability) to extract text and links from the main page. The underlying site stays open and can keep making requests. **Save offline** keeps the article text, title, author, links, original address, save time and reading progress. Highlights and notes go in that same protected file.

Regular Spaces share one Reading list. Search runs locally without a separate index on disk. If the live article changes, open the saved copy to see your notes in context. **Copy quote with source** sends the selected text, author if available, title and full original address to the clipboard. It leaves out the note. Other apps and clipboard history can keep copies.

Removing a highlight deletes its note. To delete the whole article and its annotations, open **Reading list**, select the trash icon and choose **Remove**. Elysium reports unreadable files and leaves them on disk.

### Page recovery

If a regular page fails to load, Elysium looks for an offline copy with that exact address, including query strings and fragments. The screen can show its title and save date. Private and link previews skip this check.

**Open saved copy** reads the local file without contacting the site. Retrying, opening the original or following a link can make a new request. The full address remains in the address bar and may appear in navigation history.

### New tab backgrounds

Elysium converts your picture to WebP and samples colors locally. The saved copy includes the layout and suggested colors. It leaves out the source path, filename and image metadata. The Windows file picker may remember what you opened. Picture import and saving require Windows account protection.

Deleting the original leaves the background in place. Choose **Remove background** to delete the copy. Merging a Space also removes its picture. A theme you saved from the picture survives removal. Themes contain names and colors, with no scripts or remote images.

## Bookmarks and file transfer

Regular Spaces share bookmarks, folders, favorites and notes in plain text. Saving a group as bookmarks also saves its folder name and full addresses. Removing a favorite leaves the bookmark in your library. Undo keeps the previous change in memory until another edit or restart. Private disables import and export.

**Import** reads a bookmarks HTML file locally without visiting the links. Review the addresses before opening them. **Export** writes the complete library, including your notes and full addresses, as readable HTML. Check the file before sharing it. Passwords, history and saved article text stay out of the export.

### Page capture

Check the whole image before sharing. A full capture can include offscreen account details, pictures and form entries. Elysium uses [page capture](https://www.electronjs.org/docs/latest/api/web-contents#contentscapturepagerect-opts) for the visible area and briefly attaches [Electron's debugger](https://www.electronjs.org/docs/latest/api/debugger) to capture a full page. It doesn't capture your desktop.

Redaction replaces the covered pixels with solid black in the exported image. Inspect the edges at 100% zoom. The original remains in memory for Undo while the editor is open. **Copy image** puts the edited PNG on the [system clipboard](https://www.electronjs.org/docs/latest/api/clipboard). **Save PNG** writes a regular file outside the vault.

### Printing and PDF export

A site can change its layout or load extra content [when Chromium prepares a PDF](https://www.electronjs.org/docs/latest/api/structures/print-to-pdf-options). Check the preview for form data and personal details. [Mozilla PDF.js](https://mozilla.github.io/pdf.js/) renders the preview locally in a sandbox. Closing the panel discards it.

**Save PDF** writes the previewed document. A crash during a PDF or PNG save can leave a temporary copy in the destination folder. **Print** opens the [system print dialog](https://www.electronjs.org/docs/latest/api/web-contents#contentsprintoptions-callback) for the live page. Windows, printers and print services may keep records or copies.

### Downloads

The active site can start a download while the browser is focused and its panels are closed. You can also [save a link or media file](https://www.electronjs.org/docs/latest/api/web-contents#contentsdownloadurlurl-options) from the context menu. You choose where it goes. Elysium doesn't open completed downloads automatically.

Regular Spaces share a download list in memory. Private has its own. Removing a record leaves the actual file on disk. **Show in folder** selects [the current file at the saved path](https://www.electronjs.org/docs/latest/api/shell#shellshowiteminfolderfullpath), even if something else has replaced the original.

## References

[Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security) · [Windows storage protection](https://www.electronjs.org/docs/latest/api/safe-storage) · [OWASP guidance on scrypt](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) · [Electron archive integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity)

The packaged app checks its code archive for changes. That check can't confirm who published the app.
