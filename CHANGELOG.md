# Changelog

Versions follow [semantic versioning](https://semver.org) with an `-alpha` suffix. Before 1.0,
the middle number goes up with new features and the last one with fixes.

Write each user-visible change under _Unreleased_, for the people who use the browser. The
release turns that section into the next version, and its text becomes the notes of the
GitHub release and of the update dialog in the app.

## Unreleased

## 0.35.1-alpha - 2026-12-31

- Downloaded files are now marked as coming from the internet, so macOS checks them with Gatekeeper the first time you open them, just like other browsers do.

## 0.35.0-alpha - 2026-12-29

- A one-time message explains how to support AwesomeB with a star on GitHub. Once you close it, it does not appear again.

## 0.34.2-alpha - 2026-12-29

- The browser responds faster: suspending tabs and desktops, switching tabs or desktops, and moving, opening and closing tabs keep the interface busy for much less time, above all when you have many tabs and a long history.
- The new tab dialog, the command palette and the other dialogs open about twice as fast.

## 0.34.1-alpha - 2026-12-29

- Extension popups now close when you open or switch to another tab or desktop, instead of staying open behind the page.

## 0.34.0-alpha - 2026-12-28

- New Help menu to open the documentation and the new changelog page, where you can see what has changed in each version. You can also open them from the command palette, and the changelog from the About window.

## 0.33.0-alpha - 2026-12-27

- Drag bookmarks and folders on the bookmarks page to move them to another folder or to change their order.
- The bookmarks page adapts better to narrow windows and split views, and the menu of the settings and library pages shrinks to icons to leave more room for the content.
- Import your bookmarks from Chrome, Firefox, Safari, Brave, Edge and other browsers installed on your computer, or from an HTML file. Use the new Import button on the bookmarks page, or the new step of the welcome screen the first time you open AwesomeB.
- New bookmarks bar below the address bar, with the bookmarks and folders of the _Bookmarks bar_ folder. It is hidden by default: show it from the Bookmarks menu or with `Cmd+Shift+B` on macOS or `Ctrl+Shift+B` on Windows and Linux.
- Bookmarks are now organized like in Chrome, in two fixed folders: _Bookmarks bar_ and _Other bookmarks_. The bookmarks you already had are moved to _Other bookmarks_, with the same folders and order.

## 0.32.0-alpha - 2026-12-27

- Bookmark sync extensions such as floccus now work: they can reach your server without the "Missing permissions" error, and create, edit, move and delete bookmarks, also in the background.
- Extensions can now manage tabs, windows and tab groups, where each group is a desktop with a name. They can also sign in to online services, show a badge on their icon and ask you for optional permissions, such as history or notifications.
- Extension popups open faster and always fit their content, up to the same maximum size as in Chrome.
- Open the Chrome Web Store from a link at the top of the extensions page.

## 0.31.1-alpha - 2026-12-26

- Enforce sandboxing across all browser windows, tabs and popups.
- Sign and notarize the macOS disk image so Gatekeeper can verify it offline.

## 0.31.0-alpha - 2026-12-25

- Move the mouse over the collapsed left panel to show it in full on top of the website, without resizing it. You can turn it off in the general settings.

## 0.30.0-alpha - 2026-12-23

- New History menu with the last pages you visited, the recently closed tabs and the full history, which you can also open with `Cmd+Y` on macOS or `Ctrl+H` on Windows and Linux.
- New animated welcome screen: a living aurora draws the logo, and you can pick your search engine with one click instead of typing its URL.

## 0.29.0-alpha - 2026-12-22

- Themes have their own section on the extensions page, separate from the other extensions.
- Open the extensions page from the new Tools menu.
- Fix a website being able to run code in the browser interface through its page title, when hovering its tab or listing the tab marks.
- Show the address bar as not secure on `http` pages and on pages whose invalid certificate you accepted.
- Fix websites reading your installed fonts or knowing when you are away from the computer without permission.
- Ask for permission for each external application a website wants to open, instead of once for all of them.
- Check downloads started from pop-up windows against Safe Browsing and show them in the downloads list.
- Block websites from opening AwesomeB's internal pages, private extension pages and `data:` pages in a new tab.
- Permission requests can no longer be accepted by accident with a key press right as they appear.
- Ignore oversized website icons, and decode them in an isolated process.
- Harden the browser interface so that it never runs injected scripts.
- Ask for permission before a website connects to your computer or to other devices on your local network.
- Ask where to save each file before downloading it. You can turn this off in the general settings to save files without asking.

## 0.28.1-alpha - 2026-12-21

- The certificate information dialog keeps its size while loading and shows who issued the certificate, when it expires and its SHA-256 fingerprint.

## 0.28.0-alpha - 2026-12-21

- Clear the cookies, storage and cache of a website from the command palette or the lock icon in the address bar.
- Fix private tabs granting camera, microphone, location and other permissions to websites without asking.
- Fix websites opening local files or other non-web addresses as a tab preview without an Alt-click.
- Fix extensions reading cookies without the cookies permission or from private tabs.
- Ask before letting websites read the clipboard or show notifications.
- Ask before sharing your screen on systems without a screen picker.
- Hide the names of your cameras and microphones from websites you haven't allowed to use them.
- Store cookies encrypted on disk and stop other programs from running code inside AwesomeB.
- Block downloads that come from dangerous websites.
- Check pop-up windows against Safe Browsing, show their website in the title bar and open their own pop-ups as tabs.
- Keep permissions you grant to a secure website from applying to its insecure version, and ask before giving embedded content access to its storage.
- Hide the address and title of your tabs from extensions without permission to see them, and keep extensions away from private tabs.
- Fix passkeys letting a site use the credentials of a shared hosting domain such as github.io.
- Stop local HTML files you open in AwesomeB from reading other files on your computer.

## 0.27.5-alpha - 2026-12-20

- Fix the white flash when opening settings, history, bookmarks and other internal pages with a dark theme.

## 0.27.4-alpha - 2026-12-20

- Fix the search on the debug page, which stopped working for views with preload scripts.

## 0.27.3-alpha - 2026-12-18

- Add an aggressive mode so AwesomeB shortcuts take priority over websites.

## 0.27.2-alpha - 2026-12-18

- Show the visit time of each entry in the tab history menu.

## 0.27.1-alpha - 2026-12-18

- Point contextual menus and tooltips at the element that opened them.
- Separate the pinned URL entry in the tab contextual menu.
- Chrome version updated to 156.0.8078.159.

## 0.27.0-alpha - 2026-12-17

- Show the tab history when holding the back or forward button.
- Add a sidebar widget to control the microphone and camera of a call.

## 0.26.0-alpha - 2026-12-17

- Add an optional pinned URL that tabs open when they resume.

## 0.25.4-alpha - 2026-12-17

- Chrome version updated to 156.0.8078.157.

## 0.25.3-alpha - 2026-12-16

- Tint the default favicon with the theme text color.

## 0.25.2-alpha - 2026-12-15

- Show tab favicons in the tab search picker.

## 0.25.1-alpha - 2026-12-14

- Stop flagging a tab shown in the floating window as requiring attention.

## 0.25.0-alpha - 2026-12-14

- Keep a tab visible on all desktops in a floating window.
- Close the tab tooltip when a suspended tab is reactivated.

## 0.24.3-alpha - 2026-12-14

- Split two tabs by dragging one onto another in the sidebar.
- Stop loading and clean up tab state when suspending or closing a tab.

## 0.24.2-alpha - 2026-12-13

- Reorder split tab views when tabs are reordered in the sidebar.

## 0.24.1-alpha - 2026-12-13

- Resize split tabs by dragging the gap between them.
- Show the download button on the install page again.
- Show download counts in the README.
- Refresh the README with features, download info and contributing guide.

## 0.24.0-alpha - 2026-12-13

- Show the app logo in internal pages and center their content.
- Warn before opening phishing sites and links that imitate other domains.

## 0.23.1-alpha - 2026-12-13

- Ask macOS for location access so websites can get your position.

## 0.23.0-alpha - 2026-12-13

- Make the sidebar width resizable.
- Apply profile changes without restarting the browser.
- Show profile and destination on a single page in the new tab modal.
- Redesign the internal pages with a shared layout and sidebar navigation.
- Bring every modal to the new tab design with consistent spacing and keyboard.
- Align the edit URL modal with the URL bar and even out the new tab modal padding.
- Keep internal pages from navigating to external sites.
- Make passkeys spec-compliant and prepare macOS signing for the web-browser entitlement.

## 0.22.2-alpha - 2026-12-11

- Apply the UI theme to the extensions page.

## 0.22.1-alpha - 2026-12-11

- Switch to other desktops from the protected desktop lock screen.

## 0.22.0-alpha - 2026-12-11

- Protect desktops with a password.

## 0.21.0-alpha - 2026-12-11

- Support Chrome Web Store themes as desktop themes.

## 0.20.2-alpha - 2026-12-09

- Add padding to sidebar and URL bar buttons.

## 0.20.1-alpha - 2026-12-09

- Refine window spacing, icon sizes and the blue theme.

## 0.20.0-alpha - 2026-12-09

- Install extensions from the Chrome Web Store.
- Add Open File option to the File menu.
- Show Add to AwesomeB instead of Add to Chrome in the Chrome Web Store.
- Apply saved custom shortcuts to the application menu.

## 0.19.8-alpha - 2026-12-07

- Animate the active desktop background as a water drop when switching desktops.

## 0.19.7-alpha - 2026-12-06

- Clean up expired and orphaned favicons on startup.

## 0.19.6-alpha - 2026-12-06

- Select the previous tab instantly when closing a tab in large sessions.

## 0.19.5-alpha - 2026-12-06

- Fix YouTube videos staying black or showing ads with the ad blocker on.
- Stop writing debug logs to file in packaged builds.

## 0.19.4-alpha - 2026-12-04

- Chrome version updated to 156.0.8078.129.

## 0.19.3-alpha - 2026-11-27

- Increase tab emoji size in the sidebar.

## 0.19.2-alpha - 2026-11-26

- Fix emoji input color and add an arrow.

## 0.19.1-alpha - 2026-11-26

- Fix emojo style global.

## 0.19.0-alpha - 2026-11-26

- Set a custom emoji on tabs, replacing the favicon.

## 0.18.3-alpha - 2026-11-26

- Show a text link when child tabs are collapsed.

## 0.18.2-alpha - 2026-11-25

- Add breathing room between sidebar children, highlights and tags.

## 0.18.1-alpha - 2026-11-25

- Show all changelogs since the current version in the update modal.

## 0.18.0-alpha - 2026-11-25

- Add a built-in ad blocker with a switch in general settings.
- Let AI agents drive AwesomeB over the DevTools Protocol.
- Chrome version updated to 156.0.8078.109.

## 0.17.4-alpha - 2026-11-24

- Stop duplicating tabs when dragging one into a parent container.

## 0.17.3-alpha - 2026-11-24

- Soften the child tab collapse bracket in the sidebar.

## 0.17.2-alpha - 2026-11-23

- Extend the child tab collapse bracket to the right margin of the sidebar.

## 0.17.1-alpha - 2026-11-23

- Replace the child tab collapse text link with a clickable bracket.

## 0.17.0-alpha - 2026-11-22

- Add a tag system for tabs.

## 0.16.0-alpha - 2026-11-21

- Drag desktops in the sidebar to swap their positions.
- Drag tabs in the sidebar to reorder them and change their hierarchy.
- Add Check for Updates to the app menu.
- Select the previous tab immediately when closing a tab.

## 0.15.15-alpha - 2026-11-19

- Select the find-in-page query text when re-opening the bar with Cmd+F.

## 0.15.14-alpha - 2026-11-16

- Animate tooltip appearance with a subtle motion.
- Fix npm warnings and Electron startup in the dev script.

## 0.15.13-alpha - 2026-11-15

- Animate the layout transition when the sidebar collapses.
- Update Chrome to 156.0.8078.100.

## 0.15.12-alpha - 2026-11-13

- Updated Chrome to 156.0.8078.96.
- Keep parent tab selected when closing child tabs.

## 0.15.11-alpha - 2026-11-04

- Updated Chrome to 156.0.8078.80.
- Updated Node.js to 24.22.2.

## 0.15.10-alpha - 2026-10-31

- Upgrade Chrome version to 156.0.8078.75.

## 0.15.9-alpha - 2026-10-30

- Fix security vulnerabilities.

## 0.15.8-alpha - 2026-10-27

- Chrome version upgrade to 156.0.8078.49.

## 0.15.7-alpha - 2026-10-22

- Hide the copy to clipboard button.

## 0.15.6-alpha - 2026-10-22

- Copy a bookmark URL to the clipboard.
- Prevent open tabs in the internal partition.
- Hide the refresh button when sidebar is collapsed.
- Place duplicated tab next to the tab it copies.

## 0.15.5-alpha - 2026-10-21

- Update Chrome version to 156.0.8078.48.
- Add more options for duplicating a tab.

## 0.15.3-alpha - 2026-10-20

- Improve the layout of the toggle sidebar button.
- Add Move to split entry to the tab context menu.
- Implement Move as child entry in the tab context menu.

## 0.15.2-alpha - 2026-10-17

- Improve tooltip border contrast.

## 0.15.1-alpha - 2026-10-16

- Anchor sidebar tab tooltips to the sidebar and harden window lifecycle.

## 0.15.0-alpha - 2026-10-16

- Chrome version updated to 152.0.7977.167.
- Add custom tooltip system with singleton guarantee and idempotent show/hide.

## 0.14.28-alpha - 2026-10-12

- Show AwesomeB badge for internal pages in the URL bar.

## 0.14.27-alpha - 2026-10-12

- Remove broken permission check handler.

## 0.14.26-alpha - 2026-10-09

- Apply configured UI theme to history page.

## 0.14.25-alpha - 2026-10-09

- Render HTML markup in tab fail-load error page.
- Restore main container frame after closing the last tab.

## 0.14.24-alpha - 2026-10-09

- Preserve selected folder when deleting a bookmark.

## 0.14.23-alpha - 2026-10-08

- Improve default sidebar favicon icon.

## 0.14.22-alpha - 2026-10-08

- Make desktop active-tab indicator count child tab containers.
- Persist favicons for suspended tabs on restart.

## 0.14.21-alpha - 2026-10-08

- Move favicons to a dedicated cache file with expiration TTL.

## 0.14.20-alpha - 2026-10-06

- Unify padding on selected and hovered sidebar tab items.

## 0.14.19-alpha - 2026-10-05

- Click-to-toggle children collapse in sidebar header.

## 0.14.18-alpha - 2026-10-05

- Show dashed border around split child tab containers.

## 0.14.17-alpha - 2026-10-04

- Add option to detach a child tab container from its parent.

## 0.14.16-alpha - 2026-10-03

- Fix desktop indicator showing closed tabs as active.

## 0.14.15-alpha - 2026-10-03

- Hide shortcut hints when tabs are visible and refresh split view bounds.
- Handle missing extension files gracefully on load.
- Disable sidebar drag while contextual modal is open so popups stay interactive.

## 0.14.14-alpha - 2026-10-02

- Auto-grant storage-access in standard mode and route permission checks through the configured policy.

## 0.14.13-alpha - 2026-10-02

- Add extra horizontal margin for favicons in collapsed sidebar.

## 0.14.12-alpha - 2026-10-01

- Move sidebar and URL bar into the main window to fix white pixel artifacts on maximize.
- Restore update button in sidebar after layout migration to window.

## 0.14.10-alpha - 2026-09-24

- Notify extensions of bookmark changes and expose working chrome.bookmarks API.
- Show Chrome version in the About window.

## 0.14.8-alpha - 2026-09-19

- Limit extension popup resizing to prevent infinite growth.

## 0.14.7-alpha - 2026-09-18

- Improve extension APIs and service worker stability.
- Preserve tab position when changing profile.
- Keep newly selected tabs visible in the sidebar.

## 0.14.6-alpha - 2026-09-16

- Add a manual command to check for updates.
- Rename the command visibility predicate to visible.
- Refine hover and desktop selection transitions.

## 0.14.5-alpha - 2026-09-16

- Highlight bookmark rows on action hover.
- Keep Tab Switcher ordered by most recent access.

## 0.14.4-alpha - 2026-09-15

- Preserve the active tab dotted border.

## 0.14.3-alpha - 2026-09-15

- Improve browser window rendering and shortcut hints.

## 0.14.2-alpha - 2026-09-15

- Use i18next directly in the browser preload.

## 0.14.1-alpha - 2026-09-14

- Queue multiple permission requests from a single site.

## 0.14.0-alpha - 2026-09-13

- Allow running multiple tagged AwesomeB instances side by side.
- Speed up tab management, sidebar rendering, and config access.
- Increase tab name maximum length from 20 to 50 characters.
- Improve pagination indicator in paginated modals.

## 0.13.2-alpha - 2026-09-09

- Fix Print command being hidden without navigation history.

## 0.13.1-alpha - 2026-09-09

- Chrome version updated to 152.0.7977.78.
- Add option to save desktop tabs to bookmarks from the context menu.
- Open local files and external URLs in a new tab when launched externally.
- Fix macOS build failure on GitHub Actions.
- Replace static clsx calls with plain class strings in the renderer.

## 0.12.1-alpha - 2026-09-04

- Chrome version updated to 152.0.7977.76.

## 0.12.0-alpha - 2026-09-03

- Preserve child tab lineage when opening target=_blank links.
- Add manage bookmarks command.
- Add view page source command.
- Fix docs deploy unresolved import of shortcuts util.
- Reduce icon button hover opacity to prevent hiding sidebar elements.
- Fix favicon disappearing when server returns an HTML page instead of an image.

## 0.11.0-alpha - 2026-09-02

**Breaking change:** The previous keyboard map was incorrect. If you use an **ANSI** keyboard, after updating to this version you must go to **Settings → keyboard** and select the **ANSI** map manually. The old generic map is not migrated automatically.

- Chrome version updated to 152.0.7977.65.
- Rebuild bookmark management page with Virtual DOM and improved design.
- Add generic-ansi keyboard map and render shortcut tables per map/OS in docs.
- Pass tabId to config when opening find-in-page.

## 0.10.2-alpha - 2026-08-31

- Cache i18n translations in the preload bridge to fix slow tab switching.

## 0.10.1-alpha - 2026-08-30

- Fix docs deploy by including i18n locales in sparse checkout.
- Remove duplicate root keys in i18n pages.json.

## 0.10.0-alpha - 2026-08-30

- Update Chrome version to 152.0.7977.54.
- Add basic i18n for application menus with English, Spanish and Catalan.
- Translate targets entities and context menus.
- Translate all commands with English, Spanish and Catalan support.
- Translate all remaining renderer pages to en/es/ca.
- Extract notifications namespace and fix untranslated UI strings.
- Update documentation and i18n translations.
- Add i18n documentation and TRANSLATORS.md guide.
- Play a bounce animation on the downloads icon when a download completes.
- Keep find-in-page view visible on split view when tab loses focus.
- Guard against undefined webContents in update-target-url handler.

## 0.9.5-alpha - 2026-08-21

- Format download date in downloads page.
- Make modal list rows fully clickable.
- Ignore closed tabs when enforcing the split view tab limit.

## 0.9.4-alpha - 2026-08-19

- Invert default favicon color.

## 0.9.3-alpha - 2026-08-18

- Show copied URL in clipboard notification.

## 0.9.2-alpha - 2026-08-18

- Show current zoom percentage on the Zoom Reset menu item.

## 0.9.1-alpha - 2026-08-17

- Debounce main menu refresh and cache bookmarks submenu.

## 0.9.0-alpha - 2026-08-17

- Add copy version button to clipboard on About page.
- Align collapse button when sidebar is collapsed.
- Reset tab eventsRegistered flag on close to allow re-registration.

## 0.8.1-alpha - 2026-08-14

- Align child favicons with parent when sidebar is collapsed.
- Show only active download count in sidebar badge.
- Add download button to install pages.
