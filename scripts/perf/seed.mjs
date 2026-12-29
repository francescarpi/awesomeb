import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ENGINE_CACHES = [
  'adblocker-engine.bin',
  'adblocker-cosmetic-engine.bin',
  'safe-browsing-engine.bin',
];

const TABS_PER_DESKTOP = [6, 22, 2, 7, 9, 10, 0, 0];
const CLOSED_TABS = 14;
const HISTORY_ENTRIES = 20;
const PAGE_STATE_BYTES = 4900;
const FAVICONS = 100;
const VISITED_URLS = 277;
const VISITS_PER_URL = 5;

const sha = (value) => createHash('sha256').update(value).digest('hex');

export function dataFolder(instance) {
  return join(homedir(), `.awesomeb-${instance}`);
}

export function seed({ instance, port, scale }) {
  const folder = dataFolder(instance);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });

  for (const file of ENGINE_CACHES) {
    const source = join(homedir(), '.awesomeb.dev', file);
    if (existsSync(source)) copyFileSync(source, join(folder, file));
  }

  const page = (id) => `http://127.0.0.1:${port}/page/${id}`;
  const write = (name, data) => writeFileSync(join(folder, name), JSON.stringify(data, null, '\t'));
  const now = Date.now();

  let tabId = 0;
  let containerId = 0;
  const tabs = {};
  const byTab = {};

  const favicons = Object.fromEntries(
    Array.from({ length: FAVICONS * scale }, (_, i) => [
      sha(`icon-${i}`),
      {
        created: now,
        imgData: `data:image/png;base64,${randomBytes(1500).toString('base64')}`,
      },
    ]),
  );
  const faviconHashes = Object.keys(favicons);

  const container = (closed) => {
    const id = ++tabId;
    const url = page(id);
    tabs[id] = {
      index: HISTORY_ENTRIES - 1,
      entries: Array.from({ length: HISTORY_ENTRIES }, (_, i) => ({
        url: i === HISTORY_ENTRIES - 1 ? url : `${url}?step=${i}`,
        title: `Page ${id} step ${i}`,
        pageState: randomBytes(PAGE_STATE_BYTES).toString('base64'),
      })),
    };
    const favicon = faviconHashes[id % faviconHashes.length];
    byTab[id] = { latest: favicon, favicons: [favicon] };
    return {
      id: ++containerId,
      divider: false,
      childrenCollapsed: false,
      tabs: [
        {
          id,
          partitionId: 'default',
          title: `Page ${id}`,
          customTitle: null,
          url,
          closedAt: closed ? now - id * 1000 : null,
          openTabsAsChild: false,
          emoji: null,
          pinnedUrl: null,
        },
      ],
      children: [],
    };
  };

  const desktops = TABS_PER_DESKTOP.map((count, i) => ({
    id: i + 1,
    shortName: null,
    longName: null,
    theme: 'default',
    protection: null,
    tabContainers: Array.from({ length: count * scale }, (_, n) =>
      container(i === 1 && n < CLOSED_TABS),
    ),
  }));

  write('config.json', {
    searchEngines: [
      { code: 'local', label: 'Local', url: `http://127.0.0.1:${port}/search?q={query}` },
    ],
    locale: 'en',
    closedTabsMaxLength: 30,
    starRequestSeen: true,
  });
  write('session.json', {
    windows: [
      {
        id: 1,
        bounds: { x: 60, y: 60, width: 1300, height: 850 },
        selectedDesktopId: 1,
        sidebarCollapsed: false,
        desktops,
      },
    ],
  });
  write('history.json', { tabs });
  write('favicons.json', { favicons, byTab, byUrl: {} });
  write('visit-history.json', {
    history: Array.from({ length: VISITED_URLS * scale }, (_, i) => ({
      id: page(`visited-${i}`),
      url: page(`visited-${i}`),
      title: `Visited ${i}`,
      lastVisitTime: now - i * 60_000,
      visitCount: VISITS_PER_URL,
      visits: Array.from({ length: VISITS_PER_URL }, () => ({
        visitId: randomUUID(),
        url: page(`visited-${i}`),
        title: `Visited ${i}`,
        visitTime: now - i * 60_000,
        referringVisitId: '',
        transition: 'link',
        isLocal: false,
      })),
    })),
  });

  return folder;
}
