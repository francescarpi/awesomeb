import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { IBookmarksImportSource } from '~/types';
import {
  appDirectories,
  knownBrowsers,
  type IKnownBrowser,
  type ISystem,
  type TBookmarksFormat,
} from './browsers';
import { parseChromiumBookmarks } from './chromium';
import { readFirefoxBookmarks } from './firefox';
import { parseHtmlBookmarks } from './html';
import { parseSafariBookmarks } from './safari';
import type { IImportedBookmarks } from './types';

const FILES: Record<TBookmarksFormat, string[]> = {
  chromium: ['Bookmarks', 'AccountBookmarks'],
  firefox: ['places.sqlite'],
  safari: ['Bookmarks.plist'],
};

export interface IDetectedSource extends IBookmarksImportSource {
  format: TBookmarksFormat;
  files: string[];
}

interface IProfile {
  directory: string;
  name: string;
  files: string[];
}

function currentSystem(): ISystem {
  const system = { platform: process.platform, home: os.homedir(), env: process.env };
  return { ...system, appDirectories: appDirectories(system) };
}

async function exists(file: string): Promise<boolean> {
  return fs.stat(file).then(
    (stats) => stats.isFile(),
    () => false,
  );
}

async function chromiumProfileNames(directory: string): Promise<Record<string, string>> {
  try {
    const state = JSON.parse(await fs.readFile(path.join(directory, 'Local State'), 'utf8')) as {
      profile?: { info_cache?: Record<string, { name?: string }> };
    };
    return Object.fromEntries(
      Object.entries(state.profile?.info_cache ?? {}).map(([id, { name }]) => [id, name || id]),
    );
  } catch {
    return {};
  }
}

async function findProfiles(root: string, format: TBookmarksFormat): Promise<IProfile[]> {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const subdirectories = entries.filter((entry) => entry.isDirectory()).map(({ name }) => name);
  const names = format === 'chromium' ? await chromiumProfileNames(root) : {};

  const profiles = await Promise.all(
    ['', ...(format === 'safari' ? [] : subdirectories.toSorted())].map(async (id) => {
      const directory = path.join(root, id);
      const files: string[] = [];
      for (const name of FILES[format]) {
        const file = path.join(directory, name);
        if (await exists(file)) files.push(file);
      }
      const name = names[id] ?? (format === 'firefox' ? id.replace(/^[^.]*\./, '') : id);
      return { directory, name, files };
    }),
  );
  return profiles.filter(({ files }) => files.length > 0);
}

async function isInstalled({ apps }: IKnownBrowser): Promise<boolean> {
  const found = await Promise.all(
    apps.map((app) =>
      fs.lstat(app).then(
        () => true,
        () => false,
      ),
    ),
  );
  return found.includes(true);
}

async function browserSources(browser: IKnownBrowser): Promise<IDetectedSource[]> {
  if (!(await isInstalled(browser))) return [];

  const profiles = (
    await Promise.all(
      browser.directories.map((directory) => findProfiles(directory, browser.format)),
    )
  ).flat();

  return profiles.map(({ directory, name, files }) => ({
    id: `${browser.id}:${directory}`,
    browser: browser.name,
    profile: profiles.length > 1 ? name || null : null,
    format: browser.format,
    files,
  }));
}

export async function detectSources(system = currentSystem()): Promise<IDetectedSource[]> {
  return (await Promise.all(knownBrowsers(system).map(browserSources))).flat();
}

async function readFile(
  file: string,
  format: TBookmarksFormat,
  mobileTitle: string,
): Promise<IImportedBookmarks> {
  switch (format) {
    case 'chromium':
      return parseChromiumBookmarks(await fs.readFile(file, 'utf8'), mobileTitle);
    case 'firefox':
      return await readFirefoxBookmarks(file, mobileTitle);
    case 'safari':
      return parseSafariBookmarks(await fs.readFile(file));
  }
}

export async function readSource(
  { files, format }: IDetectedSource,
  mobileTitle: string,
): Promise<IImportedBookmarks[]> {
  return await Promise.all(files.map((file) => readFile(file, format, mobileTitle)));
}

export async function readHtmlFile(file: string): Promise<IImportedBookmarks> {
  return parseHtmlBookmarks(await fs.readFile(file, 'utf8'));
}
