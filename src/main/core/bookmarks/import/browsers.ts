import path from 'node:path';

export type TBookmarksFormat = 'chromium' | 'firefox' | 'safari';

export interface IKnownBrowser {
  id: string;
  name: string;
  format: TBookmarksFormat;
  apps: string[];
  directories: string[];
}

export interface ISystem {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
  appDirectories: string[];
}

interface IPaths {
  mac?: string[];
  win?: string[];
  linux?: string[];
}

interface IBrowserLocation extends IPaths {
  id: string;
  name: string;
  format: TBookmarksFormat;
  apps: IPaths;
}

const LOCATIONS: IBrowserLocation[] = [
  {
    id: 'chrome',
    name: 'Google Chrome',
    format: 'chromium',
    apps: {
      mac: ['Google Chrome.app'],
      win: ['Google/Chrome/Application/chrome.exe'],
      linux: ['google-chrome', 'google-chrome-stable', 'com.google.Chrome'],
    },
    mac: ['Google/Chrome'],
    win: ['Local/Google/Chrome/User Data'],
    linux: ['.config/google-chrome', '.var/app/com.google.Chrome/config/google-chrome'],
  },
  {
    id: 'firefox',
    name: 'Firefox',
    format: 'firefox',
    apps: {
      mac: ['Firefox.app', 'Firefox Developer Edition.app', 'Firefox Nightly.app'],
      win: [
        'Mozilla Firefox/firefox.exe',
        'Firefox Developer Edition/firefox.exe',
        'Microsoft/WindowsApps/firefox.exe',
      ],
      linux: ['firefox', 'firefox-esr', 'firefox-developer-edition', 'org.mozilla.firefox'],
    },
    mac: ['Firefox/Profiles'],
    win: ['Roaming/Mozilla/Firefox/Profiles'],
    linux: [
      '.mozilla/firefox',
      '.config/mozilla/firefox',
      'snap/firefox/common/.mozilla/firefox',
      '.var/app/org.mozilla.firefox/.mozilla/firefox',
    ],
  },
  {
    id: 'safari',
    name: 'Safari',
    format: 'safari',
    apps: { mac: ['Safari.app'] },
    mac: ['../Safari'],
  },
  {
    id: 'brave',
    name: 'Brave',
    format: 'chromium',
    apps: {
      mac: ['Brave Browser.app'],
      win: ['BraveSoftware/Brave-Browser/Application/brave.exe'],
      linux: ['brave', 'brave-browser', 'brave-browser-stable', 'com.brave.Browser'],
    },
    mac: ['BraveSoftware/Brave-Browser'],
    win: ['Local/BraveSoftware/Brave-Browser/User Data'],
    linux: [
      '.config/BraveSoftware/Brave-Browser',
      '.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser',
      'snap/brave/current/.config/BraveSoftware/Brave-Browser',
    ],
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    format: 'chromium',
    apps: {
      mac: ['Microsoft Edge.app'],
      win: ['Microsoft/Edge/Application/msedge.exe'],
      linux: ['microsoft-edge', 'microsoft-edge-stable', 'com.microsoft.Edge'],
    },
    mac: ['Microsoft Edge'],
    win: ['Local/Microsoft/Edge/User Data'],
    linux: ['.config/microsoft-edge', '.var/app/com.microsoft.Edge/config/microsoft-edge'],
  },
  {
    id: 'vivaldi',
    name: 'Vivaldi',
    format: 'chromium',
    apps: {
      mac: ['Vivaldi.app'],
      win: ['Vivaldi/Application/vivaldi.exe'],
      linux: ['vivaldi', 'vivaldi-stable', 'com.vivaldi.Vivaldi'],
    },
    mac: ['Vivaldi'],
    win: ['Local/Vivaldi/User Data'],
    linux: ['.config/vivaldi', '.var/app/com.vivaldi.Vivaldi/config/vivaldi'],
  },
  {
    id: 'opera',
    name: 'Opera',
    format: 'chromium',
    apps: {
      mac: ['Opera.app'],
      win: [
        'Programs/Opera/opera.exe',
        'Programs/Opera/launcher.exe',
        'Opera/opera.exe',
        'Opera/launcher.exe',
      ],
      linux: ['opera', 'com.opera.Opera'],
    },
    mac: ['com.operasoftware.Opera'],
    win: ['Roaming/Opera Software/Opera Stable'],
    linux: ['.config/opera', '.var/app/com.opera.Opera/config/opera'],
  },
  {
    id: 'opera-gx',
    name: 'Opera GX',
    format: 'chromium',
    apps: {
      mac: ['Opera GX.app'],
      win: ['Programs/Opera GX/opera.exe', 'Programs/Opera GX/launcher.exe'],
    },
    mac: ['com.operasoftware.OperaGX'],
    win: ['Roaming/Opera Software/Opera GX Stable'],
  },
  {
    id: 'chromium',
    name: 'Chromium',
    format: 'chromium',
    apps: {
      mac: ['Chromium.app'],
      win: ['Chromium/Application/chrome.exe'],
      linux: ['chromium', 'chromium-browser', 'org.chromium.Chromium'],
    },
    mac: ['Chromium'],
    win: ['Local/Chromium/User Data'],
    linux: [
      '.config/chromium',
      'snap/chromium/common/chromium',
      '.var/app/org.chromium.Chromium/config/chromium',
    ],
  },
  {
    id: 'zen',
    name: 'Zen',
    format: 'firefox',
    apps: {
      mac: ['Zen.app', 'Zen Browser.app'],
      win: ['Zen Browser/zen.exe'],
      linux: ['zen', 'zen-browser', 'zen-bin', 'app.zen_browser.zen'],
    },
    mac: ['zen/Profiles'],
    win: ['Roaming/zen/Profiles'],
    linux: ['.zen', '.var/app/app.zen_browser.zen/.zen'],
  },
  {
    id: 'librewolf',
    name: 'LibreWolf',
    format: 'firefox',
    apps: {
      mac: ['LibreWolf.app'],
      win: ['LibreWolf/librewolf.exe'],
      linux: ['librewolf', 'io.gitlab.librewolf-community'],
    },
    mac: ['librewolf/Profiles'],
    win: ['Roaming/librewolf/Profiles'],
    linux: ['.librewolf', '.var/app/io.gitlab.librewolf-community/.librewolf'],
  },
];

function resolveDirectory({ platform, home, env }: ISystem, relative: string): string {
  if (platform === 'darwin') return path.join(home, 'Library/Application Support', relative);
  if (platform !== 'win32') return path.join(home, relative);

  const [root, ...rest] = relative.split('/');
  const base =
    (root === 'Local' ? env.LOCALAPPDATA : env.APPDATA) ?? path.join(home, 'AppData', root);
  return path.join(base, ...rest);
}

export function appDirectories({ platform, home, env }: Omit<ISystem, 'appDirectories'>): string[] {
  if (platform === 'darwin') return ['/Applications', path.join(home, 'Applications')];
  if (platform === 'win32') {
    return [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(
      (directory) => directory !== undefined,
    );
  }
  return [
    ...(env.PATH ?? '').split(':').filter(Boolean),
    '/snap/bin',
    '/var/lib/flatpak/exports/bin',
    path.join(home, '.local/share/flatpak/exports/bin'),
  ];
}

function forPlatform({ mac, win, linux }: IPaths, platform: NodeJS.Platform): string[] {
  return (platform === 'darwin' ? mac : platform === 'win32' ? win : linux) ?? [];
}

export function knownBrowsers(system: ISystem): IKnownBrowser[] {
  return LOCATIONS.map(({ id, name, format, apps, ...data }) => ({
    id,
    name,
    format,
    apps: system.appDirectories.flatMap((directory) =>
      forPlatform(apps, system.platform).map((app) => path.join(directory, app)),
    ),
    directories: forPlatform(data, system.platform).map((directory) =>
      resolveDirectory(system, directory),
    ),
  }));
}
