---
name: awesomeb-release
description: >
  Creates a new release for AwesomeB: bumps the version in package.json,
  turns the Unreleased section of CHANGELOG.md into that version,
  updates outdated dependencies (explicitly skipping typescript to avoid the
  TS 7 incompatibility), fixes known security vulnerabilities with
  `pnpm audit --fix`, commits with the chore(release) convention, pushes
  the branch, and opens a PR following the repo template.
  Trigger: When the user says "create a release", "new release", "bump version",
  "lanzar release", "nueva versión", "crear release", or any equivalent
  phrasing requesting a version bump and PR.
license: Apache-2.0
metadata:
  author: francescarpi
  version: "1.0"
allowed-tools: Bash, Read, Edit, Glob, Grep, question
---

## When to Use

- When the user explicitly asks for a new release / version bump
- **NEVER** auto-invoke this skill. The user must opt in.

## Critical Patterns

### Hard Rules (never violate)

1. **NEVER** use `--no-verify`, `--no-hooks`, or any equivalent hook-bypass
   flag on `git commit` / `git push`. The repo's husky + commitlint + lint-staged
   hooks are the user's safety net (see root `AGENTS.md`). If a hook fails,
   STOP, report the error, and let the user decide.
2. **NEVER** run the `awesomeb-docs-check` skill. Dependency bumps and version
   bumps are explicitly listed in `awesomeb-docs-check/SKILL.md` under
   "Changes That Do NOT Require Doc Updates". Running it is wasted work.
3. **NEVER** touch `typescript` and its version during this skill. The repo
   pins `typescript: 6.0.3` because TS 7 breaks other packages in the lockfile
   that are not yet TS-7-ready. If `pnpm outdated` shows a typescript bump,
   always skip it and call it out in the report.
4. The commit message **MUST** use the colon form: `chore(release): bump version to <version>`.
   The form `chore(release) bump version to <version>` (no colon) is **rejected by
   commitlint** (`@commitlint/config-conventional`). The skill writes the message
   directly — do not let the user paste a malformed subject.
5. Preserve the `-alpha` pre-release suffix. All historical releases use it
   (`0.14.20-alpha` → `0.14.25-alpha` at the time of writing). Manual override
   to `beta` / `rc` / final is out of scope for this skill.
6. Stay on `main` as the base. Do not base the release branch on any other branch.
7. The PR title **MUST** be `Bump version to <version>` — uppercase `B`, no
   Conventional Commits prefix. The `lint-pr-title` job in
   `.github/workflows/pr-checks.yml` rejects anything else.
8. **NEVER** run `pnpm audit fix` (the interactive/commercial-audit command)
   and **NEVER** pass `--audit-level` or other audit flags that change the
   registry. Only `pnpm audit` (read) and `pnpm audit --fix` (the local
   `pnpm.overrides` fixer) are allowed. `pnpm audit fix` queries the paid
   advisory database and can rewrite `package.json` in ways this repo does
   not want.
9. **NEVER** let `pnpm audit --fix` remove ANY existing `pnpm.overrides`
   entry. `--fix` prunes entries it considers "obsolete", and that includes
   both the compatibility overrides (`plist`, `devalue`, `node-abi`,
   `@astrojs/astro2tsx`) and earlier security overrides. The only change a
   release may make to `pnpm.overrides` is adding the new entries `--fix`
   proposes. See "Restore every pre-existing override" under Step 5.
10. **NEVER** release with an empty `## Unreleased` section in `CHANGELOG.md`.
    Its text becomes the notes of the GitHub release (the `release-notes` job
    in `.github/workflows/build-and-release.yml`) and of the update dialog in
    the app, and the `notes` job fails the release when the version has no
    section. Do not invent entries: if it is empty, STOP and ask the user.
    The only entry the skill writes itself is the Chrome version line of
    Hard Rule 11, so a release whose only change is a new Chrome may go on
    with an empty `Unreleased` if the user agrees, as long as Step 4 adds
    that line.
11. When the Electron bump in Step 4 changes the Chrome version bundled with
    Electron, the release notes **MUST** say so with the line
    `- Chrome version updated to <chrome-version>.` in the section of the
    new version. Users of a browser care which Chrome they run. See
    "Chrome version in the changelog" under Step 4.

### Version Bump Decision

The skill ALWAYS asks the user. Do not auto-decide.

| User choice | When | Example transition |
|---|---|---|
| **patch** | Bug fix or minor change | `0.14.25-alpha` → `0.14.26-alpha` |
| **minor** | New feature or major change | `0.14.25-alpha` → `0.15.0-alpha` |

There is no "major" bump in this skill — the project is pre-1.0 and a real
major bump (e.g. `0.14.25-alpha` → `1.0.0`) is a manual decision outside this flow.

### PR Body Requirements

Even though the user said "body = title" in casual conversation, the repo
template at `.github/PULL_REQUEST_TEMPLATE.md` requires `## Summary` and
`## Checklist` sections. The `## Linked issue` section is exempt for
release/version-bump PRs per the template's own comment. Always populate:

```markdown
## Summary

- Bump version to <new-version>
- Move the Unreleased section of CHANGELOG.md to <new-version>
- Update outdated dependencies (excluding typescript)
- Fix known security vulnerabilities with `pnpm audit --fix`

## Linked issue

N/A — version-bump / release PR per template exception.

## Checklist

- [x] PR title is a plain-English sentence (starts with uppercase, no `feat:`/`fix:` prefix)
- [ ] Manually tested the change
```

## Workflow

### Step 0 — Pre-flight Checks

Run all of these. If any fails, STOP and surface the issue to the user.

```bash
# Clean working tree
git status --porcelain
# → must be empty. If not: STOP, ask user to commit/stash/discard.

# Current branch
git branch --show-current
# → if not 'main': run `git checkout main`.

# Sync main with remote
git fetch origin main
git rev-parse --abbrev-ref --symbolic-full-name '@{u}'
# → tracking must be 'origin/main'. If not, set it.
# If behind: `git pull --ff-only` (avoids merge commits).

# gh CLI authenticated
gh auth status
# → if not authenticated: STOP, tell user to run `gh auth login`.

# Changelog entries waiting to be released
scripts/release-notes.sh Unreleased
# → must print at least one entry. If empty: STOP and ask (Hard Rule 10).

# Chrome version bundled with the current Electron, for Step 4
ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron -p process.versions.chrome
# → remember it as <old-chrome>, e.g. 156.0.8078.159
```

Read the current version:

```bash
grep '"version"' package.json
```

Report state to the user:

```
[release] Current version: 0.14.25-alpha
[release] Base branch 'main' is up-to-date with origin/main.
[release] Working tree is clean.
[release] gh CLI is authenticated as <user>.
[release] Unreleased changes in CHANGELOG.md:
  - <each entry printed by scripts/release-notes.sh Unreleased>
[release] Proceed? [y/N]
```

### Step 1 — Decide Next Version

Ask the user (use the `question` tool):

> "Is this release a **patch** (bug fix / minor change → e.g. `0.14.26-alpha`)
> or **minor** (new feature / major change → e.g. `0.15.0-alpha`)?"

Calculate the next version from the current one, preserving `-alpha`. Show
the user the proposed branch name and confirm:

```
[release] Next version: 0.14.26-alpha
[release] Branch: chore/v0.14.26-alpha
[release] Proceed? [y/N]
```

### Step 2 — Create Branch

```bash
# Ensure we're on main
git checkout main

# Create the release branch
git checkout -b chore/v<new-version>
```

If the branch already exists, STOP and ask the user (do not delete or reuse).

### Step 3 — Bump `package.json` Version and CHANGELOG.md

Use the `Edit` tool, not `sed` — sed escaping around the JSON is error-prone.

- Find: `"version": "<old-version>"`
- Replace: `"version": "<new-version>"`

Verify:

```bash
grep '"version"' package.json
# → must show the new version
```

Then turn `## Unreleased` in `CHANGELOG.md` into the new version, dated today,
and leave an empty `## Unreleased` above it. With the `Edit` tool:

- Find: `## Unreleased`
- Replace:

  ```markdown
  ## Unreleased

  ## <new-version> - <YYYY-MM-DD>
  ```

Verify that the notes of the new version are the entries shown in Step 0 and
that `Unreleased` is now empty:

```bash
scripts/release-notes.sh <new-version>
scripts/release-notes.sh Unreleased
# → the first prints the entries, the second prints nothing
```

### Step 4 — Detect and Bump Outdated Dependencies

Run:

```bash
pnpm outdated
```

Parse the output. For each outdated package, mark `typescript` explicitly as
`[SKIPPED]`. Present a clean table to the user:

```
[release] Outdated packages detected:
  - astro: 7.3.8 → 8.x.x  (devDep)
  - electron: 44.7.0 → 45.x.x  (devDep)
  - typescript: 6.0.3 → 7.x.x  (devDep)  [SKIPPED — TS 7 incompatible]

Bump N packages (excluding typescript)? [y/N]
```

If the user confirms, bump each non-`typescript` package to its latest version.
Prefer `pnpm add` with an explicit `@latest` so the version in `package.json`
is pinned to latest (not a range).

**NEVER use a blanket `pnpm add -D <all>@latest`.** `pnpm add -D` silently
**reclassifies** a package that lives in `dependencies` into
`devDependencies`. electron-builder only bundles production dependencies, so a
package demoted to `devDependencies` disappears from `app.asar` and the
packaged app dies at startup with a "Could not load the <module> module"
error — while `pnpm build` still reports success.

Classify each package before bumping:

| Section | Criterion |
|---|---|
| `dependencies` | Imported anywhere under `src/main/` or `src/preload/` (runtime code) |
| `devDependencies` | Build tooling, bundlers, linters, formatters, test tooling |

Known runtime deps in this repo: `sharp` (imported at top level by
`src/main/core/favicons/helpers.ts` in the Electron **main** process — it MUST
stay in `dependencies`).

Bump each package in its own section:

```bash
# devDependencies
pnpm add -D <pkg1>@latest <pkg2>@latest ...

# dependencies
pnpm add <pkg1>@latest <pkg2>@latest ...
```

`pnpm add <pkg>@<version>` **without** `-D` will NOT move a package back into
`dependencies` — pnpm respects the existing classification. To move a package
between sections, edit `package.json` directly and re-run `pnpm install`.

After bumping, verify no package changed section:

```bash
git diff package.json | grep -E '^[+-]\s+"' # review every moved key
node -e "const p=require('./package.json');console.log('sharp dep:',p.dependencies.sharp,'dev:',p.devDependencies.sharp)"
```

If `pnpm outdated` returned no packages (or only `typescript`), skip this step
entirely and proceed to Step 5.

If any `pnpm add` fails, STOP and report the exact error. Do not roll back
manually — let the user decide.

After bumping, re-run `pnpm outdated` to confirm everything that should have
been bumped is now current (only `typescript` should remain, if applicable).

#### Chrome version in the changelog

When `electron` was among the bumped packages, read the Chrome version of the
new Electron (`pnpm add` already downloaded its binary):

```bash
ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron -p process.versions.chrome
# → <new-chrome>
```

If `<new-chrome>` differs from the `<old-chrome>` read in Step 0, add this line
at the end of the `## <new-version> - <YYYY-MM-DD>` section of `CHANGELOG.md`
(Step 3 already moved `Unreleased` there; never write it under `Unreleased`):

```markdown
- Chrome version updated to <new-chrome>.
```

Use exactly that wording, the same as the previous releases. If the version
is the same (an Electron bump without a Chromium change), add nothing.
Verify:

```bash
scripts/release-notes.sh <new-version>
# → ends with "- Chrome version updated to <new-chrome>."
```

### Step 5 — Fix Known Security Vulnerabilities

Run the audit **after** the dependency bumps, so the report reflects the
packages that will actually ship:

```bash
pnpm audit
```

Present the findings to the user. `pnpm audit` exits non-zero when
vulnerabilities exist, so ignore the exit code — the output is what matters.

```
[release] Security vulnerabilities detected: N (X high, Y moderate, Z low)
[release]   - tar <=7.5.20 → patched in 7.5.21  (GHSA-r292-9mhp-454m)
[release]   - brace-expansion >=4.0.0 <5.0.12 → patched in 5.0.12
[release]   ...

Fix with `pnpm audit --fix` (adds pnpm.overrides entries)? [y/N]
```

If the user confirms (or the user already asked for the audit fix up front),
snapshot the current overrides, apply the fix, merge the snapshot back and
install:

```bash
SNAP=<scratchpad>/overrides-before-fix.json
node -e "console.log(JSON.stringify(require('./package.json').pnpm.overrides))" > "$SNAP"

pnpm audit --fix

node -e "
const fs=require('fs');
const before=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));
const p=JSON.parse(fs.readFileSync('package.json','utf8'));
const after=p.pnpm.overrides;
const added=Object.fromEntries(Object.entries(after).filter(([k])=>!(k in before)));
const removed=Object.keys(before).filter(k=>!(k in after));
p.pnpm.overrides={...before,...added};
fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n');
console.log('added:',added);console.log('restored:',removed);
" "$SNAP"

pnpm install
```

The merge keeps every pre-existing override in its original order and appends
only the keys `--fix` added. Report both lists (`added`, `restored`) to the
user.

Important notes:

- **This repo has TWO override sources.** `pnpm.overrides` in
  `package.json` AND an `overrides:` block in `pnpm-workspace.yaml`. pnpm 10
  merges both, and the effective set is what lands in `pnpm-lock.yaml`.
  `pnpm audit --fix` only writes to `package.json`. Always check
  `pnpm-workspace.yaml` too when reviewing or restoring overrides.
- **Override keys are matched against the DECLARED range, not the resolved
  version.** `app-builder-lib` declares `tar: ^7.5.7`, so a
  `tar@<=7.5.20` override never applies to it — pnpm resolves `^7.5.7` to
  the newest matching release (7.5.20), which stays vulnerable. To force a
  transitive package past an advisory you need a **bare package name** key
  (e.g. `"tar": ">=7.5.21"`), which overrides every range of that package.
  Range-scoped keys only catch dependencies whose declared spec falls in
  that range.
- `pnpm audit --fix` does **not** touch the lockfile by itself — it only adds
  entries to `pnpm.overrides` in `package.json`. The subsequent `pnpm install`
  is what actually applies them to `pnpm-lock.yaml`. **Both commands are
  required**; skipping `pnpm install` leaves the vulnerabilities in place.
- **If the audit still reports a vulnerability after `--fix` + `install`, the
  lockfile is stale.** pnpm will not re-resolve an already-pinned transitive
  dependency just because a new override was added. Force a targeted
  re-resolution of just that package:

  ```bash
  pnpm update <package> --lockfile-only
  pnpm install
  ```

  Verify afterwards with `pnpm audit` — it must report no known
  vulnerabilities.

  **Do NOT delete `pnpm-lock.yaml` to force a re-resolution.** A full
  regeneration can drop optional peer dependencies that the build depends
  on — in this repo it dropped `vite@8.3.5`'s optional peer `esbuild`, and
  the build then died with
  `Failed to load 'transformWithEsbuild' ... Cannot find package 'esbuild'`.
  `pnpm update <package> --lockfile-only` re-resolves the one package and
  leaves the rest of the lockfile intact.
- `pnpm audit --fix` adds `pnpm.overrides` entries; it does not bump the
  declared version of any dependency in `package.json`. The `typescript` pin is
  never affected by it (audit fixes are transitive-range overrides).
- **ALWAYS review the `pnpm.overrides` diff after `--fix`.** `--fix` prunes
  entries it considers obsolete, but it has no knowledge of *why* an override
  exists. Overrides in this repo can be there for **compatibility**, not
  security — and removing them breaks the build. See "Restore every
  pre-existing override" below.
- Verify the result:

```bash
pnpm audit
```

- If `pnpm audit --fix` or `pnpm install` fails, STOP and report the exact
  error. Do not roll back manually — let the user decide.
- Some vulnerabilities cannot be auto-fixed (the audit output marks them
  `review` instead of `update`). Report the remaining count and the affected
  package paths in the final report so the user knows what is still open.

#### Restore every pre-existing override

`pnpm audit --fix` prunes `pnpm.overrides` entries it considers obsolete, and
it prunes far more than the compatibility overrides. In the 0.25.3-alpha
release it removed 20 entries: `plist`, `devalue@<5.9.1`, `node-abi`,
`@astrojs/astro2tsx`, and the security overrides for `tar` (`>=8.0.0`,
`>=8.0.2`, `>=7.5.24`), `minimatch`, `cross-spawn`, `glob` and `css-what`.
Losing them silently downgrades transitive packages and can reopen fixed
advisories or break the build.

Do not restore entries one by one from memory. Use the snapshot/merge in the
command block above, so every pre-existing key survives whatever `--fix`
pruned. If the snapshot was not taken, recover the block from git:

```bash
git show HEAD:package.json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).pnpm.overrides))"
```

Then merge it with the keys `--fix` added and re-run `pnpm install`.

Verify that no key was lost. The command must print nothing:

```bash
git show HEAD:package.json > <scratchpad>/package.before.json
node -e "const b=require(process.argv[1]).pnpm.overrides,a=require('./package.json').pnpm.overrides;for(const k in b)if(a[k]!==b[k])console.log('MISSING/CHANGED',k,b[k],'->',a[k])" <scratchpad>/package.before.json
```

#### Protected overrides (compatibility, not security)

Some of the entries `--fix` prunes exist for build/runtime compatibility,
which is why losing them breaks the build rather than just reopening an
advisory:

| Override | Why it exists | What breaks without it |
|---|---|---|
| `"plist": "3.1.1"` | `plist@3.1.0` calls `DOMParser.parseFromString(xml)` with no mimeType; `@xmldom/xmldom@0.9.12` (also overridden here) now requires the second argument. `plist@3.1.1` passes `"text/xml"`. | `pnpm build:mac` dies with `DOMParser.parseFromString: the provided mimeType "undefined" is not valid` during electron-builder packaging. Added by `fix(build): force plist 3.1.1 and APFS filesystem for macOS 26 (#366)`. |
| `"devalue@<5.9.1": ">=5.9.2"` | Astro/astro-icon transitive dep. | Astro build may fail on the affected version. |
| `"node-abi": "^4.39.0"` | Pins `node-abi` for native module rebuilds. | `@electron/rebuild` in electron-builder may pick an incompatible `node-abi` and fail the native rebuild step. Added by `fix(chore): update the node-abi version (#508)`. |

**Sanity check before committing**: on top of the full check above, confirm
the protected overrides survived:

```bash
node -e "const o=require('./package.json').pnpm.overrides; console.log('plist:',o.plist,'devalue:',o['devalue@<5.9.1'],'node-abi:',o['node-abi'])"
# → plist: 3.1.1 devalue: >=5.9.2 node-abi: ^4.39.0
```

If any of them is `undefined`, restore it before committing.

### Step 5b — Verify the Build Still Works

`pnpm audit --fix` changes transitive dependency versions, so the build can
break even when the audit report looks clean. Run the platform build before
committing:

```bash
pnpm build:mac    # or build:win / build:linux
```

Expected failures that are **NOT** caused by the dependency changes:

- `corrupted Electron dist` — the Electron dist in `release/mac-arm64` was
  extracted incompletely, usually because the disk was busy or the previous
  build was interrupted. Delete `release/` and re-run. Not a dependency
  problem.
- `hdiutil detach ... Unable to detach device cleanly` / `dmgbuild process
  failed 1` — the DMG volume could not be unmounted, typically because a
  mounted volume or another build holds the device busy. The `.app` bundle and
  the `.zip` target are already built at that point; only the DMG image is
  missing. Re-run the build, or report it to the user as an environment
  issue rather than a dependency problem.

Any **other** build failure after the audit fix is a real regression. Report
it to the user with the full error before committing.

#### Step 5b-i — Verify the Packaged App Actually Launches

**A successful build is NOT proof the app works.** `pnpm build:mac` can
produce a fully green artifact whose main process dies on the first line of
module resolution — the classic case is a runtime dependency that was
reclassified into `devDependencies` and therefore never made it into
`app.asar`. Launch the built artifact before committing.

##### The readiness signal must be a DevTools target, not a live PID

**A live PID does NOT mean the app started.** When the main process throws an
uncaught exception, Electron 45.6.1 shows its crash dialog and **keeps the
process alive**. A `ps -p $PID` check therefore reports success for exactly
the failure this gate exists to catch.

Use the DevTools `page` target as the success criterion. It appears only when
a window actually loaded, and it is absent when startup failed:

| Scenario | PID alive | DevTools `page` target | Verdict |
|---|---|---|---|
| Healthy app | yes | 1 | LAUNCHED |
| Crash during startup | **yes** | **none** | **FAILED** |

Do NOT rely on the log for readiness: `setupLogs()` in `src/main/boot/logs.ts`
sets `log.transports.file.level = false` and `log.transports.console.level =
false` when `app.isPackaged`, so a packaged app writes nothing to disk or
stdout.

##### Isolate BOTH state roots

`--user-data-dir` only redirects **Electron's** profile. It does **not** touch
AwesomeB's own stores, which `userDataPath()` in `src/main/paths.ts` resolves
to `path.join(os.homedir(), dataConfigFolderName(tag, isDev))` — i.e.
`~/.awesomeb` for an untagged run. Without an instance tag the smoke test
opens the operator's real configuration and writes to it (`config.json`,
`history.json`, `favicons.json`).

Use `--instance-name=<tag>` for the app's stores and `--user-data-dir` for
Electron's profile. `applyInstanceScope()` runs **before**
`app.requestSingleInstanceLock()`, so the tag also scopes the single-instance
lock — the smoke test will not fight the installed app.

##### macOS

```bash
# 1. Clean the output dir first so a stale bundle can never be validated.
rm -rf release && pnpm build:mac

# 2. Launch with both state roots isolated.
APP="$(pwd)/release/mac-arm64/AwesomeB.app"
TAG="smoke-$$"
PORT=9333
rm -rf "$HOME/.awesomeb-$TAG" "/tmp/ab-$TAG"
mkdir -p "/tmp/ab-$TAG"

"$APP/Contents/MacOS/AwesomeB" \
  --instance-name="$TAG" \
  --user-data-dir="/tmp/ab-$TAG" \
  --remote-debugging-port=$PORT \
  > "/tmp/ab-$TAG.log" 2>&1 &
PID=$!

# 3. Wait for the DevTools page target — the real readiness signal.
READY=0
for i in $(seq 1 20); do
  sleep 1
  PAGES=$(curl -s --max-time 3 "http://127.0.0.1:$PORT/json/list" 2>/dev/null \
    | jq '[.[] | select(.type == "page")] | length' 2>/dev/null)
  if [ "$PAGES" = "1" ]; then READY=1; break; fi
done

# 4. Confirm the page belongs to THIS build, not a leftover bundle.
TARGET_URL=$(curl -s --max-time 3 "http://127.0.0.1:$PORT/json/list" 2>/dev/null \
  | jq -r '.[] | select(.type == "page") | .url' 2>/dev/null)

if [ "$READY" = "1" ] && ps -p $PID > /dev/null 2>&1 \
   && echo "$TARGET_URL" | grep -q "release/mac-arm64"; then
  echo "APP LAUNCHED OK"
else
  echo "APP FAILED TO LAUNCH"
  cat "/tmp/ab-$TAG.log"
fi

# 5. Always clean up both roots.
kill $PID 2>/dev/null; sleep 1; kill -9 $PID 2>/dev/null
pkill -f "user-data-dir=/tmp/ab-$TAG" 2>/dev/null
rm -rf "$HOME/.awesomeb-$TAG" "/tmp/ab-$TAG" "/tmp/ab-$TAG.log"
```

`curl` and `jq` are both present on macOS (`/usr/bin/curl`, `/usr/bin/jq`).

##### Traps

- **Do NOT use `open -n "$APP"`** — it launches the INSTALLED copy in
  `/Applications`, not your fresh build. The test then "passes" while testing
  the wrong binary.
- **Do NOT run the binary in the foreground** — the app exits immediately
  without a GUI session, which looks identical to a crash.
- **Do NOT treat a live PID as success** — see the table above.
- **Do NOT skip `--instance-name`** — `--user-data-dir` alone leaves the
  operator's real `~/.awesomeb` store open to the test.
- **Do NOT skip `rm -rf release`** — an interrupted build can leave a
  runnable but stale bundle that the launch check would happily validate.
- The `url` of the page target must contain `release/mac-arm64` — that is what
  proves the app that launched is the bundle you just built.

If the app fails to launch, check the log for `Could not load the "<module>"
module using the <platform> runtime`. That is a missing packaged dependency —
almost always a package that was wrongly moved into `devDependencies` (see
Step 4). Confirm and fix:

```bash
node -e "const p=require('./package.json');console.log('sharp dep:',p.dependencies.sharp,'dev:',p.devDependencies.sharp)"
```

For **native** modules, listing the asar is not enough — it only proves the
JS wrapper shipped, not the native `.node` / `.dylib`. Prove the module is
functional against the packaged bundle:

```bash
npx asar extract release/mac-arm64/AwesomeB.app/Contents/Resources/app.asar /tmp/ab-extract
# then run a script inside /tmp/ab-extract that exercises the module
```

electron-builder prints `platform-specific optional dependencies not bundled`
for sharp's `@img/*` binaries. That message is expected and benign — the
platform-correct variants are unpacked into `app.asar.unpacked` with their
native binaries.

### Step 5c — Verify the Checks Still Pass

**Never commit a release without running the repo's check suite.** The
release PR is validated by `.github/workflows/pr-checks.yml`, so anything
that fails here will fail CI too. Bumping `electron`, `eslint` or any
transitive dependency can break types, lint rules or tests even when the
build succeeds.

Run the same commands CI runs, in the same order:

```bash
pnpm astro check          # Astro / template type checking
pnpm tscheck:node         # main + preload TypeScript
pnpm tscheck:renderer     # renderer TypeScript
pnpm test run             # Vitest (use `run`, not watch mode)
pnpm lint                 # ESLint
pnpm exec prettier --check src   # formatting
```

Notes:

- Use `pnpm test run` — plain `pnpm test` starts Vitest in watch mode and
  will hang the session.
- `pnpm astro check` needs `node_modules` to be fully installed; run
  `pnpm install` first if it was skipped.
- These are the exact steps in `pr-checks.yml`. Keep them in sync if that
  workflow changes.

If **any** check fails, STOP and report it to the user with the full error
before committing. Do not commit a release that breaks CI. The usual cause
is a dependency bump that changed a type or a lint rule — report the failing
package and the error, and let the user decide whether to pin the
dependency or fix the code.

Only run this suite when the release actually changed dependencies
(Steps 4 or 5). For a pure version bump with no dependency changes, skip
straight to Step 6 — there is nothing that could have broken.

### Step 6 — Commit

Before committing, `scripts/release-notes.sh <new-version>` must print at least
one entry. If it prints nothing (empty `Unreleased` and no Chrome change),
STOP: the release workflow would fail in its `notes` job.

```bash
git add package.json pnpm-lock.yaml pnpm-workspace.yaml CHANGELOG.md
git commit -m "chore(release): bump version to <new-version>"
```

- Stage `pnpm-workspace.yaml` too when it was modified — it carries the
  second `overrides:` source and must ship with the lockfile.
- No commit body (matches the historical convention in `git log`).
- Do NOT pass `--no-verify`. Let husky's commit-msg hook run commitlint.
- If commitlint rejects the message: STOP, report the error, do not retry with
  a malformed message. The colon form must always be used.

If lint-staged triggers (it won't, because we only staged `package.json`,
`pnpm-lock.yaml`, `pnpm-workspace.yaml` and `CHANGELOG.md`, and lint-staged
only watches `src/**/*`), let it run.

### Step 7 — Push and Create PR

```bash
git push -u origin chore/v<new-version>
```

Build the PR body from the template (see "PR Body Requirements" above).

Open the PR:

```bash
gh pr create \
  --title "Bump version to <new-version>" \
  --body "$(cat <<'EOF'
## Summary

- Bump version to <new-version>
- Move the Unreleased section of CHANGELOG.md to <new-version>
- Update outdated dependencies (excluding typescript)
- Fix known security vulnerabilities with `pnpm audit --fix`

## Linked issue

N/A — version-bump / release PR per template exception.

## Checklist

- [x] PR title is a plain-English sentence (starts with uppercase, no `feat:`/`fix:` prefix)
- [ ] Manually tested the change
EOF
)"
```

Print the resulting PR URL to the user.

### Step 8 — Final Report

```
[release] ✅ Done.
[release]   Branch: chore/v<new-version>
[release]   Commit: <short-sha> chore(release): bump version to <new-version>
[release]   PR:     <url>
[release]   Notes:  <entries moved from Unreleased to <new-version>>
[release]   Chrome: <old-chrome> → <new-chrome> (added to CHANGELOG.md) | unchanged (<old-chrome>)
[release]   Bumped: <list of packages, or "no outdated packages">
[release]   Skipped: typescript (per repo rule)
[release]   Audit:  <N fixed via pnpm.overrides> / <M still open — list package paths>
[release]   Overrides: <N added by --fix> / <M restored after --fix pruned them>
[release]   Build:  <platform build result, or "not run">
[release]   Launch: <packaged app launched OK | FAILED | not run>
[release]   Checks: <astro check, tscheck, test, lint, prettier — all pass | failed | not run>
```

## STOP Conditions (summary)

STOP and ask the user if any of these occur:

- Working tree is dirty at Step 0
- `## Unreleased` in `CHANGELOG.md` is empty at Step 0 (go on only if the
  user agrees and Step 4 adds the Chrome version line)
- The section of the new version is still empty at Step 6
- `gh auth status` reports not authenticated
- `main` cannot be fast-forwarded (`git pull --ff-only` fails) — likely a
  divergent history; user must resolve manually
- The release branch already exists
- `pnpm add` fails for any reason
- A dependency bump moved a package between `dependencies` and
  `devDependencies` — reclassify it (Step 4) and re-verify
- `pnpm audit --fix` or `pnpm install` fails for any reason
- Any pre-existing `pnpm.overrides` entry is missing or changed after the
  audit fix and cannot be restored
- The platform build fails with an error that is not a known environment
  issue (`corrupted Electron dist`, `hdiutil detach`)
- **The packaged app fails to launch** (Step 5b-i) — no DevTools `page`
  target within the timeout, which is the symptom of a missing runtime
  dependency in `app.asar`
- Any check in Step 5c fails (`astro check`, `tscheck:node`,
  `tscheck:renderer`, `test run`, `lint`, `prettier --check`)
- commitlint or any other husky hook rejects the commit
- `gh pr create` fails

Never auto-resolve. Never bypass hooks.

## Common Pitfalls

- **Forgetting the `:` in `chore(release):`** — the #1 mistake. The skill writes
  the subject directly; do not let the user paste a hand-typed message.
- **Blanket `pnpm add -D <all>@latest`** — this silently RECLASSIFIES runtime
  dependencies into `devDependencies`. electron-builder only bundles
  production dependencies, so the demoted package vanishes from `app.asar` and
  the packaged app dies at startup with `Could not load the "<module>"
  module`. `sharp` was demoted this way in the 0.19.4-alpha release and the
  app stopped launching. Classify per package first (Step 4) and always run
  the packaged-launch smoke test (Step 5b-i). A green build does NOT catch
  this.
- **Using `open -n "$APP"` to test the packaged app** — that launches the
  INSTALLED copy in `/Applications`, not your fresh build, so the test passes
  against the wrong binary. Run the binary directly with an isolated
  `--user-data-dir`, in the background, and poll the DevTools `page` target.
- **Trusting a successful build as proof the app works** — the build can be
  fully green while the artifact cannot start. Launch it.
- **Treating a live PID as proof of a successful startup** — when the main
  process throws an uncaught exception, Electron 45.6.1 shows its crash
  dialog and keeps the process alive, so `ps -p $PID` reports success for the
  exact failure the launch gate is meant to catch. Require the DevTools
  `page` target; keep the PID check only as an additional condition.
- **Using only `--user-data-dir` to isolate the smoke test** — that flag
  redirects Electron's profile but NOT AwesomeB's own stores.
  `userDataPath()` resolves to `~/.awesomeb` regardless, so the test writes
  into the operator's real `config.json` / `history.json` / `favicons.json`.
  Add `--instance-name=<tag>` to scope the app's stores to
  `~/.awesomeb-<tag>`.
- **Looking for a log file to judge startup readiness** — `setupLogs()`
  disables both the file and console transports when `app.isPackaged`, so a
  packaged app writes nothing to disk or stdout. Use the DevTools
  `page` target instead.
- **Validating a stale bundle** — an interrupted build can leave a runnable
  but outdated `release/` artifact. `rm -rf release` before building, and
  assert the page target's `url` contains `release/mac-arm64`.
- **Bumping `typescript`** — pinned to 6.0.3 for a reason. The skill filters
  it out at Step 4, but verify before committing.
- **Basing the branch on the wrong base** — always `git checkout main` first.
  If you accidentally based on a feature branch, the user will see unrelated
  diffs in the release PR.
- **Populating `## Linked issue` with a fake issue** — the template comment
  explicitly says release PRs are exempt. Use `N/A — version-bump / release PR
  per template exception.`
- **Running `awesomeb-docs-check`** — wastes time, no docs changes are needed
  for a version bump. Skip it.
- **Forgetting `pnpm install` after `pnpm audit --fix`** — `--fix` only writes
  `pnpm.overrides` into `package.json`; without the install the lockfile is
  unchanged and the vulnerabilities remain. Always run both, in that order.
- **Trusting `pnpm audit --fix` to preserve existing overrides**: it prunes
  any entry it thinks is obsolete, including the compatibility overrides
  (the mac build then dies with `DOMParser.parseFromString: the provided
  mimeType "undefined" is not valid`) and earlier security overrides (20
  entries in 0.25.3-alpha). Restoring only `plist`, `devalue` and `node-abi`
  is not enough. Snapshot before `--fix`, merge back every pre-existing key
  and verify none is missing (see "Restore every pre-existing override").
- **Assuming a range-scoped override fixes a transitive advisory** — pnpm
  matches override keys against the dependency's **declared range**, not its
  resolved version. `tar@<=7.5.20` does nothing for a package declaring
  `tar: ^7.5.7`. Use a bare package-name key (`"tar": ">=7.5.21"`) to cover
  every range.
- **Trusting `pnpm install` to re-resolve a pinned transitive dependency** —
  it will happily keep the locked (vulnerable) version even after a new
  override is added, and the audit stays red. Use
  `pnpm update <package> --lockfile-only` to re-resolve just that package.
- **Deleting `pnpm-lock.yaml` to force a re-resolution** — it regenerates
  the whole graph and can silently drop optional peer deps the build needs
  (`vite` + `esbuild` broke `pnpm build:mac` this way). Always prefer a
  targeted `pnpm update <package> --lockfile-only`.
- **Only checking `package.json` for overrides** — this repo also has an
  `overrides:` block in `pnpm-workspace.yaml`, and pnpm merges both. The
  effective set is what ends up in `pnpm-lock.yaml`.
- **Using `pnpm audit fix` instead of `pnpm audit --fix`** — the former is a
  different command that hits the paid advisory database. Only
  `pnpm audit --fix` is allowed (see Hard Rules).
- **Treating `pnpm audit`'s non-zero exit code as a failure** — it exits 1
  whenever vulnerabilities exist. Read the report, don't gate on the exit code.
- **Treating `corrupted Electron dist` or a `hdiutil detach` failure as a
  dependency regression** — both are environment issues (interrupted build /
  busy disk), not package problems. The `.app` bundle and `.zip` target are
  already built when the DMG step fails.
- **Letting lint-staged run `pnpm astro check` / `pnpm tscheck` on huge
  refactors** — not a concern here (we only stage `package.json`,
  `pnpm-lock.yaml` and `pnpm-workspace.yaml`, all outside lint-staged's
  `src/**` glob).
- **Committing without running the Step 5c checks** — lint-staged does NOT
  cover this. It only watches `src/**/*`, so `package.json` and
  `pnpm-lock.yaml` changes skip type checks, tests and lint entirely. A
  dependency bump can break the build or the types and the commit would
  still succeed locally — it only fails later in CI. Run the suite
  explicitly before committing.
- **Running `pnpm test` instead of `pnpm test run`** — the bare script starts
  Vitest in watch mode and hangs the session.

## Resources

- `package.json` — source of the current `version` field, and the
  `pnpm.overrides` block that `pnpm audit --fix` writes to
- `pnpm-workspace.yaml` — **also holds an `overrides:` block**; pnpm reads
  overrides from here as well as from `package.json`. When adding or
  restoring an override, check both files, and keep them in sync
- `.github/workflows/pr-checks.yml` — the exact check suite CI runs
  (astro check, tscheck:node, tscheck:renderer, test, lint, prettier)
- `.github/PULL_REQUEST_TEMPLATE.md` — PR body template
- `AGENTS.md` (root) — commit/PR rules, hook policy
- `.opencode/skills/awesomeb-docs-check/SKILL.md` — reference for what does
  NOT need docs (cited under Hard Rules)
- `git log --oneline | grep 'chore(release)'` — historical release commits
  for format reference
