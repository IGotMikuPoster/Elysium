# Elysium

A Windows desktop browser built with Electron, React and TypeScript. Organize tabs in themed Spaces, lay out research on a zoomable canvas, work in split view or annotate articles offline. Elysium includes ad blocking, a local password vault and a memory saver.

[Run on Windows](#run-on-windows) · [Keyboard shortcuts](#keyboard-shortcuts) · [Privacy and storage](SECURITY.md) · [Development](#development)

**Experimental preview for Windows.** The app is unsigned and has no automatic updater or independent security review. Use test accounts and disposable passwords. Read [Security and data storage](SECURITY.md) before trying the vault.

![Elysium in Amethyst with custom icons, pinned tabs, two tab groups and favorites on the new tab page](docs/icon-tabs.png)

<details>
<summary>Explore Elysium</summary>

- **Workspaces** · [Tab switcher](#tab-switcher) · [Tab cleanup](#tab-cleanup) · [Saved sessions](#saved-sessions) · [Spaces and Private](#spaces-and-privacy) · [Tab canvas and split view](#working-with-tabs) · [Tab groups](#tab-groups) · [Vertical tabs](#vertical-tabs)
- **Browsing** · [Hide page elements](#hide-page-elements) · [Link preview](#link-preview) · [Tab history](#tab-history) · [Bookmarks bar](#bookmarks-bar) · [Search engines](#search-engines) · [Find across tabs](#find-across-tabs) · [Address bar and search](#address-bar-and-local-search) · [Bookmarks](#bookmarks) · [History](#history-and-recently-closed-tabs) · [Downloads](#downloads)
- **Reading and viewing** · [Media controls](#media-controls) · [Reader and offline articles](#reader-and-offline-articles) · [Highlights and notes](#highlights-and-notes) · [Page capture](#page-capture) · [Print and PDF](#print-and-save-as-pdf) · [Full screen](#full-screen)
- **Preferences** · [Site icons](#site-icons) · [Customize keyboard shortcuts](#customize-keyboard-shortcuts) · [Customize the toolbar](#customize-the-toolbar) · [Site controls](#site-controls) · [Color themes](#color-themes) · [New tab backgrounds](#new-tab-backgrounds) · [Memory saver](#memory-saver) · [Ad blocker](#ad-blocker) · [Passwords](#passwords)

</details>

## New in Elysium 0.31.0

### Tab switcher

Hold **Ctrl** and tap **Tab** to see the open tabs in your Space. Keep pressing **Tab** to move forward or add **Shift** to go back. Release **Ctrl** to open the highlighted tab. **Esc** cancels. A quick tap switches on release without showing the grid.

![Tab switcher in the Personal Space with Elysium roadmap active and Quiraing trails highlighted in the Skye trip group](docs/switcher.png)

The grid shows up to eight tabs at a time. Look for the moon on sleeping tabs, the speaker on playing tabs and the colored names of tab groups. Moving the highlight leaves sleeping tabs asleep. Use the arrow keys to move, **Home** or **End** to jump to either end, and **Page Up** or **Page Down** to browse longer lists.

Choose **Customize → Ctrl + Tab** to set your preferred behavior.

- **Tab order** follows the tab strip or sidebar. This is the default.
- **Recently used** starts with the current tab and then the last tab you visited. Tap **Ctrl + Tab** twice, releasing **Ctrl** each time, to switch away and back.
- **Instant switch** opens each adjacent tab as you press **Tab**. Full screen also uses instant switching. **Ctrl + Page Up** and **Ctrl + Page Down** always go straight to the adjacent tab while browsing.

To browse without holding a key, open **Menu → Tab switcher** or search for it with **Ctrl + K**. Click a card or press **Enter** to open it. Changing the order inside the grid lasts for that visit only.

**Last used tab** takes you straight back to the previous open tab in this Space. Pin either tool in the [browser menu](#customize-the-toolbar) or [assign a shortcut](#customize-keyboard-shortcuts). Each Space keeps its own [recent order in memory](SECURITY.md#tab-switcher).

## Site icons

Give your calendar a mint rocket or your music player a pink note. Your choices appear on pinned tabs, in the sidebar, on new tab shortcuts and in the bookmarks bar. The preview shows how each design will look at tab size.

![Site icon editor showing a mint rocket on a pinned tab and a regular tab](docs/site-icons.png)

1. Visit a site and press **Ctrl + Shift + Y** to open [Site controls](#site-controls). Choose **Site icon**.
2. Choose one of 19 symbols or type a single letter or digit. Pick one of 10 colors. You can use the arrow keys to browse each set.
3. Choose **Save icon**. To undo a draft, press **Esc**. To remove an existing choice, use **Use default icon**. This keeps your other site settings.

Your design applies to the exact hostname across regular Spaces. Private starts with an empty set of custom icons and forgets its changes when you end the session.

**Automatic icons** come from the page you opened. When a tab has a usable icon, Elysium can also show it beside links from the same origin in that Space. Opening a list of bookmarks or history never asks those sites for icons. Sites without a usable icon get a built-in logo or a colored initial.

To skip website icon requests, turn off **Customize → Load icons from websites**. Custom icons and local fallbacks still work. See [icon loading and storage](SECURITY.md#site-icons).

## Hide page elements

Hide a recurring newsletter box or a distracting sidebar on a site you visit often. Right-click it and choose **Hide this element…**, or open the **shield → Hide an element** and click the part of the page you want to hide.

![The element picker outlines the newsletter box on a local travel article](docs/picker.png)

1. **Check the outline.** If you selected just the signup button, use **Select parent** to expand the selection to the whole box. **Select child** narrows it again.
2. **Preview the page.** Toggle **Preview** to compare the layouts, choose **Pick again** for a different selection or press **Esc** to cancel.
3. **Choose Hide element.** Elysium applies the rule to open tabs and future visits on that exact hostname. A rule for `news.example.com` leaves `example.com` alone.

Open **shield → Hidden elements** to search rules, pause or resume one, or remove all rules for a site. **Undo** reverses the most recent change in this session. Both the picker and the rule list are also available through **Ctrl + K**.

![Hidden elements with searchable rules for two sites and one rule paused](docs/hidden-elements.png)

Regular Spaces share up to 250 rules, with a limit of 32 per site. Private starts with an empty list and forgets its rules when the session ends. Turning off ad blocking globally or for a site suspends the corresponding rules. Hiding changes the layout only. The site can still load the content. See [how rules are stored](SECURITY.md#hidden-page-elements).

## Customize keyboard shortcuts

Press **Ctrl + Alt + K** or open **Menu → Keyboard shortcuts** to change the keys for 30 browser tools. For example, give **Duplicate tab** an **F8** shortcut and use it to open a second copy of the current page with its Back and Forward history.

![Keyboard shortcuts in the Amethyst theme with two draft changes. Tab canvas uses Ctrl Alt Q and Duplicate tab uses F8.](docs/hotkeys.png)

1. **Find a tool.** Search for a name or key combination like `Ctrl H`. Choose **Changed** to see your customizations or **Unassigned** to find tools that have no shortcut. Ad blocker, Search engines, New tab background, Duplicate tab, Tab switcher and Last used tab start unassigned.
2. **Choose a key.** Select the action and press the new combination. If another tool uses it, choose **Reassign** to move the shortcut or press a different combination. **Esc** cancels recording.
3. **Apply your changes.** Press **Ctrl + Enter** or click **Apply**. The browser menu, toolbar hints and command palette reflect the new keys. You can also search the command palette by shortcut.

Use the eraser to free a shortcut for the website you’re visiting. The reset arrow restores one default. **Reset all** restores the whole set after you apply the change. Regular Spaces share a layout. Private starts with a copy and discards edits when the session ends.

<details>
<summary>Available keys and conflicts</summary>

Elysium accepts **Ctrl + Shift** or **Ctrl + Alt** with many letters, **Ctrl** with **B**, **H**, **J**, **P**, **Space** or **Comma**, and **F1**, **F2**, **F4**, **F7**, **F8**, **F9**, **F10** and **F12**. The editor flags reserved combinations. The editor itself always opens with **Ctrl + Alt + K**. While Find is open, **Ctrl + Shift + G** always goes to the previous match.

![A shortcut conflict showing that moving F8 to Split view will remove it from Duplicate tab.](docs/hotkeys-conflict.png)

</details>

## Tab cleanup

Press **Ctrl + Alt + W** to see which tabs you could close in the current Space. Elysium starts by selecting extra copies of the same address. You can see which copy will stay open and how many tabs will remain. Nothing closes until you review the list and confirm.

![Tab cleanup with three pairs of identical addresses. Elysium keeps a pinned tab, the current page and a more recently used copy, leaving six of nine tabs open.](docs/cleanup.png)

- **Find duplicates.** The full address has to match, including query strings and fragments. Two video links with different starting times stay separate. Check the titles and groups before closing tabs, since two pages at the same address can hold different work.
- **Choose a range.** Right-click a tab and choose **Close other tabs…** or **Close tabs to the right…** to use that tab as the reference. It stays open. **Inactive** lets you choose 15 minutes, 30 minutes, one hour or two hours. Use **All tabs** to make your own selection.
- **Narrow the list.** Search titles, addresses or group names with **Ctrl + F**. Filtering removes hidden tabs from the selection. Shift-click a checkbox to select a range. Review up to 100 tabs at once.
- **Undo cleanup.** Click **Undo cleanup** or press **Ctrl + Z** outside the search field. The tabs return to their original positions and groups, with their links on the tab canvas. They load when you select them. You can close the panel and reopen it to undo the last batch in this Space.

The current tab, pinned tabs, both split panes, new tabs and pages marked **Keep awake** stay open. Elysium also skips loading pages, failed loads and tabs with detected edits, playback or downloads. **Save unfinished work first.** Edit detection can miss changes. Undo cannot recover form contents.

Changing the tab layout, reopening or forgetting a closed tab, clearing the Space’s history or quitting ends the opportunity to undo the batch. **Ctrl + Shift + T** can still reopen individual tabs from [Recently closed](#history-and-recently-closed-tabs). See [what cleanup retains](SECURITY.md#tab-cleanup).

## Link preview

Follow a reference without losing your place. **Alt + click** a web link or right-click it and choose **Preview link**. You can also hover over a link or focus it with **Tab**, then press **Alt + P**. Elysium shows a destination hint in the address bar without fetching the page.

![A live link preview of a local Saturn article with its own address, navigation controls and buttons for Background, Split view and Keep tab](docs/peek.png)

- **Explore the page.** Scroll, follow links and use **Alt + Left** or **Alt + Right** inside the preview. It starts muted. Press **Ctrl + Shift + M** to toggle sound, **Ctrl + L** to select the full preview address or **Ctrl + Shift + C** to copy a clean link.
- **Go back to your work.** Press **Esc** or **Ctrl + W** to discard the preview. Your original tab or split stays open. Discarding a preview loses anything you typed in it.
- **Keep the live page.** Choose **Keep tab** with **Ctrl + Enter**, **Split view** with **Ctrl + Shift + Enter** or **Background** with **Ctrl + Alt + Enter**. The tab keeps its navigation history, scroll position, form contents and mute setting without reloading. It connects to the source on the [tab canvas](#working-with-tabs).

Previews use the current Space’s site storage, settings and ad blocker. Opening one contacts the site and can use existing sign-ins. Downloads and full screen are unavailable in preview. Keep the tab to use those features. Discarded previews stay out of History and Recently closed. See [Link preview and site data](SECURITY.md#link-preview-and-site-data).

## Tab history

Want to follow a different link from the results page you visited five clicks ago? Hold or right-click **Back** or **Forward**, or press **Ctrl + Alt + H**. Search this tab’s page titles and addresses. Each visit has its own row, even when you visited the same address twice.

![Tab history with the current meteor shower calendar marked and an exposure calculator one step forward selected](docs/trail.png)

- **Jump to a visit.** Click a row or use **Up**, **Down** and **Enter**. Opening the list from Back or Forward selects the nearest page in that direction. On the new tab page, choose **Resume** to return to the page underneath.
- **Branch from a visit.** Press **Alt + Enter** to open the selected page in a new tab with its earlier history. **Shift + Enter** opens the branch in split view. **Ctrl + Enter** or a middle-click opens it in the background. The original tab keeps its place and any unfinished work. Press **Ctrl + Space** to see how the two tabs connect on the [tab canvas](#working-with-tabs).
- **Keep both directions.** Choose **Duplicate tab** or reopen a closed tab with **Ctrl + Shift + T** to keep available Back and Forward entries on both sides of the current page.
- **Find other tabs’ visits.** In a regular Space, select **History** or press **Ctrl + H** for the [Space’s timeline](#history-and-recently-closed-tabs). You can also [pin Tab history to the toolbar](#customize-the-toolbar).

Windows Back and Forward commands from supported mouse buttons or keyboards move through the active tab. With Tab history open, Back dismisses the panel.

Tab history shows up to 100 nearby web pages. Copies keep up to 50 consecutive addresses and titles in memory. Long addresses or unavailable entries can shorten the list. A copy loads the selected page again and leaves out form contents. Private tabs have their own [temporary history](SECURITY.md#history-and-recently-closed-tabs).

## Bookmarks bar

Press **Ctrl + Shift + B** to show your favorites under the address bar. The bar starts hidden. In **Customize → Bookmarks bar**, choose **Always**, **New tabs only** or **Hidden**. New tabs only keeps the bar off web pages and split views.

![Elysium new tab page with favorite links below the address bar and a searchable menu of bookmark folders and links](docs/bookmark-bar.png)

- **Save a favorite.** Click the star at the left of the bar or press **Ctrl + Shift + D**. This saves the current page if needed. Press it again to remove the favorite while keeping the bookmark, folder and notes.
- **Arrange favorites.** Drag a link or focus it and use **Shift + Left** or **Shift + Right**. Select **More favorites** to find links that don't fit. The up arrow beside a favorite moves it to the front. Reordering also updates [favorite shortcuts](#bookmarks) on new tabs. Use **Undo** in Bookmarks to reverse the latest change.
- **Open a link.** Click for the current tab, middle-click or **Ctrl + click** for a background tab, **Alt + click** for a new active tab or **Shift + click** for split view. Right-click a favorite for more options.
- **Browse a folder.** Choose **All bookmarks** to follow nested folders or search titles, addresses, folder names and notes. Search inside a folder to include its subfolders. **Open group** opens up to 100 links together, with the count shown before you click.
- **Use the keyboard.** **Alt + Shift + B** focuses the bar or opens the bookmark menu when the bar is hidden. In the menu, use **Ctrl + F** to search, arrows to navigate, **Enter** to open and **Page Up** or **Page Down** for longer lists. **Esc** clears a search, backs out of a folder, then closes the menu.

Regular Spaces share one library and bar setting. Private starts with an empty [temporary library](SECURITY.md#bookmarks-and-file-transfer).

## Customize the toolbar

Press **Ctrl + Alt + T** or right-click **Home** to choose which tools appear beside the address bar. Try **Research** for split view, reading and capture, **Media** for playback, or **Focus** for just the command palette and full screen. **Classic** restores the original six buttons.

![Toolbar editor showing the Research preset, nine buttons in the preview and the searchable collection of 30 tools](docs/toolbar.png)

- **Choose tools.** Press **Ctrl + F** to search the 30 regular tools. Click a tool to add or remove it. You can leave the row empty or keep up to 12 buttons.
- **Arrange the row.** Drag buttons in the preview or focus one and use **Shift + Left** or **Shift + Right**. **Delete** removes the focused button. Choose **Apply** to save or **Cancel** to discard the draft.
- **Pin from the menu.** Press **Alt + F** or click **Menu**. Hover over a tool and click its pin to change the toolbar immediately. With the keyboard, use **Up** or **Down** to reach a tool, then **Right** to reach its pin where available.
- **Use a smaller window.** Extra buttons move into **More tools** beside the menu. Widen the window to bring them back in the same order. Navigation, the address bar and the menu stay in place.

Regular Spaces share one layout. Private starts with a [temporary copy](SECURITY.md#spaces-session-restore-and-private) and discards changes when you end the session.

## Media controls

Hear something playing in another tab? Press **Ctrl + Shift + I** or click the waveform in the toolbar. Choose a player to control it while you stay on your current tab. **Go to tab** takes you to its page, even in another regular Space.

![Elysium Media controls showing four loaded players, a playing audio track, a timeline, playback speed and tab mute](docs/media.png)

- **Find a player.** Press **Ctrl + F** to filter by title, player label, site, Space or media type. Choose **This Space** to narrow the list. **Pause all** pauses the playing entries that match your current filters.
- **Control playback.** Play, pause, replay, jump ten seconds or pick a speed from 0.5× to 2×. Drag the timeline to preview a position and release to seek. Live streams can lack a timeline. **Mute tab** affects the whole tab and leaves the player's own mute setting alone.
- **Use the keyboard.** Select a row to focus its player. Press **Space** to play or pause and **Left** or **Right** to skip ten seconds. Press **Esc** to clear a search, then again to close.
- **Start from a page.** Right-click audio or video and choose **Media controls** to start with that tab. Use **Refresh media** if a newly loaded player hasn't appeared yet.

The panel lists loaded audio and video elements in the main document. Embedded frames, sleeping tabs and some custom players are outside its reach. A site may require you to start playback on the page. Private has its own [temporary list](SECURITY.md#media-controls).

## Search engines

Type `!gh dark mode` in the address bar to search GitHub once. To give another site its own shortcut, open **Menu → Search engines** or press **Ctrl + K** and type **Search engines**. You can also use the engine picker on a new tab.

![Elysium search engine manager showing the default site, its shortcut and a local preview of a sample query](docs/engines.png)

1. Choose **Add engine**. Give the site a name and a shortcut, such as `!books`.
2. On a compatible HTTPS results page, choose **Use current search**. Elysium keeps the site, path and search field name. Review the path before saving. You can also enter a template like `https://example.com/search?q={query}` using your site's address. A single `%s` works too.
3. Try a **Preview query** to see the exact destination locally. Choose **Save engine**, then type `!books night sky` to search. **Make default** sends ordinary searches to this site.

- **Switch sites while typing.** Choose **! Sites** to keep your words and change the destination. Type part of a shortcut and press **Tab** to complete it. Unknown shortcuts stay local.
- **Search a selection.** Highlight text on a web page and right-click. Choose the default engine or pick another under **Search selection with…**. Results open in a linked tab. This option skips editable fields and selections over 2,048 characters.
- **Manage up to 24 custom engines.** Filter by name, shortcut or site. Duplicate any engine to customize it. Deleting your current default switches back to Google.
- **Keep Private separate.** Regular Spaces share a library. Private starts with the built-ins and uses Google if your regular default is custom. Its changes expire when you end Private.

Regular engine settings are [stored as plain text](SECURITY.md#search-engines). Leave personal data out of names, shortcuts and URLs.

## Highlights and notes

Press **F9** on an article, select a passage and choose **Highlight**. Pick Gold, Mint, Sky or Rose and add an optional note. The first time, choose **Save article and highlight** to keep both in your [offline reading list](#reader-and-offline-articles). Later edits update the same copy.

![Reader with a passage highlighted across two paragraphs and a sidebar of color-coded notes](docs/highlights.png)

- **Collect a passage.** Drag across text, including formatted words and paragraph breaks. **Ctrl + Shift + H** opens the editor for a selection or toggles the Highlights sidebar. **Ctrl + Enter** saves from the editor.
- **Return to a line.** Search the sidebar or filter by color. Choose a passage to jump to it. The pencil opens its note, color and removal controls.
- **Copy quote with source** copies the passage, author when available, article title and full URL. Your note stays in Elysium. Review the address before sharing.
- **Search across articles.** Press **Ctrl + Shift + L** and choose **Highlights**. Search by quote, note, title or site and combine it with a color filter. Opening a result takes you to the passage without contacting the site. Going back restores the search.

<details>
<summary>Explore highlights from multiple articles</summary>

![The reading list showing quotes, source sites and notes from three saved articles](docs/highlight-library.png)

</details>

Each article can hold 200 non-overlapping highlights. A passage can span up to 4,000 characters and a note up to 2,000. If the text changes on the website, choose **Open saved copy** to see your notes in their original context. Highlights use the [article’s Windows account protection](SECURITY.md#reader-and-offline-copies) and stay out of Private.

## New tab backgrounds

Give each regular Space its own picture. Press **Ctrl + ,** and choose **New tab background → Choose image**. You can also search for “wallpaper” with **Ctrl + K**. All 12 [color presets](#color-themes) work with or without a picture.

![New tab background editor with a color swatch, left-aligned search and controls for fit, zoom, tint and blur](docs/wallpaper.png)

- **Frame the picture.** Choose **Fill** to cover the page or **Fit** to see the whole image. Drag in the preview to set the focal point. Arrow keys move it in small steps, **Shift** moves it faster and **Home** centers it.
- **Keep details in view.** Move search and shortcuts left, center or right. Use **Zoom**, **Tint** and **Blur** to adjust the picture. **Save background** applies it to new tabs in this Space. **Esc** discards your edits.
- **Match the browser colors.** Reopen **Customize** and choose **Create theme from picture**. Edit the suggested colors, name the palette and click **Save theme**. The resulting color theme works in other Spaces, too.
- **Return to a plain background.** Choose **Remove background** and confirm. Your original file and saved color themes stay intact. Private always uses a color theme alone.

Choose a still PNG, JPEG or WebP of up to 16 MiB, 24 megapixels and 8,192 pixels per side. Elysium processes the picture locally and saves a [Windows-protected copy](SECURITY.md#new-tab-backgrounds). Moving or deleting the original leaves the background in place.

## Find across tabs

Remember a phrase from a page you were reading? Press **Ctrl + Shift + F** to search the text of loaded tabs in the current Space. You can also select a short passage on a page, right-click and choose **Find selection across tabs**.

![Find across tabs showing six highlighted mentions of aurora in a forecast, a photography guide and a travel journal](docs/across.png)

- **Choose a page** with the arrow keys and press **Enter**, or click a result. Elysium switches to that tab and opens **Find in page** with your phrase and **Match case** setting.
- **Move between matches** with **F3**, **Ctrl + G** or **Enter** in the Find field. Add **Shift** to go backwards. Press **Ctrl + F** again to select the phrase. Choose **Find across tabs** to take it back to the full list.
- **Refresh results** to pick up live changes, such as a new paragraph added to a page. Navigations and reloads update the list automatically. **Esc** clears the phrase, then closes the panel.

Search is local to this Space, including in Private. Sleeping tabs stay asleep. Enter a phrase of up to 160 characters to see up to three excerpts per tab. It skips forms, editors and embedded frames. Very long pages can produce partial results. The [search limits](SECURITY.md#find-across-tabs) can cause the counts to differ from Chromium’s Find bar.

## Saved sessions

Press **Ctrl + Shift + O** or open **Spaces → Saved sessions**. Choose **Save current Space**, give it a name and select the tabs you want to keep. A saved session is a snapshot you can return to even with **Restore tabs on startup** turned off.

![Saved sessions with a six-tab Kyoto itinerary, two colored groups and a split view](docs/saved.png)

- **Find a project** by its name, original Space, tab group, page title or URL. Previewing a session searches the local copy without loading any saved sites.
- **Restore in new Space** brings back the selected tabs in order, including groups, pins, mute settings, canvas positions and links. Select both panes to keep a split. Only visible pages load immediately. The new Space uses the original icon and theme, falling back to Amethyst if a custom theme is gone.
- **Add to this Space** adds the selection as background tabs. Your current page and split stay in place. Groups with matching names get a number. Added tabs keep their parent links and get fresh canvas positions. Use the arrow beside one page to open it immediately.
- **Replace session** updates a saved copy with your current selection. You can also rename or delete a copy without closing any tabs.

Save up to **50 sessions** with **200 web tabs each**, subject to [storage limits](SECURITY.md#saved-sessions). New tab pages, error pages and Private tabs are excluded. Save drafts separately. The snapshot keeps titles and full URLs, which can include private details. Windows protects saved sessions under your account. **Clear browsing data** leaves named sessions in place. Use **Clear all sessions** in this panel to remove them.

## Page capture

Press **Ctrl + Shift + X** to take a screenshot of the active web page. You can also choose **Menu → Page capture**, right-click the page or search for **screenshot** with **Ctrl + K**. In split view, click the pane you want first. The image excludes the other pane, browser controls and desktop.

![Page capture showing a crop around the illustrated cover of a local travel guide, with the output dimensions and PNG controls](docs/capture.png)

- **Pick the area.** Start with the visible part of the page, or choose **Full page** to include content above and below it. Use **100%** to inspect details and **Fit** to see everything.
- **Crop and redact.** Drag across the image to keep a rectangle. Choose **Redact** to cover details with solid black. **Set coordinates** accepts exact pixel positions from the top left of the original image. You can use up to 50 redactions.
- **Check the result.** Undo an edit with **Ctrl + Z**, clear only the crop, or reset all edits. Edits affect the snapshot while the original tab keeps running. Use **Refresh preview** if the page has changed.
- **Copy or save.** Press **Ctrl + C** to copy the edited image or **Ctrl + S** to choose a PNG destination. The suggested name uses the date and time. Closing the editor or navigating away discards the preview. [Saved and copied images can outlast Private](SECURITY.md#page-capture).

Full page works best on ordinary documents. Scrollable sections, fixed headers and content that loads as you scroll can look different or be missing. Check the preview before sharing. Images are limited to 16,384 pixels per side and 16,777,216 pixels total. Try **Visible area** or zoom the web page out if it exceeds the limit.

## Site controls

Click the icon to the left of the web address or press **Ctrl + Shift + Y**. From a new tab, use the same shortcut to search saved sites or set your default zoom.

![Site controls showing a 110% default with 125% zoom, mute and reduced motion saved for observatory.test](docs/sites.png)

- **Choose a [site icon](#site-icons).** Pick a symbol or initial and a color to recognize the site at a glance.
- **Make a page easier to read.** Use **Ctrl + Plus** or **Ctrl + Minus** to zoom one tab. Choose **Use current zoom** to save that size for the site, or choose a size from 50% to 250%. **Ctrl + 0** restores the site’s saved zoom or the default.
- **Mute a site.** All matching tabs start muted. To listen in one tab, unmute it with **Ctrl + Shift + M**. Visiting another hostname ends the override.
- **Reduce motion.** Limit CSS animations, transitions and smooth scrolling on the main page. Videos, animated images, scripts and embedded content can still move or flash.
- **Keep a site awake.** Protect its tabs from Memory saver across regular Spaces. Tabs already asleep stay asleep until you select them.
- **Manage exceptions.** The ad blocker switch and the shield share the same exception list. Use **Ctrl + F** to find a saved site. **Reset site** removes its settings and ad blocker exception after confirmation. Cookies remain in place.

Settings apply to the exact hostname across ports and both HTTP and HTTPS. For example, changing `example.com` leaves `www.example.com` alone. Regular Spaces share [locally saved settings](SECURITY.md#site-controls). Private starts with your default zoom and an empty site list, then discards changes when you end the session.

## Print and save as PDF

Open a web page and press **Ctrl + P**. In split view, click the pane you want first. You can also choose **Menu → Print**, right-click the page or search for **Save as PDF** with **Ctrl + K**.

![A three-page travel guide in the Elysium print preview with page navigation, layout controls and Save PDF](docs/print.png)

- **Choose the layout.** Start with A4 portrait or switch to landscape, Letter, Legal, A3 or A5. Set margins, scale the content from 25% to 200% and optionally include background graphics and PDF page numbers.
- **Choose pages.** Select **Pages → Custom** and enter a range such as `1-3, 5`. The preview shows the selected pages in document order. Use the arrows, **Page Up** and **Page Down** or enter a preview page number. Zooming the preview leaves the output size unchanged.
- **Save what you see.** Select **Save PDF** or press **Ctrl + S** in the panel. Elysium saves the same PDF it used for the preview. If the site has updated, click **Refresh preview** first. For documents over 64 MiB, choose fewer pages.
- **Print on paper.** Select **Print…** to open the Windows print dialog for the live page. Check its settings before confirming. Site content and printer margins can change the layout.

A page navigation or tab switch closes the preview. Saved files remain on disk when Private ends. See [printing and privacy](SECURITY.md#printing-and-pdf-export).

## Memory saver

**Memory saver** · Press **Ctrl + Shift + U** or choose **Menu → Memory saver**. See which tabs in this Space can sleep, why others are protected and how long ready tabs have been idle. Sleeping releases the live page while keeping the tab in place.

![Memory saver showing eight tabs, including an edited page, two ready tabs and one sleeping tab](docs/memory.png)

- **Check the impact.** The header shows estimated [private memory](https://www.electronjs.org/docs/latest/api/structures/memory-info) across all Elysium processes in MiB. It refreshes every three seconds while the panel is open. The chart counts tabs in the current Space.
- **Sleep one tab** from its right-click menu, or search for a title, site or group in Memory saver and choose **Sleep ready tabs**. The count applies to the matching rows. Confirm to proceed.
- **Keep a tab awake** with the coffee cup or the tab's right-click menu. The choice lasts for the life of that tab. A **Site rule** label means that **Keep awake** is enabled in Site controls. Elysium also skips the current tab in each Space, both split panes, pins, loading pages, detected edits, media playback and tabs with active or paused downloads.
- **Set a timer** of 15, 30, 60 or 120 minutes for this Space. Automatic sleep starts **off**. Elysium checks once a minute and when Windows resumes, including in other Spaces with timers. Tabs already past the limit can sleep on the next check. Private forgets its timer when the session ends.
- **Wake a tab** by selecting it. You can also find it under **Sleeping** or type `is:sleeping` in the vertical sidebar. Elysium reloads the address and tries to restore the page's scroll position and up to 50 Back and Forward entries including the current page.

**Save important work first.** Some sites keep changes that Elysium cannot detect. A reload can lose unsaved work, reset a player or require a connection. Use **Keep awake** for a live session you need to preserve. See [what Memory saver keeps](SECURITY.md#memory-saver).

## Full screen

**Full screen** · Press **F11**, choose **Menu → Full screen** or search for it with **Ctrl + K**. The active tab fills the display. In split view, the other pane stays open. Press **Esc** or **F11** to restore both panes, the divider position and your tab layout.

- **See where you are.** The top strip shows the site and marks Private sessions. Move the pointer to the top edge to bring it back. Choose **Show address bar** or press **Ctrl + L** to leave full screen and select the address.
- **Switch tabs** with **Ctrl + Tab** while using F11. The strip shows the new origin. Opening a browser panel or a new split brings the usual controls back.
- **Watch a video.** Use the player's own full screen button. For an embedded player the strip shows the site that requested full screen. Leaving through the player returns to the previous view, including F11 if it was already on. **Esc** exits both modes.
- **Keep playing.** The strip appears over the page without resizing the video. Switching tabs or navigating away ends a page's own full screen session.

<details>
<summary>Full screen controls on a new tab</summary>

![Elysium in full screen with the temporary top strip, Show address bar and Exit full screen controls](docs/fullscreen.png)

</details>

## Color themes

**Custom themes** · Press **Ctrl + ,** to open **Customize**. Choose from 12 color presets or start with any theme and click **Create theme**. The gallery applies a selection to the current Space. Use the arrow keys to browse and **Enter** to apply.

![Customize with the twelve preset palettes, the Amethyst preview and new tab settings](docs/themes.png)

- **Build a palette.** Name it and set **Base**, **Accent** and **Glow**. Drag in the picker, use the arrow keys or paste six-digit hex colors. Hold **Shift** on the color field for larger steps.
- **Check the preview.** The thumbnail follows the current tab layout and new tab settings. The browser may adjust the base and accent to keep text readable. Your chosen hex values stay editable. **Reset colors** starts over from the original palette. **Esc** cancels the draft.
- **Save up to 12 of your own themes.** Choose **Save theme** to apply one immediately. Pick it again when editing another Space. **Edit theme** updates every Space using it. Deleting a shared theme returns those Spaces to Amethyst after confirmation.
- **Keep a separate palette in Private.** Private starts with Graphite and an empty collection. Ending Private discards its themes.

<details>
<summary>Preview a dark theme while using a light one</summary>

![Editing a navy and cyan theme named Blue hour while Mint is active](docs/theme-studio.png)

</details>

## History and recently closed tabs

**History** · Press **Ctrl + H** to see a timeline for the current Space. Repeated visits to the same address on one day share a row with a visit count and the latest time. The sidebar counts visits across the whole list.

![History showing two days of visits, the sites sidebar, a repeated visit and the optional 30-day setting](docs/history.png)

- **Find a page** by typing words from its title or address. Choose a day or time range, then select a site in the sidebar. The filter icon on any row narrows the list to that exact host. Searches run locally.
- **Open a result** by clicking its title or using Up, Down and Enter in the search box. **Alt + Enter** opens a new tab. **Shift + Enter** opens split view. You can also search the current Space’s history from the address bar with `@history`.
- **Remove visits** with the × button or select several rows. The checkbox at the top selects all matching entries, including ones below **Show more**. **Undo** restores the latest removal until the next visit, edit, panel close or change of day.
- **Recover a tab** in **Recently closed**. Search and reopen any of the last 20 closed pages in this Space. Elysium restores the pin, mute and group settings, even if you reopen grouped tabs in a different order. Reopening loads the address again and restores available [Back and Forward entries](#tab-history). Unsaved form contents are lost. These entries stay in memory and disappear when you quit.

### How long to keep history

Each regular Space starts with **Session only**. To keep visits across restarts, select **7**, **30** or **90 days** under **Keep history** and confirm. This includes existing entries within that period. Windows protects saved history for your user account. History saving is independent of **Restore tabs on startup**. Private browsing keeps its history list empty.

Each Space holds up to 2,000 daily entries, with a size limit for long addresses. **Clear history** clears the current Space’s entire timeline and recently closed tabs while retaining the selected period. Switching back to **Session only** clears both lists and removes the saved copy. **Clear browsing data** resets history for all Spaces. See [History and recently closed tabs](SECURITY.md#history-and-recently-closed-tabs) for storage details.

## Downloads

**Downloads** · Press **Ctrl + J** or click the download arrow. Its badge counts unfinished transfers. The panel shows each file’s source host, bytes received and speed. When the server supplies the file size, Elysium also shows a percentage and estimates the time left while data is flowing.

![Downloads with a live archive transfer, a paused audio file and two completed files](docs/downloads.png)

- **Save without leaving a page.** Right-click a link, image, audio track or video with a direct web address and choose its **Save as** action. Pick a filename and destination. The panel uses your chosen filename.
- **Pause or resume** one file or use **Pause all** and **Resume all**. Some servers [restart the transfer from the beginning](https://www.electronjs.org/docs/latest/api/download-item#downloaditemresume). Cancel stops a transfer. Up to four downloads can be active across regular and Private browsing, including paused ones.
- **Find a file** with **Ctrl + F**. Combine words from its name and source site, or choose **Active**, **Completed** or **Stopped**. Stopped includes cancelled and failed downloads. Press **Esc** to clear the search and again to close Downloads.
- **Show in folder** selects a completed file in File Explorer. Removing an entry or choosing **Clear finished** leaves files on disk. Bulk actions apply to the current session’s entire list, even when filtered.

Regular Spaces share one download list. Private has its own. Each list keeps unfinished transfers and the latest 200 finished entries in memory. Ending Private cancels its unfinished transfers. If you quit Elysium with downloads in progress, you can keep the browser open or cancel them and quit. Closing the browser discards both lists.

## Vertical tabs

**Vertical tabs** give each page room for a title and hostname. Press **Ctrl + Alt + V** to switch layouts without reloading open pages. Horizontal tabs remain the default. Choose **Customize → Tab layout** to put the sidebar on the left or right.

![Vertical tabs with three pinned sites and two groups beside the default new tab shortcuts](docs/vertical-tabs.png)

- **Make room for a page** with **Ctrl + Alt + B**. This switches between full labels and a narrow column of icons. Pin frequent sites at the top or drag a tab onto a colored group.
- **Resize the sidebar** by dragging its inner edge. Press **Esc** during a drag to cancel. Double-click to reset to 260 pixels. With the divider focused, use Left and Right for 16-pixel steps, Home to reset or End to use the available maximum. Narrow windows temporarily limit the width.
- **Find a tab** with **Ctrl + Shift + A**. Search titles, hostnames, paths and group names in the current Space, including collapsed groups. Use Up and Down to move through matches, Enter to open one or Esc to clear the filter. With horizontal tabs, the shortcut opens search in Tab groups.
- **Filter by status** using the button beside the search field or type `is:pinned`, `is:playing`, `is:muted`, `is:sleeping` or `is:grouped`. Combine filters with words, like `is:grouped is:sleeping research`.

Regular Spaces share the layout, side, width and compact setting, even with session restore off. Private starts with a copy and keeps its changes temporary.

<details>
<summary>See the default horizontal layout</summary>

![Elysium new tab in Amethyst](docs/elysium.png)

</details>

## Tab groups

**Tab groups** · Press **Ctrl + Shift + G** or click the folders beside the command palette. Select tabs, click **New group**, and pick a name and color. Choose **Group by site** to preview sets of two or more ungrouped tabs with the same hostname. Uncheck any sites you want to leave alone.

![Tab groups with a pink Editorial group, two groups by website and a pinned music tab](docs/tab-groups.png)

- **Make room** by clicking a colored label in the tab strip. A collapsed group keeps the active page and both visible split panes in view. Use the scroll arrows when the strip fills up.
- **Organize** by dragging a tab onto a group label or dragging one label onto another to reorder groups. Right-click a label to edit it. Linked tabs inherit their parent’s group. **Ctrl + T** starts a separate tab. Pinned tabs stay outside groups.
- **Find a project** by typing its group name in the tab canvas, command palette or address bar with `@tabs`. Collapsed tabs remain searchable.
- **Ungroup** keeps every page open. The organizer’s **Undo** restores the last group change while the tab collection stays the same. Adding, closing, moving between Spaces, individually reordering or pinning tabs clears this undo history.

![Three collapsed tab groups beside a new tab in Amethyst](docs/group-strip.png)

### Save a group for later

Choose a group in the organizer and click **Save group to bookmarks**. This saves the group’s web addresses in a folder with the same name. Already bookmarked addresses keep their original folder. Drafts and page state stay in the live tabs.

In **Bookmarks**, select a folder and click **Open as group**. Elysium creates new tabs in library order, loads the first page and waits to load the others until you select them. This works with up to 100 bookmarks including subfolders. Groups with more than six pages start collapsed.

Each Space has its own groups. Moving one tab to another Space removes it from its group. Merging Spaces keeps both sets of groups and adds a number to conflicting names. Enable **Restore tabs on startup** to keep regular groups across restarts. Private groups last until you end Private.

## Bookmarks

**Bookmarks** · Press **Ctrl + D** to save the current page or remove its bookmark. Open the library with **Ctrl + B**. Use the pencil to add a searchable note or change the title, address or folder. Click the heart to mark a favorite.

![Bookmark manager showing a nested folder, favorites, a note and multi-select controls](docs/bookmarks.png)

- **Organize a project** by choosing **Save open tabs**. Pick a folder or create one for the current Space’s pages. Elysium skips blank tabs and addresses you already saved.
- **Move a group** by checking several rows and dragging them to a folder, or choose **Move**. Selecting a parent folder shows its subfolders’ bookmarks too. Removing a folder keeps all the links and moves them up one level.
- **Open several pages** by selecting up to 20 bookmarks and choosing **Open**. Ctrl-click or middle-click a single bookmark to open it in a background tab.
- **Undo** restores the last library change, including an import, until the next change or restart.
- **Use favorites as shortcuts** in **Customize** to show the first six favorites in library order on new tabs. Turn it off to return to your original shortcuts.

### Bring your bookmarks along

Choose **Import** and select a UTF-8 bookmarks HTML file exported by a browser such as Chrome, Edge or Firefox. Review the counts and sample links before saving. Existing addresses keep their original titles, folders and notes. Elysium accepts HTTP and HTTPS links and skips unsupported addresses.

![Import preview with seven new links, three new folders, two duplicates and one skipped entry](docs/bookmark-import.png)

**Export** saves a readable HTML file with full URLs and folders. Elysium also saves notes and favorite flags in the file. Other browsers may ignore these extra fields. Export groups links by folder, so their overall order may change. Keep the file private.

Import accepts files up to 16 MiB. The library supports 20,000 bookmarks and 2,000 folders with up to 12 levels. Deeper imports keep links at the twelfth level. You can still organize and export an older library above those limits. Large exports can exceed the import file size limit.

Private has a separate, temporary bookmark library. Import and export are disabled there. Ending Private discards its bookmarks and undo history.

## Reader and offline articles

**Reader mode** · Press **F9** or click the book in the address bar to open an article in a clean reading view. Jump between sections using the contents list or press **Ctrl + F** to find a passage. Choose the type icon to set the font, text size, column width and page color. Press **F9** again to return to the original page.

![Reader with a section outline, reading time and an article about the night sky](docs/reader.png)

**Reading list** · Choose **Save offline** in Reader to keep a Windows-protected text copy on this device. Press **Ctrl + Shift + L** to open saved articles, filter by reading progress or search by title and site. Reopening a saved copy takes you back to your approximate scroll position. Switch to [Highlights](#highlights-and-notes) to find your notes across articles. Choose **Open original** to see the current website in a new tab.

![Reading list with unread, in-progress and finished articles](docs/reading-list.png)

Elysium uses [Mozilla Readability](https://github.com/mozilla/readability) on the open page. Reader keeps text, headings and supported links. Images, videos, forms and interactive widgets are excluded. Short pages, very large documents and some dynamic sites may be unavailable or incomplete. Private supports reading a live page and keeps offline saving and the regular reading list disabled.

## Address bar and local search

**Local suggestions** · Type in the address bar or new tab search to find open tabs across regular Spaces, bookmarks, shortcuts and recent pages. Elysium builds the suggestions locally. Use the arrow keys to select a result, then press **Enter** to open it. **Alt + Enter** opens a new linked tab and **Shift + Enter** opens a split view. Press **Esc** to dismiss the list.

![Local address bar results for sky, including open tabs, a bookmark and a recent page](docs/suggestions.png)

| Try typing | What happens |
| --- | --- |
| `@tabs sky` | Find matching open tabs by name, address, group or Space |
| `@bookmarks guides` | Find bookmarks by title, site, path, folder or note |
| `@history journal` | Search the current Space’s browsing history |
| `!yt night sky` | Search YouTube once, keeping your usual default |
| `= (22 + 15) * 2` | Calculate locally and press Enter to select the result |
| `2 mi in km` or `68 F to C` | Convert units locally |

Type **!** or click **! Sites** to pick Google (`!g`), DuckDuckGo (`!d`), Bing (`!b`), Brave (`!br`), YouTube (`!yt`), GitHub (`!gh`) or Wikipedia (`!w`), along with any [custom engines](#search-engines). A search goes to that provider only when you open the result.

**Copy clean link** · Press **Ctrl + Shift + C** to copy the active page’s address with recognized tracking parameters removed. You can also right-click links on a page. This leaves your live page unchanged. Review links before sharing them because other query parameters and fragments can still contain private information.

## Spaces and privacy

**Spaces** · Click **Personal** in the tab strip or press **Ctrl + Shift + E**. Give each Space a name, an icon and a color theme. Each keeps its own tabs, canvas, split pair and history settings. Regular Spaces share site sign-ins, site settings, bookmarks and the password vault.

- Right-click a tab and choose **Move to Space** to move a live page without reloading it. Use the arrow beside a destination in the Spaces panel to move the active tab.
- Press **Ctrl + K** and type a site or Space name to jump straight to a tab across regular Spaces.
- Choose the pencil beside a Space to edit it. **Merge** moves all its open tabs into the first Space and removes the old Space, its history and its background.

![Spaces with Personal and Studio, Private, Saved sessions and the startup restore switch](docs/spaces.png)

**Restore tabs on startup** · This switch in Spaces starts off. Enable it to save regular tab URLs, order, links between tabs, groups, pins, mute settings, canvas positions and split layouts with Windows account protection. Elysium loads the visible pages first. Tabs with a moon icon wait until you open them. Pages reload from their addresses, so save your drafts before quitting. Turning restore off removes the startup copy and keeps [named sessions](#saved-sessions).

**Private** · Press **Ctrl + Shift + N** to open or return to an isolated temporary Space. Private starts with ad blocking enabled and its own site storage. Its pages stay out of regular search, history and session restore. The vault and Saved sessions are unavailable there. Switching away leaves Private open. Choose **End Private** or close its last tab to end it. Files you downloaded remain on disk. Websites and your network can still observe activity.

<details>
<summary>Private new tab</summary>

![The Private start page with the mask indicator and privacy reminder](docs/private.png)

</details>

## Working with tabs

**Tab canvas** · Press **Ctrl + Space** to see how tabs connect. Opening a link in another tab connects the new tab to its parent. You can also right-click a tab and choose **New linked tab**. Drag cards to arrange them, drag the background to pan, scroll to zoom, or switch to the searchable list. **Arrange** resets the layout.

![Tab canvas showing six open pages and their connections](docs/canvas.png)

**Split view** · Press **Ctrl + Shift + S** to pair the active tab with an open tab, a search or a new page. Drag the divider or focus it and use the arrow keys to resize in five percentage point steps. Double-click or press **Home** to center it. Use the pane controls to swap sides or expand one tab. Switching to a third tab temporarily hides the pair. Return to either member to see both again. Each Space supports one pair at a time.

**Command palette** · Press **Ctrl + K** to search actions, tabs, bookmarks and the current Space’s history locally. Use the arrow keys to select a result and Enter to open it. Use **Ctrl + L** for web searches.

**Tab controls** · Drag tabs along the strip to reorder them. Right-click a tab to pin, mute, duplicate or split it. Pinning keeps a tab at the front. The canvas uses page titles and addresses and never takes page screenshots.

### Ad blocker

Click the **shield** in the address bar to see blocked requests for the active page and the current session. Blocking is on by default. Turn it off for an exact hostname if a page breaks, or use the global switch. **Reload tab** refreshes already loaded content. Expand **Site exceptions** to remove individual exceptions.

Use the [element picker](#hide-page-elements) to add your own hiding rules to a site. Changes take effect without reloading the page.

The browser uses the [Ghostery filtering engine](https://github.com/ghostery/adblocker) and bundled [EasyList and EasyPrivacy](https://easylist.to/) snapshots. Filtering runs locally. The counter tracks network cancellations. Hiding an element does not increase that number. This build applies network and basic cosmetic filtering. It skips filter scripts, advanced selectors and top-level page blocking. Some first-party and video ads can still appear. Filter snapshots ship with the build and stay fixed until updated.

<details>
<summary>Ad blocker and command palette screenshots</summary>

![The ad blocker on a local test page](docs/blocker.png)

![Local command palette](docs/commands.png)

</details>

## Browser essentials

- Browse in Chromium tabs, move through page history, find text, zoom, switch tabs and reopen closed tabs.
- Choose a default from seven built-in search engines or add your own. Right-click a new tab shortcut to edit its link.
- Save bookmarks, search history by date and website, and manage downloads.
- Capture a page as a PNG, print it or export selected pages to PDF.
- Give each regular Space its own colors and optional new tab picture. Toggle the background glow, clock and shortcuts independently.
- Create a local password vault, generate and edit logins, and choose when to fill a matching site.

## Run on Windows

Use Node.js 24 and pnpm 11. For the latest code, clone the repository in PowerShell.

```powershell
git clone https://github.com/IGotMikuPoster/Elysium.git
Set-Location Elysium
```

From the folder containing `package.json`, install dependencies and start the browser.

```powershell
pnpm install --frozen-lockfile
pnpm start
```

The first run downloads Electron. To make a local Windows build, run `pnpm package:win`. Launch `release\Elysium\Elysium.exe` and keep the entire folder together. The package is unsigned. Close the packaged app before rebuilding.

## Keyboard shortcuts

This guide uses the defaults. Open [Keyboard shortcuts](#customize-keyboard-shortcuts) to see your current assignments.

| Action | Keys |
| --- | --- |
| Open the browser menu | Alt + F |
| Cancel the element picker or its preview | Esc |
| Search in Hidden elements | Ctrl + F |
| Undo the last rule change in Hidden elements | Ctrl + Z outside the search field |
| Customize keyboard shortcuts | Ctrl + Alt + K |
| Search for an action or key in the shortcut editor | Ctrl + F |
| Record a shortcut for the first search result | Enter in the search field |
| Apply changes in the shortcut editor | Ctrl + Enter |
| Preview a hovered or focused link | Alt + P |
| Switch between preview controls and page | F6 |
| Keep preview as a tab, split or background tab | Ctrl + Enter, Ctrl + Shift + Enter, Ctrl + Alt + Enter |
| Discard link preview | Esc or Ctrl + W |
| Show or hide the bookmarks bar | Ctrl + Shift + B |
| Add or remove the current page from favorites | Ctrl + Shift + D |
| Focus the bookmarks bar or open the bookmark menu | Alt + Shift + B |
| Move a focused favorite along the bar | Shift + Left or Right |
| Customize the toolbar | Ctrl + Alt + T |
| Move a focused button in the toolbar preview | Shift + Left or Right |
| Remove a focused button in the toolbar preview | Delete or Backspace |
| Open Page capture | Ctrl + Shift + X |
| Copy image or save PNG in Page capture | Ctrl + C or Ctrl + S |
| Undo a capture edit | Ctrl + Z |
| View capture at 100% or fit it to the preview | Ctrl + Plus or Ctrl + 0 |
| Open Site controls | Ctrl + Shift + Y |
| Browse symbols or colors in the site icon editor | Arrow keys, Home or End |
| Open Print for the active web page | Ctrl + P |
| Save the PDF from Print | Ctrl + S |
| Change preview page | Page Up or Page Down |
| Zoom preview, fit page | Ctrl + Plus or Minus, Ctrl + 0 |
| Toggle full screen for the active tab | F11 |
| Leave browser or video full screen | Esc |
| Focus the address bar and leave full screen | Ctrl + L |
| Enter or exit Reader | F9 |
| Open the reading list | Ctrl + Shift + L |
| Highlight selected text or toggle Highlights in Reader and the reading list | Ctrl + Shift + H |
| Save a highlight from its editor | Ctrl + Enter |
| Find in Reader, next or previous match | Ctrl + F, Enter or Shift + Enter |
| Adjust Reader text size, reset | Ctrl + Plus or Minus, Ctrl + 0 |
| Select and open a suggestion | Up or Down, Enter |
| Complete a site shortcut or a local search filter | Tab |
| Find an engine in Search engines | Ctrl + F |
| Open a result in a new tab or split | Alt + Enter, Shift + Enter |
| Copy a clean link | Ctrl + Shift + C |
| Focus new tab search | / |
| New tab, close tab, reopen tab | Ctrl + T, Ctrl + W, Ctrl + Shift + T |
| Review and close a batch of tabs in this Space | Ctrl + Alt + W |
| Undo the last cleanup while the panel is open | Ctrl + Z outside the search field |
| Manage Spaces | Ctrl + Shift + E |
| Save, preview or restore a named session | Ctrl + Shift + O |
| Switch regular Spaces | Ctrl + Alt + Left or Right |
| Open or return to Private | Ctrl + Shift + N |
| Open the tab canvas | Ctrl + Space |
| Toggle horizontal and vertical tabs | Ctrl + Alt + V |
| Collapse or expand the vertical sidebar | Ctrl + Alt + B |
| Search tabs | Ctrl + Shift + A |
| Open Memory saver | Ctrl + Shift + U |
| Focus search in Memory saver | Ctrl + F |
| Manage tab groups outside the Find bar | Ctrl + Shift + G |
| Search tabs or undo a group change in Tab groups | Ctrl + F, Ctrl + Z |
| Open the command palette | Ctrl + K |
| Start or exit split view | Ctrl + Shift + S |
| Resize or center a focused split divider | ← / → or Home |
| Switch pane | F6 |
| Mute or unmute | Ctrl + Shift + M |
| Toggle Media controls | Ctrl + Shift + I |
| Search the player list | Ctrl + F |
| Play or pause the focused player | Space |
| Skip ten seconds with the player focused | Left or Right |
| Move a tab | Ctrl + Shift + Page Up or Page Down |
| Cycle forward or back in the [tab switcher](#tab-switcher) | Ctrl + Tab, Ctrl + Shift + Tab. Release Ctrl to switch or press Esc to cancel |
| Switch immediately to the previous or next tab in tab order | Ctrl + Page Up, Ctrl + Page Down |
| Navigate the tab switcher grid | Arrows, Home, End, Page Up, Page Down |
| Select a tab | Ctrl + 1 through 8, Ctrl + 9 for last |
| Navigate back or forward | Alt + Left, Alt + Right |
| Search this tab’s Back and Forward entries | Ctrl + Alt + H |
| Jump to a visit in Tab history | Up or Down, Enter |
| Branch to a new tab, split view or background tab | Alt + Enter, Shift + Enter, Ctrl + Enter |
| Reload or stop | Ctrl + R, F5 |
| Find in page or refocus the Find field | Ctrl + F |
| Find text across loaded tabs in this Space | Ctrl + Shift + F |
| Move between search results and open a tab | Up or Down, Enter |
| Next or previous match in the Find bar | F3 or Ctrl + G, add Shift for previous |
| Toggle a bookmark, open the library | Ctrl + D, Ctrl + B |
| Focus search in Bookmarks | Ctrl + F |
| Undo the last library change outside a text field | Ctrl + Z |
| History, downloads | Ctrl + H, Ctrl + J |
| Search History, undo a removal | Ctrl + F, Ctrl + Z |
| Open a History result in a new tab or split | Alt + Enter, Shift + Enter |
| Search downloads, clear query | Ctrl + F, Esc |
| Passwords | Ctrl + Shift + P |
| Customize | Ctrl + , |
| Zoom one tab in, out or back to its saved size | Ctrl + Plus, Ctrl + Minus, Ctrl + 0 |
| Dismiss panel | Esc |

## Passwords

Open **Passwords** with the key icon. Create a unique master passphrase of at least 15 characters. Keep it safe. The vault also depends on your Windows account and profile, and there is no recovery feature.

Choose **Add login** and enter an HTTPS site, username and password. The dice button generates a 24-character password. On the matching sign-in page, unlock the vault and check the full site address on the **Fill** button before clicking. Elysium never automatically saves or submits passwords. Some multi-step sign-in forms are incompatible.

## Development

| Command | Purpose |
| --- | --- |
| `pnpm typecheck` | Check the TypeScript sources |
| `pnpm test` | Run unit tests for browser behavior, storage, encryption, preferences, site rules, layouts, crop geometry and redacted pixels |
| `pnpm test:memory` | Compare private memory across Elysium processes before and after sleeping eight of nine local test pages on an isolated Windows desktop. Results vary by machine and load |
| `pnpm smoke` | Exercise the browser on isolated Windows desktops, including live tabs, downloads, the vault, filtering, restart behavior, Private, print preview, page capture, saved sessions, text search across tabs, picture backgrounds, Reader highlights, custom search engines and media playback |
| `pnpm filters:update` | Refresh and compile both upstream lists. Review the [filter attribution and update notes](filters/README.md) |
| `pnpm build` | Bundle the renderer and Electron code in `dist` |
| `pnpm package:win` | Assemble a Windows folder with archive integrity verification |

Set `$env:ELYSIUM_NETWORK_TEST='1'` before `pnpm smoke` to include a request to example.com. The Windows smoke suite first verifies a hidden window on a temporary [Win32 desktop](https://learn.microsoft.com/en-us/windows/win32/winstation/desktops). Each test launch uses a separate desktop and disposable browser profile. Windows checks each test window’s desktop before the window is shown. If isolation is unavailable, the run stops. The suite never switches your active desktop.

Tab switcher tests send key presses and releases to the focused browser or page. They check quick taps, repeated cycling, cancellation, draft text and selection, split panes, multiple Spaces and Private. A local page counts requests to verify that passing over a sleeping tab leaves it asleep. The separate memory test cycles through eight sleeping tabs and checks that only the original page stays loaded.

Site icon tests compare the rendered pixels of two icons on the same origin, inspect local HTTP requests and exercise dynamic changes, redirects, embedded frames and a delayed response after navigation. Editor tests cover pinned and grouped tabs, bookmark and shortcut updates, keyboard controls, settings write failures, restart and Private isolation.

Element picker tests use local pages to check selection, scrolling, preview and cancellation, including at 150% display scaling and 150% page zoom. Split view tests check that preview stays in one pane and that switching panes cancels it. Other tests cover pages replacing a selection, password fields appearing later, saved rule changes in other tabs, site exceptions, failed writes, restart and Private cleanup.

Keyboard tests record and launch all 54 supported combinations on an isolated Windows desktop. They also check conflicts, simulate a failed save and restart with a disposable profile. Local sites check that unassigned keys reach the page, remapped actions work on live tabs and a link preview keeps page tools away from the original tab.

Tab cleanup tests check duplicate selection, idle thresholds, context menus, filtering, keyboard focus and the compact layout. Local pages navigate, receive edits after review and ask to stay open. The tests verify tab order, native view counts, Private isolation and restoration of the reading position and navigation history after undo.

Link preview tests use local pages to check hover requests, ad blocking, failed loads, download cancellation and Private storage. They compare the live browser views, drafts, scroll positions, page requests and Back history before and after keeping a preview. They also check the native page bounds at 100% and 150% display scaling and with an existing split.

Tab history tests use local pages with repeated addresses. They check the native Back and Forward lists after jumping, branching, duplicating and reopening tabs. They also check request counts, draft isolation, sleeping tabs, Private and stale selections. Tests simulate the Windows Back and Forward commands in the app.

Bookmarks bar tests cover nested folders, search, overflow, link gestures, keyboard and drag reordering, undo and Private. They compare native page bounds with the visible browser controls during split view, Find, address suggestions and full screen. Local pages track visits so browsing the library can be checked for unexpected requests.

Toolbar tests exercise menu pins, drag and keyboard reordering, empty and full layouts, restart, Private and recovery after a failed save. They resize the window down to 800 × 540 and check that editing the layout preserves split panes and an unfinished form.

Media tests use silent audio and muted video, including live canvas streams. They cover dragging through a refresh, keyboard seeking, replay, filtered pause, Space changes, replaced players, page reloads, sleeping tabs and Private.

Search engine tests use local responses to check for unexpected requests while typing or previewing. They cover keyboard completion, selection menus, split searches, restart behavior, failed writes and ending Private.

Reader tests drag across formatted text, save notes, reopen articles offline and search several sources. They also cover older articles, Private, changed live pages and a save interrupted by closing Reader. The quote test replaces the system clipboard with a test double.

Background tests use color swatches in disposable profiles and simulate the file picker. They check image conversion, keyboard and pointer positioning, the compact layout, switching Spaces during an import, Private and restarting without the original picture.

Find across tabs tests check for unwanted requests, tab wakeups and scroll changes. They exercise keyboard navigation, case sensitivity, search during reloads, omitted content and isolation across regular Spaces and Private.

Saved session tests use local pages and a disposable profile. They check protected files across restarts, count requests during previews and restores, and verify that adding tabs preserves a live split and an unfinished draft. They also cover damaged files, changed addresses and Private browsing.

Site controls tests use local pages with no sound or moving content. They check actual zoom and mute settings in background tabs, read computed CSS durations, and cover restarts, failed writes, Private sessions and navigation while a panel is open.

The page capture tests use local HTML and CSS fixtures. They sample actual PNG pixels after cropping and redaction, check split panes and scrolled pages, and exercise 100% and 150% display scaling. The tests intercept the image clipboard write and file picker. Saved PNGs go into a disposable test folder.

The print tests use real Chromium PDFs and local sample pages. They verify the rendered preview and compare saved bytes with the selected PDF. The Windows file picker and printer are simulated, so the suite never sends a physical print job.

The launcher builds a test-only helper under `.tmp` using the 64-bit .NET Framework C# compiler included on this Windows 11 setup. The helper is excluded from packaged builds. `pnpm start` still opens the browser normally.

The main process owns native tabs, site permissions, storage and vault operations. The trusted interface uses a local protocol and a restricted bridge. Site tabs use separate sandboxed WebContentsViews. The browser uses a single window. The focused site can request full screen after a user action. Elysium denies other site permission requests, including camera, location and microphone. See [Site access](SECURITY.md#site-access) for details. Some sites may require features this version lacks.

## Earlier previews

[View the 0.30.0 source](https://github.com/IGotMikuPoster/Elysium/tree/2b29b3105c17e178a56e4447455e1208d3f7bc5e) for automatic website icons and custom site badges.

[View the 0.29.0 source](https://github.com/IGotMikuPoster/Elysium/tree/d5bc1f968caee90829fef3a4e5d15a6c8ac78bd5) for the element picker, preview and per-site hiding rules.

[View the 0.28.0 source](https://github.com/IGotMikuPoster/Elysium/tree/623216e6e0a6bc3ddaf84eedd0a6ccdc38fe3a37) for customizable keyboard shortcuts and conflict handling.

[View the 0.27.0 source](https://github.com/IGotMikuPoster/Elysium/tree/1bbbad173faf19df78708a737670ec5acbe42c5a) for duplicate detection, tab cleanup and batch undo.

[View the 0.26.0 source](https://github.com/IGotMikuPoster/Elysium/tree/adf0e5de5a8c01b9435c76aea7dbf2ef9341eca5) for link previews and keeping a live page in a tab or split.

[View the 0.25.0 source](https://github.com/IGotMikuPoster/Elysium/tree/1a5066c289dce1e2748eefffafd87bdbe936bc2b) for searchable tab history, branching and navigation recovery.

[View the 0.24.0 source](https://github.com/IGotMikuPoster/Elysium/tree/b439f9668f8a1e2dab66598a50b26491ffab23aa) for the bookmarks bar, favorite shortcuts and folder menus.

[View the 0.23.0 source](https://github.com/IGotMikuPoster/Elysium/tree/05d9951715565a60c0a4fd9a3c40a7dd0e6cdfd4) for toolbar presets, custom tool order and menu pins.

[View the 0.22.0 source](https://github.com/IGotMikuPoster/Elysium/tree/8199a83ccca8673a8c922ec6f526e892f371eb2d) for media controls across tabs and Spaces.

[View the 0.21.0 source](https://github.com/IGotMikuPoster/Elysium/tree/2059226081b9e0bdda509eddfdeb2978117eb82c) for custom search engines, shortcuts and selection searches.

[View the 0.20.0 source](https://github.com/IGotMikuPoster/Elysium/tree/7998e7cbba6432223ac65b8aaaf89fadb7b19788) for Reader highlights, notes and local search across saved articles.

[View the 0.19.0 source](https://github.com/IGotMikuPoster/Elysium/tree/e2a0fd4f966b0d8234f8a18a6d591783ade9b52e) for local new tab pictures and matching color themes.

[View the 0.18.0 source](https://github.com/IGotMikuPoster/Elysium/tree/21f0f9614e1c8d56cfce2339a80356116df68078) for text search across loaded tabs and improvements to Find in page.

[View the 0.17.0 source](https://github.com/IGotMikuPoster/Elysium/tree/d0afb84099738b48c552909907e226f52736a8f4) for named saved sessions, selective restores and protected layout storage.

[View the 0.16.0 source](https://github.com/IGotMikuPoster/Elysium/tree/2e2763b9385dac90d3dccde7b9cd41d81f510a8f) for visible and full-page capture with cropping and redaction.

[View the 0.15.0 source](https://github.com/IGotMikuPoster/Elysium/tree/7ed18e425435a878896aa902c6adde77d683a0f2) for Site controls, per-tab zoom and keyboard focus fixes.

[View the 0.14.0 source](https://github.com/IGotMikuPoster/Elysium/tree/eda5cecf7fce2ded9ebf3619befbad940320c2b4) for print preview, page ranges and PDF export.

[View the 0.13.0 source](https://github.com/IGotMikuPoster/Elysium/tree/d48a4afbf6f1b38fb811296652c9c88431d6f90f) for Memory saver, per-Space sleep timers and live memory estimates.

[View the 0.12.0 source](https://github.com/IGotMikuPoster/Elysium/tree/66dd4d3bb90ea84eca3033b48d11e2888ad7f84c) for F11, full screen video and the temporary site address strip.

[View the 0.11.0 source](https://github.com/IGotMikuPoster/Elysium/tree/66dc003ecc9030fcbda28d8486dc6af90b6582e6) for the custom theme editor, live preview and 12 color presets.

[View the 0.10.0 source](https://github.com/IGotMikuPoster/Elysium/tree/73d7fab75d8a7d1ddb24902e47631582bb44ce62) for the history timeline, optional history retention and individual tab recovery.

[View the 0.9.0 source](https://github.com/IGotMikuPoster/Elysium/tree/39ed6e6ed45eff9f731ea22948402da723d82720) for the download manager, live transfer controls and right-click saving.

[View the 0.8.0 source](https://github.com/IGotMikuPoster/Elysium/tree/97a5d7419183721bdad82ae3370c270aa4b04829) for the first resizable vertical tabs and sidebar filters.

[View the 0.7.0 source](https://github.com/IGotMikuPoster/Elysium/tree/3882da474602e4b3c6607608de8939f3a9adcf09) for the first tab groups, automatic grouping by site and opening bookmark folders as groups.

[View the 0.6.0 source](https://github.com/IGotMikuPoster/Elysium/tree/339f5d73671893d118a9e34094cea45f6edf092e) for the first bookmark manager, HTML import and export, and favorite shortcuts.

[View the 0.5.0 source](https://github.com/IGotMikuPoster/Elysium/tree/604d2e03495ede4cbbffdf1c01f4fe8455530591) for the first Reader mode and offline reading list.

[View the 0.4.0 source](https://github.com/IGotMikuPoster/Elysium/tree/f82024ee988598df86ae696ab21f8fff99aba6d0) for the first local address suggestions, instant answers and isolated Windows test desktops.

[View the 0.3.0 source](https://github.com/IGotMikuPoster/Elysium/tree/f8682528ff9d57f976401c1265f05bd78a7653a8) for the first Spaces, Private and Windows-protected session restore.

[View the 0.2.0 source](https://github.com/IGotMikuPoster/Elysium/tree/25399df3aa4a317041fd5ad2fe4588c6c760419b) for the first tab canvas, split view and built-in ad blocker.

### Elysium 0.1.0

[Browse the original Windows preview](https://github.com/IGotMikuPoster/Elysium/tree/fc5687ac0f3aedc5d2bbe3cb4c7e32dba72028eb) or [download its source as a ZIP](https://github.com/IGotMikuPoster/Elysium/archive/fc5687ac0f3aedc5d2bbe3cb4c7e32dba72028eb.zip). Both links stay on version 0.1.0 as development continues on `main`.

## Design

The new tab page uses CSS colors, a vector mark, Manrope, Lucide icons and Simple Icons site marks. Backgrounds are optional and use pictures you supply. There is no bundled artwork collection. Brand names and marks belong to their respective owners.
