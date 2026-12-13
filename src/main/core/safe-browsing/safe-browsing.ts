import { ElectronBlocker, Request } from '@ghostery/adblocker-electron';
import type { TSafeBrowsingThreat } from '~/types';
import { promises as fs } from 'fs';
import path from 'path';
import log from 'electron-log';
import { userDataPath } from '@/paths';
import { detectDeceptiveUrl } from './heuristics';

const scopeLog = log.scope('SafeBrowsing');

export const SAFE_BROWSING_LISTS = [
  'https://malware-filter.gitlab.io/malware-filter/phishing-filter-ag.txt',
  'https://ublockorigin.github.io/uAssets/filters/badware.min.txt',
];

const ENGINE_CACHE_FILE = 'safe-browsing-engine.bin';
const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;
const RETRY_INITIAL_DELAY_MS = 60 * 1000;
const RETRY_MAX_DELAY_MS = 30 * 60 * 1000;

export class SafeBrowsing {
  private _engine: ElectronBlocker | null = null;
  private _enabled = false;
  private _loading: Promise<void> | null = null;
  private _refreshTimer: NodeJS.Timeout | null = null;
  private _retryTimer: NodeJS.Timeout | null = null;
  private _retryDelay = RETRY_INITIAL_DELAY_MS;
  private readonly _allowedUrls = new Set<string>();

  get isEnabled(): boolean {
    return this._enabled;
  }

  get isReady(): boolean {
    return this._engine !== null;
  }

  private get cachePath(): string {
    return path.join(userDataPath(), ENGINE_CACHE_FILE);
  }

  private async readCache(): Promise<{ engine: ElectronBlocker; fresh: boolean } | null> {
    try {
      const stats = await fs.stat(this.cachePath);
      const buffer = await fs.readFile(this.cachePath);
      return {
        engine: ElectronBlocker.deserialize(new Uint8Array(buffer)),
        fresh: Date.now() - stats.mtimeMs < REFRESH_INTERVAL_MS,
      };
    } catch {
      return null;
    }
  }

  private async download(): Promise<boolean> {
    try {
      const engine = await ElectronBlocker.fromLists(fetch, SAFE_BROWSING_LISTS, {
        loadCosmeticFilters: false,
      });
      this._engine = engine;
      this._retryDelay = RETRY_INITIAL_DELAY_MS;
      await fs.writeFile(this.cachePath, engine.serialize()).catch((error) => {
        scopeLog.warn('Could not cache the safe browsing engine:', error);
      });
      return true;
    } catch (error) {
      scopeLog.error('Could not download the safe browsing lists:', error);
      this.scheduleRetry();
      return false;
    }
  }

  private scheduleRetry(): void {
    if (!this._enabled || this._engine || this._retryTimer) {
      return;
    }

    const delay = this._retryDelay;
    this._retryDelay = Math.min(delay * 2, RETRY_MAX_DELAY_MS);
    this._retryTimer = setTimeout(() => {
      this._retryTimer = null;
      void this.download();
    }, delay);
    this._retryTimer.unref?.();
  }

  private clearRetry(): void {
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }
    this._retryDelay = RETRY_INITIAL_DELAY_MS;
  }

  private async load(): Promise<void> {
    const cached = await this.readCache();
    if (cached) {
      this._engine = cached.engine;
      if (cached.fresh) {
        return;
      }
    }
    await this.download();
  }

  async enable(): Promise<void> {
    this._enabled = true;

    if (!this._loading) {
      this._loading = this.load().finally(() => {
        this._loading = null;
      });
    }

    if (!this._refreshTimer) {
      this._refreshTimer = setInterval(() => {
        void this.download();
      }, REFRESH_INTERVAL_MS);
      this._refreshTimer.unref?.();
    }

    await this._loading;
  }

  disable(): void {
    this._enabled = false;
    this.clearRetry();
    if (this._refreshTimer) {
      clearInterval(this._refreshTimer);
      this._refreshTimer = null;
    }
  }

  async apply(enabled: boolean): Promise<void> {
    if (enabled) {
      await this.enable();
    } else {
      this.disable();
    }
  }

  allow(url: string): void {
    this._allowedUrls.add(url);
  }

  check(url: string): TSafeBrowsingThreat | null {
    if (!this._enabled) {
      return null;
    }

    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    if (this._allowedUrls.has(url)) {
      return null;
    }

    if (this._engine?.match(Request.fromRawDetails({ url, type: 'main_frame' })).match) {
      return 'blocklist';
    }

    return detectDeceptiveUrl(parsed);
  }
}
