import { ElectronBlocker, Request, adsAndTrackingLists } from '@ghostery/adblocker-electron';
import type { Session } from 'electron';
import type { IAdBlockerCosmetics } from '~/types';
import type { ICosmeticsRequest } from './types';
import { promises as fs } from 'fs';
import path from 'path';
import log from 'electron-log';
import { userDataPath } from '@/paths';

const scopeLog = log.scope('AdBlocker');

const ENGINE_CACHE_FILE = 'adblocker-engine.bin';
const COSMETIC_ENGINE_CACHE_FILE = 'adblocker-cosmetic-engine.bin';
const ENGINE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PLAYBACK_BREAKING_SCRIPTLET_MARKERS = ['serverContract'];

function breaksPlayback(script: string): boolean {
  return PLAYBACK_BREAKING_SCRIPTLET_MARKERS.some((marker) => script.includes(marker));
}

export class AdBlocker {
  private _networkBlocker: ElectronBlocker | null = null;
  private _cosmeticBlocker: ElectronBlocker | null = null;
  private _sessions: Session[] = [];
  private _loading: Promise<void> | null = null;
  private _requested = false;

  get isBlocking(): boolean {
    return this._networkBlocker !== null && this._sessions.length > 0;
  }

  isBlockingIn(session: Session): boolean {
    return this._sessions.includes(session);
  }

  private get engineCachePath(): string {
    return path.join(userDataPath(), ENGINE_CACHE_FILE);
  }

  private get cosmeticEngineCachePath(): string {
    return path.join(userDataPath(), COSMETIC_ENGINE_CACHE_FILE);
  }

  private async readCachedEngine(cachePath: string): Promise<ElectronBlocker | null> {
    try {
      const stats = await fs.stat(cachePath);
      if (Date.now() - stats.mtimeMs > ENGINE_CACHE_MAX_AGE_MS) {
        return null;
      }
      const buffer = await fs.readFile(cachePath);
      return ElectronBlocker.deserialize(new Uint8Array(buffer));
    } catch {
      return null;
    }
  }

  private async writeCachedEngine(blocker: ElectronBlocker, cachePath: string): Promise<void> {
    try {
      await fs.writeFile(cachePath, blocker.serialize());
    } catch (error) {
      scopeLog.warn('Could not cache the ad blocker engine:', error);
    }
  }

  private async load(): Promise<void> {
    const cached = await this.readCachedEngine(this.engineCachePath);

    if (cached) {
      this._networkBlocker = cached;
    } else {
      try {
        const blocker = await ElectronBlocker.fromLists(fetch, adsAndTrackingLists, {
          loadCosmeticFilters: false,
        });
        await this.writeCachedEngine(blocker, this.engineCachePath);
        this._networkBlocker = blocker;
      } catch (error) {
        scopeLog.error('Could not load the ad blocker filter lists:', error);
        return;
      }
    }

    const cachedCosmetic = await this.readCachedEngine(this.cosmeticEngineCachePath);

    if (cachedCosmetic) {
      this._cosmeticBlocker = cachedCosmetic;
    } else {
      try {
        const blocker = await ElectronBlocker.fromLists(fetch, adsAndTrackingLists, {
          loadNetworkFilters: false,
        });
        await this.writeCachedEngine(blocker, this.cosmeticEngineCachePath);
        this._cosmeticBlocker = blocker;
      } catch (error) {
        scopeLog.error('Could not load the ad blocker cosmetic filters:', error);
      }
    }
  }

  async init(sessions: Session[]): Promise<void> {
    this._requested = true;

    if (!this._loading) {
      this._loading = this.load().catch((error) => {
        scopeLog.error('Could not initialize the ad blocker:', error);
      });
    }

    await this._loading;

    if (!this._requested) {
      return;
    }

    this.enableInSessions(sessions);
  }

  async enable(sessions: Session[]): Promise<void> {
    this._requested = true;

    if (!this._networkBlocker) {
      await this.init(sessions);
      return;
    }

    this.enableInSessions(sessions);
  }

  private enableInSessions(sessions: Session[]): void {
    if (!this._networkBlocker) {
      return;
    }

    for (const session of sessions) {
      if (this._sessions.includes(session)) {
        continue;
      }
      this._networkBlocker.enableBlockingInSession(session);
      this._sessions.push(session);
    }
  }

  disableInSession(session: Session): void {
    if (!this._sessions.includes(session)) {
      return;
    }
    this._networkBlocker?.disableBlockingInSession(session);
    this._sessions = this._sessions.filter((s) => s !== session);
  }

  async disable(): Promise<void> {
    this._requested = false;

    if (this._networkBlocker) {
      for (const session of this._sessions) {
        this._networkBlocker.disableBlockingInSession(session);
      }
    }
    this._sessions = [];
  }

  getCosmetics({
    session,
    url,
    frameId,
    processId,
    features,
  }: ICosmeticsRequest): IAdBlockerCosmetics | null {
    if (!this._cosmeticBlocker || !this.isBlockingIn(session)) {
      return null;
    }

    const { hostname, domain } = Request.fromRawDetails({ url });
    const isFirstRun = features === undefined;

    const { active, styles, scripts } = this._cosmeticBlocker.getCosmeticsFilters({
      url,
      hostname,
      domain,
      classes: features?.classes,
      hrefs: features?.hrefs,
      ids: features?.ids,
      getBaseRules: isFirstRun,
      getInjectionRules: isFirstRun,
      getExtendedRules: false,
      getRulesFromHostname: isFirstRun,
      getRulesFromDOM: !isFirstRun,
      callerContext: { frameId, processId, lifecycle: isFirstRun ? 'start' : 'dom-update' },
    });

    if (active === false) {
      return null;
    }

    return {
      styles,
      scripts: scripts.filter((script) => !breaksPlayback(script)),
      mutationObserver: this._cosmeticBlocker.config.enableMutationObserver,
    };
  }

  async apply(enabled: boolean, sessions: Session[]): Promise<void> {
    if (enabled) {
      await this.enable(sessions);
    } else {
      await this.disable();
    }
  }
}
