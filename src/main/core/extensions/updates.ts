import log from 'electron-log';
import type { IExtension } from './schemes';
import { downloadCrx, parseCrx } from './crx';
import { readCrxManifest } from './install';
import { fetchWithSignal, readLimitedBody, withTimeout, type TFetchWithSignal } from './stream';
import { compareChromeVersions, parseChromeVersion } from './version';
import { grantsWithin, sameGrants } from '@/core/webstore/permissions';

const scopeLog = log.scope('ExtensionUpdater');

const UPDATE_URL = 'https://clients2.google.com/service/update2/crx';
const EXTENSION_ID_PATTERN = /^[a-p]{32}$/;
const MAX_RESPONSE_LENGTH = 1024 * 1024;
const MAX_IDS_PER_REQUEST = 25;
export const UPDATE_INITIAL_DELAY_MS = 60 * 1000;
export const UPDATE_INTERVAL_MS = 5 * 60 * 60 * 1000;
export const UPDATE_CHECK_TIMEOUT_MS = 60 * 1000;

export type TUpdateCheckResult =
  | { status: 'ok'; version: string }
  | { status: 'noupdate' }
  | { status: 'error'; reason: string };

export interface IUpdateCheckEntry {
  id: string;
  version: string;
}

export interface IPendingUpdate {
  id: string;
  currentVersion: string;
  version: string;
}

export interface IUpdateRunResult {
  checked: string[];
  updated: string[];
  pending: string[];
  failed: string[];
}

export interface IInstallOptions {
  update?: { fromVersion: string };
}

export interface IUpdatableExtensions {
  readonly all: IExtension[];
  getExtension(id: string): IExtension | null;
  isInstalling(id: string): boolean;
  installFromCrx(
    crx: Buffer,
    expectedId: string,
    confirmedManifest?: Record<string, unknown>,
    options?: IInstallOptions,
  ): Promise<IExtension>;
}

export interface IExtensionUpdaterDeps {
  fetch: TFetchWithSignal;
  chromeVersion: string;
  isOnline: () => boolean;
  checkTimeoutMs?: number;
  downloadTimeoutMs?: number;
}

interface IXmlElement {
  name: string;
  attributes: Map<string, string>;
  children: IXmlElement[];
}

const NAME = '[A-Za-z_][\\w.:-]*';
const TOKEN = new RegExp(
  `<\\?xml(?:\\s+${NAME}\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*\\s*\\?>` +
    `|<\\/(${NAME})\\s*>` +
    `|<(${NAME})((?:\\s+${NAME}\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(\\/?)>` +
    `|[^<]+`,
  'y',
);
const ATTRIBUTE = new RegExp(`(${NAME})\\s*=\\s*(?:"([^"<]*)"|'([^'<]*)')`, 'g');
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function unexpected(): Error {
  return new Error('Unexpected update response');
}

function decodeEntities(value: string): string {
  return value.replace(/&([^;&]*);?/g, (match, name: string) => {
    if (!match.endsWith(';') || !(name in ENTITIES)) throw unexpected();
    return ENTITIES[name];
  });
}

function parseAttributes(source: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const match of source.matchAll(ATTRIBUTE)) {
    if (attributes.has(match[1])) throw unexpected();
    attributes.set(match[1], decodeEntities(match[2] ?? match[3]));
  }
  return attributes;
}

function parseXml(xml: string): IXmlElement {
  const source = xml.replace(/^\uFEFF/, '');
  const stack: IXmlElement[] = [];
  let root: IXmlElement | null = null;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const start = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) throw unexpected();
    const [token, closing, opening, attributes, selfClosing] = match;
    if (token.startsWith('<?xml')) {
      if (start !== 0) throw unexpected();
    } else if (closing) {
      const element = stack.pop();
      if (!element || element.name !== closing) throw unexpected();
    } else if (opening) {
      if (root && stack.length === 0) throw unexpected();
      const element: IXmlElement = {
        name: opening,
        attributes: parseAttributes(attributes),
        children: [],
      };
      if (stack.length > 0) stack[stack.length - 1].children.push(element);
      else root = element;
      if (!selfClosing) stack.push(element);
    } else if (token.trim() !== '') {
      throw unexpected();
    }
  }
  if (!root || stack.length > 0) throw unexpected();
  return root;
}

export function buildUpdateCheckUrl(entries: IUpdateCheckEntry[], chromeVersion: string): string {
  const url = new URL(UPDATE_URL);
  url.searchParams.set('response', 'updatecheck');
  url.searchParams.set('prodversion', chromeVersion);
  url.searchParams.set('acceptformat', 'crx3');
  for (const { id, version } of entries) {
    if (!EXTENSION_ID_PATTERN.test(id)) throw new Error(`Invalid extension id: ${id}`);
    if (!parseChromeVersion(version)) throw new Error(`Invalid extension version: ${version}`);
    url.searchParams.append('x', `id=${id}&v=${version}&uc`);
  }
  return url.toString();
}

function readApp(app: IXmlElement): TUpdateCheckResult {
  const appStatus = app.attributes.get('status');
  if (appStatus !== 'ok') return { status: 'error', reason: appStatus ?? 'missing status' };
  const checks = app.children.filter((child) => child.name === 'updatecheck');
  if (checks.length > 1) throw unexpected();
  if (checks.length === 0) return { status: 'error', reason: 'missing updatecheck' };
  const status = checks[0].attributes.get('status');
  if (status === 'noupdate') return { status: 'noupdate' };
  if (status !== 'ok') return { status: 'error', reason: status ?? 'missing status' };
  const version = checks[0].attributes.get('version');
  if (!version || !parseChromeVersion(version)) throw unexpected();
  return { status: 'ok', version };
}

export function parseUpdateCheckResponse(xml: string): Map<string, TUpdateCheckResult> {
  const root = parseXml(xml);
  if (root.name !== 'gupdate') throw unexpected();
  const results = new Map<string, TUpdateCheckResult>();
  for (const app of root.children.filter((child) => child.name === 'app')) {
    const id = app.attributes.get('appid');
    if (!id || !EXTENSION_ID_PATTERN.test(id) || results.has(id)) throw unexpected();
    results.set(id, readApp(app));
  }
  return results;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

type TApplyOutcome = 'updated' | 'pending' | 'skipped';

export class ExtensionUpdater {
  private readonly _pending = new Map<string, IPendingUpdate>();
  private _running = false;
  private _stopped = false;
  private _initialTimer: ReturnType<typeof setTimeout> | null = null;
  private _intervalTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly _extensions: IUpdatableExtensions,
    private readonly _deps: IExtensionUpdaterDeps,
  ) {}

  get pending(): IPendingUpdate[] {
    return [...this._pending.values()];
  }

  start(initialDelayMs = UPDATE_INITIAL_DELAY_MS, intervalMs = UPDATE_INTERVAL_MS): void {
    this.stop();
    this._stopped = false;
    this._initialTimer = setTimeout(() => {
      this._initialTimer = null;
      this._intervalTimer = setInterval(() => void this.runScheduled(), intervalMs);
      void this.runScheduled();
    }, initialDelayMs);
  }

  stop(): void {
    this._stopped = true;
    if (this._initialTimer !== null) {
      clearTimeout(this._initialTimer);
      this._initialTimer = null;
    }
    if (this._intervalTimer !== null) {
      clearInterval(this._intervalTimer);
      this._intervalTimer = null;
    }
  }

  async checkNow(): Promise<IUpdateRunResult | null> {
    if (this._running) {
      scopeLog.info('Update check already running, skipping');
      return null;
    }
    if (!this._deps.isOnline()) {
      scopeLog.info('Offline, skipping extension update check');
      return null;
    }
    this._running = true;
    try {
      return await this.run();
    } finally {
      this._running = false;
    }
  }

  private async runScheduled(): Promise<void> {
    try {
      await this.checkNow();
    } catch (err) {
      scopeLog.error('Extension update check failed', err);
    }
  }

  private async run(): Promise<IUpdateRunResult> {
    const installed = this._extensions.all.filter((ext) => {
      if (ext.source !== 'webstore') return false;
      if (parseChromeVersion(ext.manifest.version)) return true;
      scopeLog.warn(`Skipping update of ${ext.id}: invalid version ${ext.manifest.version}`);
      return false;
    });
    const result: IUpdateRunResult = {
      checked: installed.map((ext) => ext.id),
      updated: [],
      pending: [],
      failed: [],
    };
    for (const id of this._pending.keys()) {
      if (!installed.some((ext) => ext.id === id)) this._pending.delete(id);
    }

    for (const group of chunk(installed, MAX_IDS_PER_REQUEST)) {
      if (this._stopped) break;
      let checks: Map<string, TUpdateCheckResult>;
      try {
        checks = await this.fetchUpdateCheck(group);
      } catch (err) {
        scopeLog.warn('Extension update check request failed', err);
        result.failed.push(...group.map((ext) => ext.id));
        continue;
      }

      for (const extension of group) {
        if (this._stopped) break;
        const check = checks.get(extension.id);
        const current = extension.manifest.version;
        if (check?.status !== 'ok' || (compareChromeVersions(check.version, current) ?? 0) <= 0) {
          if (check?.status === 'error') {
            scopeLog.warn(`Update check for ${extension.id} returned ${check.reason}`);
          }
          this._pending.delete(extension.id);
          continue;
        }
        if (this._extensions.isInstalling(extension.id)) {
          scopeLog.info(`Skipping update of ${extension.id}: install in progress`);
          continue;
        }
        try {
          const outcome = await this.apply(extension);
          if (outcome === 'updated') result.updated.push(extension.id);
          if (outcome === 'pending') result.pending.push(extension.id);
        } catch (err) {
          scopeLog.warn(`Could not update extension ${extension.id}`, err);
          result.failed.push(extension.id);
        }
      }
    }
    return result;
  }

  private async fetchUpdateCheck(group: IExtension[]): Promise<Map<string, TUpdateCheckResult>> {
    const url = buildUpdateCheckUrl(
      group.map((ext) => ({ id: ext.id, version: ext.manifest.version })),
      this._deps.chromeVersion,
    );
    const timeoutMs = this._deps.checkTimeoutMs ?? UPDATE_CHECK_TIMEOUT_MS;
    return withTimeout(timeoutMs, 'Update check timed out', async (signal) => {
      const response = await fetchWithSignal(this._deps.fetch, url, signal);
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(`Update check failed with status ${response.status}`);
      }
      const body = await readLimitedBody(response, MAX_RESPONSE_LENGTH, unexpected, signal);
      return parseUpdateCheckResponse(body.toString('utf-8'));
    });
  }

  private async apply(extension: IExtension): Promise<TApplyOutcome> {
    const { id } = extension;
    const currentVersion = extension.manifest.version;
    const crx = await downloadCrx(id, this._deps.chromeVersion, this._deps.fetch, {
      timeoutMs: this._deps.downloadTimeoutMs,
    });
    if (this._stopped) return 'skipped';
    const { publicKey, zip } = parseCrx(crx, id);
    const next = readCrxManifest(zip, publicKey);
    const version = next.version as string;
    if ((compareChromeVersions(version, currentVersion) ?? 0) <= 0) {
      scopeLog.info(`Downloaded ${id} ${version} is not newer than ${currentVersion}`);
      return 'skipped';
    }

    const current = extension.manifest as Record<string, unknown>;
    const options: IInstallOptions = { update: { fromVersion: currentVersion } };
    if (sameGrants(next, current)) {
      await this._extensions.installFromCrx(crx, id, current, options);
    } else if (grantsWithin(next, current)) {
      await this._extensions.installFromCrx(crx, id, undefined, options);
    } else {
      this._pending.set(id, { id, currentVersion, version });
      scopeLog.warn(
        `Update of ${id} to ${version} requests new permissions; keeping ${currentVersion}`,
      );
      return 'pending';
    }
    this._pending.delete(id);
    scopeLog.info(`Updated extension ${id} from ${currentVersion} to ${version}`);
    return 'updated';
  }
}
