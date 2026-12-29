# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **See also**: `AGENTS.md` is the canonical, tool-agnostic doc for any AI coding
> assistant working in this repo. It contains the full architecture overview and
> the mandatory `🤖 AI Agent Rules` (no auto-commit, PR title format). The
> shortcuts below are duplicated here so Claude Code has them at hand without
> loading the 1400-line AGENTS.md on every session.

## Changelog

Every feature or fix PR adds a user-facing line under `## Unreleased` in `CHANGELOG.md` (see `AGENTS.md` → Changelog). That section becomes the GitHub release notes and the update dialog text; the `changelog-check` workflow fails feature/fix branches without an entry unless the PR has the `skip-changelog` label.

## Commands

```bash
pnpm dev              # Start dev server (Astro renderer + Electron main + preloads, watch mode)
pnpm tscheck          # Type-check both main/preload (tsconfig.node.json) and renderer (tsconfig.renderer.json)
pnpm test             # Run vitest
pnpm test run -- src/main/core/browser/browser.test.ts   # Run a single test file
pnpm lint             # oxlint (type-aware)
pnpm format           # oxfmt
```

Pre-commit hooks (husky + lint-staged) run tscheck → vitest → oxlint → oxfmt on every commit.

## Architecture

Three isolated layers:

```
src/main/       — Electron main process (Node.js)
src/preload/    — Context-isolated IPC bridges
src/renderer/   — Astro/Tailwind UI (browser context)
src/shared/     — Types shared across all layers
```

### Model hierarchy

`Browser → Window → Desktop → TabContainer → Tab`

- **Browser** (`src/main/core/browser/`): root singleton. Owns windows, extensions, downloads. Entry point for commands and URL opening.
- **Window**: wraps `BrowserWindow`. Owns UI views (sidebar, urlbar, modals) and desktops.
- **Desktop**: workspace / tab group. Owns tab containers and theme.
- **TabContainer**: split-pane slot. Owns one or more Tabs.
- **Tab**: wraps a `WebContentsView`. Has URL, title, favicon, partition, findInPage, webauth, etc.

The IPC context tuple `IWinDesConTab` (from `src/shared/types/browser.ts`) carries the resolved Window + Desktop + TabContainer + Tab — handlers get this from checkers rather than resolving IDs themselves.

### IPC pattern

All IPC handlers are registered in `src/main/index.ts` and implemented in `src/main/core/*/ipc.ts` using `createHandler` from `src/main/utils/ipc.ts`:

```typescript
createHandler<{ event: IpcMainInvokeEvent; win: Window; tab: IWinDesConTab }>(
  'channel:name',
  'handle',   // or 'on' for fire-and-forget
  browser,
  [windowChecker, viewChecker.bind(null, ['sidebar']), tabChecker],
  async ({ win, tab }) => { ... }
)
```

`createHandler` spreads the raw IPC arg object and adds `event`, then runs checkers in order. Each checker resolves context and merges it into `args` (e.g. `windowChecker` adds `win: Window`, `tabChecker` adds `tab: IWinDesConTab`). A checker returning `null` aborts the handler. Checker groups (arrays) are OR-logic.

The renderer calls IPC via the `ab*` globals exposed by `browser.preload.ts` (e.g. `window.abTabs.create()`).

### Preloads

**`browser.preload.ts`** — injected into all UI views (sidebar, urlbar, modals). Exposes `window.abModal`, `abEntities`, `abCommands`, `abDesktops`, `abWindow`, `abTabs`, `abDownloads`, etc. via `contextBridge.exposeInMainWorld`.

**`tab.preload.ts`** — injected into web content (the actual browser tabs). Minimal by design:

- `iniAnchors()` — intercepts `<a>` link navigation
- `iniPrompts()` — intercepts `alert/confirm/prompt` → routes to main
- `iniWebAuth()` — intercepts `navigator.credentials` → routes to `electron-webauthn` via IPC

### Renderer (Astro)

Pages in `src/renderer/pages/` are loaded as Electron views. They import components from `src/renderer/components/` and communicate back to main via the `window.ab*` globals. There is no SPA routing — each page is a separate Astro build output loaded into a dedicated `WebContentsView`.

## TypeScript path aliases

| Alias | Resolves to      | Used in                 |
| ----- | ---------------- | ----------------------- |
| `@/*` | `src/main/*`     | main, preload           |
| `~/*` | `src/shared/*`   | main, preload, renderer |
| `#/*` | `src/renderer/*` | renderer only           |

## WebAuthn

`src/preload/tab/webauth.ts` (macOS only) intercepts `navigator.credentials` for `publicKey` requests and replaces every `BufferSource` in the options with a `{ __b64 }` marker before crossing the contextBridge + IPC boundary, because typed arrays lose their type in both hops. The main process (`src/main/core/webauth/webauth.ts`) turns the markers back into `ArrayBuffer`, defaults `rpId` to the caller hostname and returns `{ ok, data } | { ok: false, name, message }`. The preload rejects failures with a `DOMException` of that name and builds credentials on top of `PublicKeyCredential.prototype` (with `toJSON`). Conditional mediation is not supported: `isConditionalMediationAvailable()` resolves `false` and a conditional `get()` waits until aborted. `isUserVerifyingPlatformAuthenticatorAvailable()` and `getClientCapabilities()` report passkeys only when `webauth:available` finds `Contents/embedded.provisionprofile` in the app bundle. Aborting via `signal` rejects the page promise but cannot close the native sheet, because `electron-webauthn` exposes no cancel API.

Passkeys for arbitrary web domains require the `com.apple.developer.web-browser.public-key-credential` entitlement, which needs Apple approval plus a Developer ID provisioning profile that includes it. Without it the native request always fails with `NotAllowedError`. Release builds only use it when the `MAC_PROVISIONING_PROFILE_BASE64` secret is set: CI then embeds the profile and signs with `build/entitlements.mac.passkeys.plist` instead of `build/entitlements.mac.plist`. Restricted entitlements without a matching profile stop the app from launching, so never add them to the default plist.

## Safe Browsing

`src/main/core/safe-browsing/` warns before navigating to dangerous URLs. A second Ghostery `ElectronBlocker` (never attached to a session) loads phishing/badware lists and is queried with `match()` for `main_frame` requests; `heuristics.ts` adds offline checks for IDN lookalike hostnames and `user@host` URLs. The engine is cached in `userData` and refreshed every 12 h, falling back to a stale cache when offline and retrying with backoff while no engine is loaded. It cannot use `session.webRequest.onBeforeRequest`, because Electron allows one listener per session and the request filter already owns it. Instead `Tab.guardNavigation()` runs from `will-navigate`, main-frame `will-redirect`, `Tab.loadURL()` (browser-initiated loads never fire `will-navigate`) and `did-start-navigation`, which cannot be cancelled and calls `webContents.stop()` to catch back/forward and restored history. A flagged URL shows the `tab-safe-browsing-warning` overlay; tab previews instead close and reopen the URL as a regular tab. "Continue" allowlists that exact URL for the current run only, since shared hosts have path-specific list entries. Toggled by `safeBrowsingEnabled` in config.

## Extension APIs

`src/main/core/extensions/apis/` implements the `chrome.*` APIs that Electron lacks. `extension.preload.ts` overrides them in pages and workers and calls `Chrome.dispatch()`, which only accepts the methods in `EXPOSED_METHODS` and checks the API permission. APIs that Electron implements correctly (such as `alarms` and `storage`) must stay native: a stub hides them. `ChromeEvents` sends events only to subscribed extensions and starts their stopped service worker, retrying because it may not start right after launch. A tab group is a desktop with a `longName`; tab events come from comparing layout snapshots. The bookmark store always has two permanent folders, as in Chrome: `1` (bookmarks bar) and `2` (other bookmarks). `withPermanentFolders()` guarantees them and moves flat bookmarks from older versions into `2`. Extension calls can arrive without a focused window, so use `browser.lastActiveWindow`, not `activeWindow`.

The popup view loads visible, transparent, at the maximum width and one pixel high, and takes its real size from `preferred-size-changed`. Do not load it hidden, empty or outside the window: Chromium slows those views down (floccus took 300 ms instead of 80). The preferred height never goes below the height of the view, so do not start with a taller one. The border in `POPUP_CSS` must not take up layout space, or some popups grow on every resize.

## Bookmarks bar

The bar shows the children of the permanent folder `1` and is part of the `window` page, not a view of its own. `bookmarksBarVisible` in config applies to all windows; `UIWindow.tabsArea` reserves its height, so tab bounds follow it. Folders and the `»` overflow open native menus (`menu/bookmarks-bar.ts`), because tab views cover any HTML dropdown. `config:save` keeps the current `bookmarksBarVisible`, since the settings page saves a copy of the config from when it opened.

## Importing bookmarks

`src/main/core/bookmarks/import/` finds the bookmark files of other browsers (`browsers.ts` lists their folders for each system) and has one reader per format: Chromium JSON, Firefox SQLite, Safari binary plist and exported HTML. Firefox keeps recent changes in the WAL, so `places.sqlite` is copied with it to a temporary folder before it is opened. The renderer only sends the id of a detected source, never a path. `mergeBookmarks()` skips what already exists in the same folder, so importing twice adds nothing. macOS blocks Safari's file without Full Disk Access, which returns `no-access`. `renderBookmarksImport()` is the shared list of the bookmarks page and the welcome window; the latter recolors it with daisyUI variables.

## Request filter

`src/main/core/requests/` owns the only `session.webRequest.onBeforeRequest` listener of each tab session: `installRequestFilter()` runs the ad blocker first (registered with `setContentBlocker()`, never `enableBlockingInSession()`, which would replace the listener) and then the local network rule. That rule asks for the `local-network` permission when `initiatorOrigin` is in a more public address space (public < local < loopback) than the target. Names are resolved with `session.resolveHost()`, and each host keeps the most public space it was ever loaded from, so DNS rebinding cannot upgrade it. Main-frame navigations, extensions and requests without an initiator are allowed. Favicons are fetched from the main process and check `canFetchForPage()` instead.

## Favicon decoding

The main process never parses favicon images. `src/main/core/favicons/decoder.ts` sends the bytes to a hidden sandboxed page (own session, no preload, no network) that draws them on a 32×32 canvas and returns raw RGBA. The main process only checks the length and writes the PNG itself (`png.ts`). The page closes after 30 s idle. It is never painted, so APIs that wait for a frame, such as `image.decode()` or `requestAnimationFrame()`, hang there.

## Performance

`node scripts/perf/bench.mjs` measures the common operations (open, suspend, reopen, close, move, switch desktop...) on the production build in `dist-electron/`, with an isolated instance and synthetic data. Timings change a lot with the load of the machine, so compare two builds in the same session, alternating them.

`src/main/core/store/` has `CachedStore`, an `electron-store` that keeps the parsed data in memory and reads the file again only when its inode, size or modification time changes. Plain `electron-store` reads and parses the whole file on every `get`. Never mutate what `get()` or `store` return: copy it first. With `writeDelay` the writes are grouped and saved in the background, so a crash can lose about the last second; `flushStores()` saves them when the app quits. Deleting browsing history flushes at once.

`Browser.refreshMainMenu()` installs the application menu only when the window, the tab or the template change. `sameMenuTemplate()` cannot compare `click` handlers, so an item whose handler captures anything besides the window and the tab needs an `id` that includes it.

`SpareModalWindow` keeps one hidden `about:blank` window per browser window, because starting the renderer process takes most of the time a dialog needs to open. It is not created with remote debugging on, so agents do not see an extra page.
