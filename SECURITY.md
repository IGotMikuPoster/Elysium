# Security and data storage

Elysium is an early desktop browser. It has not been independently reviewed. Test with disposable accounts and do not rely on this build for sensitive browsing or as the only copy of a password.

## Local vault

- On Windows, `logins.vault` stores an authenticated AES-256-GCM envelope protected again by Electron’s asynchronous safeStorage API. If Windows protection is unavailable, the vault is disabled.
- The master passphrase is used with scrypt, a random 16-byte salt, N = 131072, r = 8 and p = 1 to derive a 32-byte key. Each save uses a fresh 12-byte nonce and a 16-byte authentication tag. The inner encrypted data includes websites, usernames and passwords. The master passphrase is never written to the vault.
- A temporary encrypted file is flushed before replacement. The main process retains a derived key while unlocked. Locking wipes that key buffer. JavaScript strings and copies in process memory cannot be reliably erased.
- Closing the vault, losing window focus, suspending Windows, locking the screen or going five minutes without a vault action locks it. A revealed password is hidden again after 15 seconds. The vault never writes to the clipboard automatically.
- The vault has no recovery, export, sync or account migration. Keep your passphrase and Windows profile safe. There is no protection against a compromised operating system, malicious software running as you, a compromised browser process, or someone using an unlocked vault.

## Site access

Remote pages have no browser-control bridge or Node.js integration. The shell checks the sending frame on privileged IPC. Regular tabs use a separate persistent partition with sandboxing, context isolation and normal certificate checks. New top-level addresses must use HTTP or HTTPS. Elysium denies site permission requests except for user-initiated full screen. Some websites, sign-in windows and downloads may not work.

**Full screen.** Elysium uses [Electron’s permission handlers](https://www.electronjs.org/docs/latest/api/session#sessetpermissionrequesthandlerhandler) to allow `fullscreen` for the focused web tab while its window is active. Chromium checks for user activation. The browser denies `automatic-fullscreen`, keyboard lock and pointer lock. No grant is saved. Camera, microphone, location and notifications remain disabled.

The main process handles [page full screen events](https://www.electronjs.org/docs/latest/api/web-contents#event-enter-html-full-screen). The temporary browser strip shows the requesting frame’s origin, including its scheme and any non-default port. An embedded player may have a different origin from its host page. Pages still control their own pixels and can imitate browser controls. Use **Esc** to leave full screen or **Ctrl + L** to verify the top-level address before entering sensitive information.

Only a user-initiated fill sends the chosen login to the site. Elysium checks the complete HTTPS origin, including the port, in the main process and again in a top-level isolated preload. Filling requires a single visible password input in a same-origin POST form. The site receives the values and can read them before submission. Verify the destination every time. Never enter your vault passphrase into a website.

In split view, the toolbar and password vault follow the active pane. Opening a vault or a full panel hides both page views. Page capture briefly keeps the active page attached outside the visible window while rendering. The site in the other pane keeps running. Both panes use the site partition for their Space.

## Link preview and site data

Elysium reads the [link destination reported by Chromium](https://www.electronjs.org/docs/latest/api/web-contents#event-update-target-url) on hover or keyboard focus. The hint omits query strings and fragments and may shorten long destinations. Showing it does not initiate a request. Sites can still load resources on their own or redirect you after opening a link.

Opening a preview loads the destination in a separate [WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view) using this Space’s site partition, ad blocker and site settings. The page runs scripts, can read its own cookies and can make changes on the server. Closing a preview leaves those changes, site data and anything copied to the clipboard in place. Check the preview address before interacting with the site. Private uses its separate temporary partition.

A preview starts muted. Elysium blocks pop-ups, downloads and full screen in the preview. The original page remains open behind it. Closing the preview, switching tabs or Spaces, or navigating the source page discards the preview and any unsaved edits there. It stays out of the Space’s timeline, Recently closed, startup restore and named sessions until kept.

Keeping a preview moves its live page into a linked tab. In a regular Space, only the address shown when you keep it joins the History timeline at that point. The new tab retains its earlier Back and Forward entries. Going back can add those visits to History, and closing the kept tab can put those addresses in [Recently closed](#history-and-recently-closed-tabs).

## Site controls

Regular Spaces share a default zoom and site preferences in `preferences.json`. This file stores configured hostnames in plain text, including ad blocker exceptions, even with session-only history. Opening the panel alone creates no entry. The site list omits paths, ports, queries and fragments. **Reset site** removes the selected hostname’s settings and exception. Clearing browsing data leaves these preferences in place.

Site rules match the top-level hostname across HTTP and HTTPS and all ports. They leave subdomains separate. These preferences grant no site permissions and do not change the vault’s exact HTTPS origin check. Private starts with the regular default zoom, an empty rule list and no ad blocker exceptions. Its changes stay in memory until Private ends.

Temporary zoom uses [isolated tab zoom](https://www.electronjs.org/docs/latest/api/web-contents#contentssetzoommodemode). Temporary zoom and unmuting a site in one tab end when the tab changes hostname or closes. Elysium applies **Reduce motion** with a fixed [user stylesheet](https://www.electronjs.org/docs/latest/api/web-contents#contentsinsertcsscss-options) when the main document is ready. Some animation can occur before it takes effect. Scripts, frames, videos and animated images can still produce movement and flashes.

## Site icons

**Load icons from websites** starts on. Elysium looks for icon links declared by the top-level page. It accepts embedded images or files from that page’s exact HTTP or HTTPS origin, including the port. It skips icons hosted on other origins and makes no lookup at an external icon service. A link preview becomes eligible only when you keep it as a tab.

An icon request can tell a site that you visited the page. A site may include identifying information in the icon address. Elysium uses [Fetch options](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit) to omit credentials and referrers, avoid the HTTP cache and reject redirects. The site can still make its own requests. Disable **Customize → Load icons from websites** to stop Elysium’s icon lookups. Private starts with a copy of that switch.

The page’s sandbox decodes eligible images up to 256 KiB. It skips images with a reported width or height over 1,024 pixels and tries up to 12 candidates per document. The browser receives a still 32 × 32 pixel frame and builds a new PNG for its interface. A live tab can supply that image to matching links in the current Space. Elysium discards the frame when the document is replaced, its tab closes or goes to sleep, or icon loading is disabled. A site chooses its own image. Always check the address before entering sensitive information.

**Custom site icons** take precedence over automatic icons and skip the lookup for that hostname. The hostname, color, symbol and single letter or digit are ordinary site preferences in `preferences.json`. Use **Site icon → Use default icon** to remove a choice without losing other site settings. Private has its own temporary choices.

## Spaces, session restore and Private

Regular Spaces share one persistent site partition. Signing in to a website in one regular Space can sign you in elsewhere. Already loaded tabs can keep running in the background. The active regular Space, names, icons, themes, automatic sleep timers and restore preference are stored in plain JSON in `spaces.json`. Keep sensitive details out of Space names and theme names.

Custom themes contain a local ID, a name and three six-digit hex colors. The browser saves these with Space assignments in `spaces.json`. The picker and preview run locally. Themes cannot include scripts, remote images or arbitrary CSS. A missing palette falls back to Amethyst so its Space can still open. Private starts with an empty theme library in memory and discards it when Private ends.

**Restore tabs on startup** is off by default. When enabled, Elysium uses [Windows account protection through safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) for `tabs.session`. This file has no separate master passphrase. Other software running as the same Windows user may be able to read it. Full tab URLs can contain search terms, private links, query strings or fragments. The file also records regular tab IDs, order, parent links, active tabs, pins, mute flags, canvas positions, split layouts and tab group names, colors, membership and collapsed state. Elysium excludes form contents, page snapshots, closed tabs and browsing history from this file. Restoring a page makes a new request to its site.

Writes are batched while the browser is running and flushed on normal close. Recent changes can be lost on a crash. If the file cannot be opened, restore pauses to preserve the saved session. Restart to retry, or turn the setting off to delete the file. File deletion cannot guarantee secure erasure of backups or other copies.

Private uses a fresh [in-memory Electron session](https://www.electronjs.org/docs/latest/api/session#sessionfrompartitionpartition-options) with caching disabled. Private tabs share site data with one another. The vault is locked on entry and unavailable while Private is active. The private history list stays empty. Closed pages can be reopened within the current private session. Private bookmarks, site exceptions, download records and changes to browser preferences are temporary. Editing regular Spaces and the restore switch still changes the regular profile.

Switching away keeps the private session alive. **End Private** closes its tabs, cancels remaining downloads, discards the session and requests cleanup of site data and connections. Closing its last tab also ends it. Saved files remain, and the operating system may retain traces of activity. Private does not hide traffic from websites, networks or monitoring software.

Regular Spaces share tab layout, sidebar position, width and compact mode in plain text in `preferences.json`. Private uses a temporary copy. Sidebar searches run locally on tabs in the current Space. Elysium does not save the filter text. The address match uses the hostname and path and leaves out query strings and fragments. Page titles may still contain search terms or other sensitive information.

The toolbar layout in `preferences.json` is an ordered list of built-in tool IDs. Searches in the editor stay in memory. Private copies the layout when the session starts, substitutes Private options for Passwords and omits Saved sessions, Reading list and New tab background. Edits and menu pins in Private last until you end that session.

Keyboard shortcuts apply inside Elysium. The editor reads a new combination while its recording dialog is open. Applying changes saves the modified tool IDs and their assigned shortcuts in plain text in `preferences.json`. An empty assignment disables the shortcut. Elysium does not save the editor’s search text or a history of keys you pressed. A website can handle a combination once you release it. Private uses a temporary copy, and assigning a shortcut cannot make a regular-only tool available in Private.

Group names and tab membership stay in memory unless you enable startup restore or explicitly save a session. **Group by site** compares the hostnames of open tabs locally. Collapsing a group hides the tabs from the strip and allows loaded sites to keep running. Saving a group to bookmarks creates an ordinary bookmark folder in the current library. In a regular Space this saves the folder name and links in plain text, even if session restore is off.

## New tab backgrounds

A picture is optional for each regular Space. The system file picker supplies the path to the main process. The interface decodes a bounded still PNG, JPEG or WebP and re-encodes the pixels as a WebP of up to 6 MiB and 3,840 pixels per side. Elysium samples colors locally. The saved record excludes the source path, filename and image metadata. The system file picker can have its own recent file history.

**Save background** writes the converted picture, layout, suggested colors and Space ID to `wallpapers/<space>.bin` in the profile. It uses [Windows account protection through safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage#asynchronous-api) independently of the password vault. There is no separate passphrase. Other software running as the same Windows user may be able to read it. If protection is unavailable, the browser disables picture import and saving.

The browser interface can request the current Space’s picture and the editor’s temporary preview. The image route is confined to the interface session and sends a no-store directive. Decoded pixels can remain in process memory. Switching Spaces or closing the editor discards pending edits. Private has no picture controls or saved background. Startup restore and named sessions exclude pictures.

**Remove background** deletes the saved copy for this Space. Merging a Space removes its background. Clearing browsing data leaves backgrounds in place. A color theme you explicitly create and save from a picture follows the ordinary plain-text theme storage rules and survives picture removal.

## Saved sessions

**Ctrl + Shift + O** opens a library shared by regular Spaces. Saving is explicit and independent of startup restore. Each named snapshot gets a randomly named `.session` file in the profile’s `saved-sessions` folder. Elysium uses [Electron’s asynchronous safeStorage API on Windows](https://www.electronjs.org/docs/latest/api/safe-storage#asynchronous-api). Other software running as your Windows user may be able to read these copies. There is no separate master passphrase. If Windows protection is unavailable, the library stays disabled.

The protected record includes the session name and time, source Space ID, name, icon and theme reference, web page titles, full URLs and tab layout. Addresses can contain search terms, private links and fragments. The record excludes Private tabs, form contents, cookies, navigation history, scroll positions and page contents. Opening a preview reads local copies. Restoring a tab can contact its site, use existing sign-ins and record a new visit. The name you give a new Space goes into `spaces.json` in plain text.

The library allows 50 sessions of up to 200 tabs each, 8 MiB per file and 32 MiB in total. Creating new copies uses a temporary protected file and requires hard-link support in the profile folder. Unreadable records are counted and left on disk. **Clear all sessions** deletes named copies, including unreadable entries and recognized temporary files. Removing a Space, disabling startup restore or clearing browsing data leaves named copies intact.

## Media controls

The toolbar uses the browser's playback signal. While Media controls is open, Elysium asks loaded HTTP and HTTPS tabs for audio and video in the main document. The list covers regular Spaces together or Private alone. **This Space** filters the regular list in the browser interface. Opening the panel leaves sleeping tabs asleep.

An isolated preload reports the media type, a short label from the site when present, playback state, time, duration, speed and whether seeking is available. The panel combines these with the tab title, host, Space and tab mute status. Page labels and titles can contain sensitive or misleading text. The panel does not request media files, artwork or the contents of embedded frames. Playing or seeking can cause the site to fetch media or record activity.

The browser checks the selected tab, Space, document and player before applying controls. Reloading a page or replacing a media source invalidates the previous controls. Closing the panel discards its list and filter. The browser keeps no separate media history. Ordinary history, site data and saved sessions can still include the page. Tab mute can persist through session restore.

The panel considers the first 256 audio and video elements per main document and shows up to 12 loaded players per page and 120 overall, prioritizing those playing. A slow or changing page can be skipped. **Pause all** applies only to matching players in the list. Embedded and custom players can still produce sound. Use the tab's mute control to silence the entire page.

## Memory saver

Automatic sleep is off by default. Each regular Space can save its own timer. The Private timer, individual tab **Keep awake** choices, idle times and edit flags stay in memory. Regular **Keep awake** rules set through Site controls persist across restarts. Ending Private discards its settings and sleeping tabs.

The memory estimate includes all Elysium processes, including other Spaces and Private. Only the aggregate total is sent to the browser panel. Measurements are local and are discarded when the panel closes.

The isolated page preload signals an edit on the first input or change event in the main document. The signal contains no field names, values or keystrokes. Keyboard interaction in a subframe also protects the page. These checks can miss changes, including in embedded content and custom editors. Elysium asks Chromium to [respect a site's request to stay open](https://www.electronjs.org/docs/latest/api/web-contents#contentscloseopts). Save important changes and mark sensitive or unfinished sessions **Keep awake**.

When a tab sleeps, Elysium retains scroll coordinates and a limited list of HTTP or HTTPS addresses and titles for [Back and Forward navigation](https://www.electronjs.org/docs/latest/api/navigation-history#navigationhistoryrestoreoptions). Full addresses can contain private information. The list includes the current page and holds up to 50 entries or 65,536 characters. Elysium leaves out Chromium's serialized [page state](https://www.electronjs.org/docs/latest/api/structures/navigation-entry) and does not add the navigation list or scroll position to saved sessions. The current URL can still appear in ordinary history or an enabled startup session.

Waking loads the address again and may contact the site. Web app state, form submissions and unsaved content may be lost. Using Memory saver does not clear cookies or other site data.

## Tab switcher

Each Space keeps the order of recently used open tabs in memory as a list of tab IDs. Highlighting a card leaves this order unchanged. The grid uses existing tab titles, hostnames, icons, group names and status indicators. It takes no screenshots and makes no page requests of its own.

Regular Spaces share the Ctrl + Tab setting in `preferences.json`. Private starts with a copy of that setting and its own empty recent list. Ending Private drops both. Restarting Elysium clears all recent lists, even when session restore is on.

## Tab cleanup

Tab cleanup compares full addresses locally in the current Space. Elysium checks the selected tab identities, addresses, navigation revisions and eligibility again when you confirm. It uses the [Memory saver](#memory-saver) checks before releasing live pages. A page that asks to stay open remains in the tab strip. If you leave the panel during cleanup, some pages may already be asleep. Save your work first. Two tabs with identical addresses may contain different drafts, and Elysium can miss edits.

Each Space can hold one cleanup undo record in memory. It includes up to 100 sleeping tabs with their titles, full addresses, available navigation lists and scroll positions, plus tab order, groups, canvas links and the previous Recently closed list. The last 20 tabs in the batch, taken in tab strip order, have priority in the usual 20-entry Recently closed list. Undo restores the previous list and brings the tabs back asleep. Selecting one can contact the site and use existing cookies. Form contents and live page state are lost.

Another successful cleanup replaces that Space’s undo record. Adding, removing, moving, pinning or regrouping tabs, forgetting a closed tab or clearing the Space’s entire history discards it. Ending Private drops the Private record. The records stay out of saved sessions and disappear when Elysium quits. Closing a tab leaves ordinary visits, bookmarks, downloads and site data in place.

## History and recently closed tabs

**Tab history** reads the active tab’s [navigation entries](https://www.electronjs.org/docs/latest/api/navigation-history) on demand. The panel searches up to 100 nearby HTTP or HTTPS addresses and titles locally, with a combined limit of 262,144 characters. These can include private links, query strings and fragments. The panel closes if the source tab changes or navigates. Private tabs can show their own visits here.

Branching copies the selected visit and available earlier entries. Duplicating or reopening a tab can also copy later entries. Each copy holds up to 50 consecutive addresses and titles or 65,536 characters. Elysium excludes serialized page state, form values and scroll positions from this copy. The selected page loads again and can use existing site data. These lists stay in memory and are excluded from startup restore and named sessions. Regular visits can still appear in saved history.

By default, each regular Space keeps its timeline in memory for the current session. **Keep history** lets you save 7, 30 or 90 local calendar days, including today. Enabling this also saves existing entries within that period. Each Space has room for 2,000 daily entries or two million characters of addresses, titles and identifiers, whichever limit is reached first. Expired entries are pruned on load, on new visits and when a new day is detected while running. An expired file can remain on disk until Elysium next runs.

Each opted-in Space uses a separate `history-<space>.bin` file protected by [Electron’s asynchronous safeStorage API on Windows](https://www.electronjs.org/docs/latest/api/safe-storage). An app running under your Windows account may also be able to read it. This file is independent of the password vault and saved tab session. It includes the retention period, Space and entry identifiers, titles, full URLs, most recent visit times and daily visit counts. URLs can contain search terms and private links. Elysium batches writes and flushes on normal shutdown. If it cannot read a file, it leaves that file alone and records new visits in memory. Restart to retry or explicitly discard the unreadable copy in History.

**Recently closed** keeps up to 20 closed tabs per Space in memory, including their limited Back and Forward lists. Removing a visit leaves the recently closed list alone, and forgetting a closed tab leaves its visits in history. Clearing the whole Space’s history clears both lists. Switching to **Session only** clears both lists and removes the saved file. Merging a Space discards its history. Open pages, their Back and Forward lists, saved tab sessions, bookmarks, downloads and site data remain separate. Restoring a tab can record a new visit. The History panel shows no Private visits or closed tabs. **Ctrl + Shift + T** still works within an active Private session.

## Page recovery

The recovery screen displays the hostname and, when recognized, a short error code. The full address remains in the address bar and may appear in the tab’s navigation history or saved sessions. The browser offers no option to bypass a failed certificate check.

When a failed tab or split pane is visible in a regular Space, Elysium checks its exact URL against the local [Reading list](#reader-and-offline-copies). This can build the in-memory article index from protected files. A match displays the saved title and date. Query strings and fragments are part of the match. Private and link previews skip this lookup.

**Open saved copy** reads the local file and verifies its address again. It makes no request to the original website. Following links, choosing **Open original** or retrying the page can contact websites.

## Reader and offline copies

Reader extracts a text snapshot on request from the active page’s main frame. It builds a separate document without scripts, forms, editable fields, images or embedded frames, then runs [Mozilla Readability](https://github.com/mozilla/readability). The main process validates the result and the source URL. The interface renders typed text blocks and web links. The original page remains open in the background and can continue making requests.

**Save offline** stores the title, author, article text, links, original URL, save time and approximate reading progress in a randomly named `.article` file under the profile’s `reading` folder. This uses the same [Windows account protection](https://www.electronjs.org/docs/latest/api/safe-storage) as session restore. There is no separate master passphrase. Anyone using your Windows account may be able to read these copies. Saved text and URLs can contain personal details. Save only material you want to keep on this device.

**Save article and highlight** saves the same offline copy along with the passage boundaries, color, highlight ID and optional note. Later edits update that protected file. Older articles open with an empty set of highlights. Once annotated, an article requires version 0.20.0 or later. Readers with a different version of the page text cannot edit the saved passages. Open the saved copy to see their original context.

Regular Spaces share one reading list. Highlight searches read saved copies locally, return up to 20 results at a time and leave no separate search index or query log on disk. A matching result can display the quote and note to anyone looking at the screen. Private has no access to the saved notes or their controls.

**Copy quote with source** sends the selected passage, author if available, title and full original URL to the system clipboard. It omits the note. The address can include private query parameters or fragments. Clipboard history and other applications can keep copies after you remove the article.

The reading list works without a network connection. Following links and opening originals can contact websites. Progress writes are batched and flushed on normal close. Reader appearance preferences are stored in the regular preferences file. Private keeps appearance changes temporary and disables reading-list access and offline saves.

Remove an offline copy using the trash icon in **Reading list**, then choose **Remove**. This also removes the article’s highlights and notes. Removing a single highlight deletes its note and keeps the article. Clearing browsing data leaves explicit saves intact. Unreadable files are reported and left on disk. Deleting a copy does not erase backups.

## Bookmarks and file transfer

Regular bookmarks, folders, favorite flags and notes are stored in plain text in `preferences.json`. All regular Spaces share this library. The most recent change can be undone from memory until the next edit or restart. Private starts with an empty library and disables file import and export.

The bookmarks bar uses the same favorite flags and library order as the new tab shortcuts. Adding a favorite saves the full address, including any query string. Removing a favorite leaves its bookmark in the library. Browsing folders, searching and arranging favorites run locally. Opening a link or a folder as a tab group can contact the destination sites. Private inherits the bar visibility setting and discards its changes when Private ends.

**Import** reads a UTF-8 bookmarks HTML file selected in the native file picker. Elysium parses text and link attributes locally without loading it as a website or requesting the linked pages. Review the preview before adding the links. The browser only accepts HTTP and HTTPS addresses without embedded usernames or passwords. Check the destination before opening an unfamiliar bookmark.

**Export** writes the complete library, including titles, folder names, favorite flags, notes and full addresses, as readable HTML. Addresses may contain search terms, private links or personal information. Review the file before sharing it. Password vault entries, browsing history and saved article text are excluded.

## Page capture

Opening Page capture takes a snapshot of the active web page. It can contain private text, form entries, pictures, embedded content and account information. Review the entire image before sharing. Full page can include details beyond the visible area.

Elysium uses [Electron’s page capture API](https://www.electronjs.org/docs/latest/api/web-contents#contentscapturepagerect-opts) for the visible area. Full page briefly attaches [Electron’s debugger](https://www.electronjs.org/docs/latest/api/debugger) to the active tab to measure and capture the document with Chromium. The main process chooses the tab and the two fixed Page commands. No desktop capture permission or remote debugging listener is needed. A site may react to changes in layout while Chromium renders it.

The preview and edit history stay in memory. A new capture replaces the previous preview. The editor closes on navigation, reload or tab change. Elysium applies the crop and replaces each redacted pixel with opaque black in a new bitmap before exporting. The original snapshot stays available for Undo while the editor is open. Cover the entire area around sensitive details and check it at 100% before exporting.

**Copy image** sends the edited PNG to the [system clipboard](https://www.electronjs.org/docs/latest/api/clipboard). Other applications or clipboard history may retain it. **Save PNG** writes an ordinary file outside the vault. The default name uses the local date and time so the page title stays out of the filename. A crash while writing can leave a temporary copy of the edited image in the destination folder. Ending Private or clearing browsing data leaves exports and clipboard contents alone.

## Printing and PDF export

Elysium asks Chromium to [generate a PDF](https://www.electronjs.org/docs/latest/api/structures/print-to-pdf-options) from the active web page. The site can react to printing and load additional resources. Printed content can differ from what appears on screen. Check for private details, form data, links and identifying information before saving or sharing a document.

The preview runs a bundled copy of [Mozilla PDF.js](https://mozilla.github.io/pdf.js/) in a sandboxed frame with an opaque origin. The frame receives PDF bytes locally, renders one page at a time and sends page images to the interface. It has no Elysium control bridge. Closing the panel discards the preview. Elysium does not save print settings or maintain a print history.

**Save PDF** writes the previewed document at the location you choose. Elysium creates a temporary file next to the destination and renames it after writing. A crash can leave a temporary copy. These files are ordinary PDFs outside the vault. Changing the page or tab while the save dialog is open cancels that save.

**Print…** uses the [system print dialog](https://www.electronjs.org/docs/latest/api/web-contents#contentsprintoptions-callback) for the live page. Windows, the printer or a print service can retain records or copies. Ending Private or clearing browsing data does not delete exported files or cancel jobs already sent.

## Downloads

The active page can start a download while the browser is focused and its panels are closed. Right-click saving uses [Electron’s page download API](https://www.electronjs.org/docs/latest/api/web-contents#contentsdownloadurlurl-options) for HTTP or HTTPS links and direct media addresses. The save dialog lets you choose the destination. A filename, extension or icon alone cannot establish what a file contains. Elysium does not open completed files automatically.

Regular Spaces share one in-memory list. Private has a separate list and separate controls. The download panel receives filenames, source hosts, timestamps and transfer statistics. The main process keeps the save paths and native handles. **Show in folder** checks for a file at the recorded path and asks [File Explorer to select it](https://www.electronjs.org/docs/latest/api/shell#shellshowiteminfolderfullpath). If another file replaced the original at that path, Explorer can select the replacement. Removing a record or ending Private leaves completed files on disk.

## Hidden page elements

When you choose **Hide element** in a regular Space, Elysium saves the exact hostname, a short CSS selector and its enabled state in plain text in `preferences.json`. Rules can include page-defined IDs and class names, which may contain personal identifiers. The picker does not save page text, URL paths or form values. Review the selector in the toolbar before saving.

All regular Spaces share these rules. Clearing site data or removing a site exception leaves them in place. Use **shield → Hidden elements** to remove individual rules or all rules for a site. Undo keeps one previous list in memory until the next change, undo or restart. Private starts with an empty list and discards both rules and undo history when Private ends.

A rule hides matching elements in the top-level document across pages on the same hostname, including other ports and both HTTP and HTTPS. It does not stop requests, erase content or prevent a site from detecting layout changes. The picker can select an embedded frame as a whole. It cannot pick individual elements inside that frame or a shadow tree.

Elysium checks that the selection still identifies the same element before saving. It skips common editing controls and avoids hiding containers with password fields in the main document. Site redesigns and different layouts on the same host can still cause rules to hide something unintended. Pause the rule or disable blocking for that site to restore the page.

## Filtering and local search

Elysium uses bundled network and cosmetic rules. It matches requests in the browser process, without uploading browsing details to a filter service. It applies ordinary hiding CSS in the main document and does not execute filter scriptlets. The main-frame URL restriction stays in effect with filtering disabled.

The ad blocker stores per-site exceptions by exact hostname in preferences. Blocked hostname counts are kept in memory for the current page. Clearing the history list resets the counters. Remove individual exceptions from the shield panel or Site controls. Filters are a dated snapshot and may miss ads or break pages.

The tab canvas uses titles, addresses, group labels and parent relationships. The command palette can search tabs across regular Spaces. It excludes vault contents and keeps private and regular tab results separate. Neither feature sends queries to a search engine. Switching to a tab or navigating to a result can cause normal site requests.

Address bar and new tab suggestions use local data. Entering text does not request remote completions. A submitted web search sends the query to the selected provider. Private searches exclude regular tabs, bookmarks and history. The search box can still show your configured start page shortcuts. Arithmetic and unit conversions run locally and are rounded to 12 significant digits.

**Copy clean link** writes a URL to the operating system clipboard on request. The browser removes selected parameters such as `utm_*`, `gclid` and `fbclid`. Other URL data, including fragments and private access links, can remain. Removing parameters may break links that depend on the exact address. **Paste and open web address** reads the clipboard only when chosen and opens a recognized web address. Use ordinary Paste to review text first.

## Search engines

Regular Spaces share one default and up to 24 custom engines. Elysium saves the default ID, custom names, shortcuts and URL templates in plain text in `preferences.json`. These settings survive **Clear browsing data**. Avoid personal details, private links and account-specific parameters. **Use current search** copies the HTTPS site, path and one recognized search parameter name. It drops the original query values, other parameters and the fragment. Check the path for personal information.

The editor builds its preview locally. A template must have one placeholder in the path or a parameter value. Elysium encodes the search phrase and checks that the resulting address still uses the configured HTTPS origin. A site can redirect a request or receive existing cookies. Check the destination before saving a template or setting it as your default.

Submitting a search or choosing a search engine from the page selection menu sends your text in a URL to that provider. A submitted URL can appear in history, recently closed tabs, saved sessions and bookmarks. The editor does not write preview phrases to preferences. An unrecognized `!` shortcut does not fall back to another provider.

Private starts with an empty custom library. It inherits the regular default if that engine is built in and otherwise starts with Google. Changes in Private stay in memory until Private ends. Switching to a regular Space keeps the Private session open.

## Find across tabs

**Ctrl + Shift + F** searches loaded HTTP and HTTPS tabs in the current Space. Search starts when you enter a phrase or open the panel with a phrase from Find in page or the selection menu. Private searches only its own tabs. Searching leaves sleeping tabs alone. The panel does not request remote suggestions or reload sites.

An isolated preload reads ordinary text nodes in the main document and sends a bounded sample to the browser. The browser matches the phrase locally and shows up to three excerpts from each matching page. The sampling request omits the query. The sampler skips standard form controls, forms, editable regions, embedded frames and common hidden elements. Pages can still display sensitive details as ordinary text. Anyone who can see your screen may see those details in results.

Each pass visits up to 20,000 nodes, 96 levels deep and 200,000 UTF-16 code units per page. Long documents can return partial results. Hidden sections, custom editors, shadow DOM, content that loads later and layout differences can affect coverage. Search phrases are limited to 160 UTF-16 code units. Matching ignores repeated whitespace within a block and keeps separate blocks apart. Opening a result uses [Chromium’s page search through Electron](https://www.electronjs.org/docs/latest/api/web-contents#contentsfindinpagetext-options) and can scroll the chosen page to a match.

The panel reuses up to eight million characters of samples in memory. Refresh, clearing the phrase or closing the panel releases the cache. Navigating away invalidates results for the changed document. Elysium writes no search index or query log to the profile.

## Other local data

- The app profile is under Electron’s user data directory, normally `%APPDATA%\Elysium`. Preferences, shortcuts and bookmarks are ordinary JSON outside the vault. Bookmarking a URL also saves its query string.
- Chromium stores regular site data, cookies and caches on disk, including when history is set to **Session only**.
- **Menu → Clear browsing data** closes tabs across all Spaces, ends Private and clears site data, startup tabs, saved history and session lists after confirmation. It resets history to **Session only** for all Spaces. It leaves named sessions, bookmarks, offline articles, new tab backgrounds, other preferences, the password vault and downloaded files intact.
- The packaged executable uses an ASAR integrity hash. Archive integrity checks cannot establish the identity of the publisher. There is no code signing or automatic update service. Keep Electron and the build dependencies current.

## References

The implementation follows [Electron’s security guidance](https://www.electronjs.org/docs/latest/tutorial/security) and uses [safeStorage on Windows](https://www.electronjs.org/docs/latest/api/safe-storage). The key derivation parameters follow [OWASP’s scrypt guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt). Packaging uses [Electron ASAR integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity).
