<div align="center">

<img src="./build/icon.png" alt="AwesomeB logo" width="128" />

# AwesomeB

**Firefox-style containers, in a Chromium browser. Isolated profiles and workspaces, all in a single window.**

[Website & docs](https://awesomeb.app) · [Download](https://github.com/francescarpi/awesomeb/releases/latest) · [Report a bug](https://github.com/francescarpi/awesomeb/issues/new/choose)

[![Latest release](https://img.shields.io/github/v/release/francescarpi/awesomeb?include_prereleases&label=release)](https://github.com/francescarpi/awesomeb/releases/latest)
[![Latest release downloads](https://img.shields.io/github/downloads/francescarpi/awesomeb/latest/total?label=latest%20release%20downloads)](https://github.com/francescarpi/awesomeb/releases/latest)
[![Total downloads](https://img.shields.io/github/downloads/francescarpi/awesomeb/total?label=total%20downloads)](https://github.com/francescarpi/awesomeb/releases)
[![License: MIT](https://img.shields.io/github/license/francescarpi/awesomeb)](./LICENSE)

![The same site open with two accounts side by side, then a jump to a tab in another desktop](./images/demo.gif)

</div>

## Features

- **Isolated profiles (containers):** every profile has its own cookies, cache and storage, so work accounts, personal accounts and experiments never mix, even inside the same window.
- **Desktops:** group tabs into independent workspaces, each with its own theme. Suspend tabs so they stay dormant until you need them.
- **Command palette:** more than 40 commands to jump between tabs, switch desktops, mute audio or split the screen without touching the mouse.
- **Tabs that do more:** split view, tab previews, dividers, tags, emojis, child tabs, duplication, reopening closed tabs and a media widget.
- **Built-in protection:** ad blocking, plus warnings before you open phishing sites or links that imitate other domains.
- **Plain JSON configuration:** settings and sessions are stored as JSON files, so you can keep them in your own repositories.
- **AI automation:** let an AI agent drive the browser through the Chrome DevTools Protocol.
- **Also included:** bookmarks, history, auto-updates, customizable shortcuts and themes, and an interface in English, Spanish and Catalan.

See the [documentation](https://awesomeb.app/overview/) for the full list.

## Download

Get the latest version from the [releases page](https://github.com/francescarpi/awesomeb/releases/latest) or from [awesomeb.app](https://awesomeb.app/install/).

| Platform | Status                                   |
| -------- | ---------------------------------------- |
| macOS    | Signed and notarized. Used every day.    |
| Windows  | Builds are available but not tested yet. |
| Linux    | Builds are available but not tested yet. |

Once it is installed, AwesomeB [updates itself](https://awesomeb.app/autoupdate/).

> [!WARNING]
> AwesomeB is an **alpha**, experimental personal project. I use it every day, both personally and for my professional work, but it can be unstable, it might have bugs, and there could be security risks (for instance, extension support isn't fully implemented yet).

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org). The Windows builds are not signed yet: this will apply once the project is accepted.

- Committers, reviewers and approvers: [Francesc Arpí](https://github.com/francescarpi)
- [Full code signing policy](https://awesomeb.app/code-signing-policy/)
- [Privacy policy](https://awesomeb.app/privacy/)

## Screenshots

|                                      |                                 |
| :----------------------------------: | :-----------------------------: |
| ![Command palette](./images/sc2.png) | ![Split tabs](./images/sc3.png) |
|           Command palette            |           Split tabs            |
|   ![Tab preview](./images/sc4.png)   |  ![Profiles](./images/sc5.png)  |
|             Tab preview              |     Profiles configuration      |

## Why AwesomeB?

For a long time I wanted a Chrome-based browser with real multi-container support: different profiles and workspaces in one single window. Firefox solved this ages ago, but in Chrome you still end up juggling separate windows just to keep things organized.

My goal wasn't to follow the usual browser standards, but to build something that fits the way I work. That's why AwesomeB has features that mean a lot to me, such as desktops with dormant tabs and configuration you can version in a repository.

I'm sharing it publicly because, if the community finds the idea interesting, we might be able to work together to make it more robust, stable and scalable.

## Contributing

Contributions are welcome! Read [CONTRIBUTING.md](./CONTRIBUTING.md) to get started, and [TRANSLATORS.md](./TRANSLATORS.md) if you want to add a new language.

### Development setup

You will need:

- node >= 24
- pnpm >= 10

Install the dependencies and set up the git hooks:

```bash
pnpm install
pnpm husky:install
```

Run the project in development mode:

```bash
pnpm dev
```

Build for macOS:

```bash
pnpm build:mac
```

Other useful commands: `pnpm test`, `pnpm tscheck`, `pnpm lint` and `pnpm format`. The architecture is described in [AGENTS.md](./AGENTS.md).

### Troubleshooting

If `pnpm dev` fails with `Error: Electron uninstall` (especially after upgrading Electron), see [AGENTS.md → Common Issues & Solutions](./AGENTS.md#-debugging--troubleshooting) for the cause and fix.

## Acknowledgements

A huge thanks to **iamEvanYT** for sharing [Flow Browser](https://github.com/multiboxlabs/flow-browser). It opened up a whole new world of possibilities for me and gave me the spark I needed to finally start building AwesomeB.

## License

[MIT](./LICENSE)
