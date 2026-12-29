import { CachedStore } from '@/core/store';
import { nativeImage, type NativeImage } from 'electron';
import {
  type TFaviconsStore,
  FaviconsStoreScheme,
  type IFavicon,
  type TFaviconData,
} from './schemes';
import { userDataPath } from '@/paths';
import { validateStore } from '@/core/validation';
import type { TTabId } from '~/types';
import { createHash } from 'crypto';
import { fetchFaviconUsingNet } from '@/core';
import { DEFAULT_FAVICON, FAVICON_DAYS_EXPIRATION } from './constants';
import log from 'electron-log';

const scopeLog = log.scope('Favicons');

const WRITE_DELAY = 1000;
const MAX_CACHED_IMAGES = 500;

export interface IFaviconsOptions {
  onByUrlChange?: () => void;
}

export class Favicons extends CachedStore<TFaviconsStore> {
  private readonly requestTokens = new Map<TTabId, number>();
  private readonly images = new Map<string, { imgData: TFaviconData; image: NativeImage }>();
  private readonly fallbackImages = new Map<number, NativeImage>();
  private requestSequence = 0;
  private readonly onByUrlChange?: () => void;

  constructor(opts?: IFaviconsOptions) {
    const defaults: TFaviconsStore = { favicons: {}, byTab: {}, byUrl: {} };

    super({
      name: 'favicons',
      cwd: userDataPath(),
      defaults,
      // Lets electron-store recover on its own when favicons.json is corrupted
      // (invalid JSON or schema mismatch) instead of throwing during construction.
      clearInvalidConfig: true,
      writeDelay: WRITE_DELAY,
    });

    this.store = validateStore(FaviconsStoreScheme, this.store, 'Favicons', defaults);
    this.onByUrlChange = opts?.onByUrlChange;
  }

  async parseFavicon(
    tabId: TTabId,
    faviconUrl: string,
    tabUrl: string,
    opts?: { persist?: boolean; canFetch?: (url: string) => Promise<boolean> },
  ): Promise<TFaviconData | null> {
    const persist = opts?.persist ?? true;
    const token = ++this.requestSequence;
    this.requestTokens.set(tabId, token);
    const isStale = () => this.requestTokens.get(tabId) !== token;

    const faviconUrlHash = this.makeHash(faviconUrl);
    const favicon = this.get(`favicons.${faviconUrlHash}`);

    let faviconImgData: TFaviconData | null;

    if (favicon && !this.isExpired(favicon)) {
      faviconImgData = favicon.imgData;
    } else {
      try {
        faviconImgData = await fetchFaviconUsingNet(faviconUrl, opts?.canFetch);
      } catch (err) {
        scopeLog.warn(`Failed to fetch favicon from ${faviconUrl}:`, err);
        return null;
      }

      if (!faviconImgData || isStale()) {
        return null;
      }

      if (persist) {
        const faviconStore: IFavicon = {
          created: Date.now(),
          imgData: faviconImgData,
        };

        this.set(`favicons.${faviconUrlHash}`, faviconStore);
      }
    }

    if (isStale()) {
      return null;
    }

    if (!persist) {
      return faviconImgData;
    }

    const known: string[] = this.get(`byTab.${tabId}`)?.favicons ?? [];
    this.set(`byTab.${tabId}`, {
      latest: faviconUrlHash,
      favicons: known.includes(faviconUrlHash) ? known : [...known, faviconUrlHash],
    });

    const normalizedTabUrl = this.makeUrlHash(tabUrl);
    if (this.get(`byUrl.${normalizedTabUrl}`) !== faviconUrlHash) {
      this.set(`byUrl.${normalizedTabUrl}`, faviconUrlHash);
      this.onByUrlChange?.();
    }

    return faviconImgData;
  }

  getLastTabFavicon(tabId: TTabId): TFaviconData | null {
    const lastHash = this.get(`byTab.${tabId}.latest`);
    if (!lastHash) {
      return null;
    }

    const lastFavicon = this.get(`favicons.${lastHash}`);
    if (!lastFavicon) {
      scopeLog.error(
        `There is an inconsistency. Tab id ${tabId} has latest has favicon but not the data`,
      );
      return null;
    }

    return lastFavicon.imgData;
  }

  deleteFavicon(tabId: TTabId) {
    this.requestTokens.delete(tabId);
    const byTab = this.get(`byTab.${tabId}`);
    if (!byTab) {
      return;
    }

    const { [String(tabId)]: _removed, ...remainingByTab } = this.store.byTab;
    const referenced = this.referencedHashes(remainingByTab, this.store.byUrl);
    const favicons = { ...this.store.favicons };
    for (const hash of new Set([byTab.latest, ...byTab.favicons])) {
      if (!referenced.has(hash)) {
        delete favicons[hash];
      }
    }

    this.store = { ...this.store, favicons, byTab: remainingByTab };
  }

  async cleanExpiredFavicons({
    keepUrls,
    keepTabIds,
  }: {
    keepUrls: string[];
    keepTabIds: TTabId[];
  }): Promise<void> {
    const { favicons, byUrl } = this.store;
    const keptTabIds = new Set(keepTabIds.map(String));
    const byTab = Object.fromEntries(
      Object.entries(this.store.byTab).filter(([tabId]) => keptTabIds.has(tabId)),
    );
    const droppedTabs = Object.keys(this.store.byTab).length - Object.keys(byTab).length;
    const resolvableByTab = Object.fromEntries(
      Object.entries(byTab).filter(([, entry]) => entry.latest in favicons),
    );
    const keptUrlHashes = new Set(keepUrls.map((url) => this.makeUrlHash(url)));
    const protectedHashes = new Set(Object.values(resolvableByTab).map((entry) => entry.latest));
    const expired = new Set(
      Object.entries(favicons)
        .filter(([hash, favicon]) => this.isExpired(favicon) && !protectedHashes.has(hash))
        .map(([hash]) => hash),
    );

    const nextByTab: TFaviconsStore['byTab'] = {};
    for (const [tabId, entry] of Object.entries(resolvableByTab)) {
      const remaining = entry.favicons.filter((hash) => hash in favicons && !expired.has(hash));
      nextByTab[tabId] = { latest: entry.latest, favicons: remaining };
    }

    const nextByUrl = Object.fromEntries(
      Object.entries(byUrl).filter(
        ([urlHash, hash]) => keptUrlHashes.has(urlHash) && hash in favicons && !expired.has(hash),
      ),
    );

    const referenced = this.referencedHashes(nextByTab, nextByUrl);
    const nextFavicons = Object.fromEntries(
      Object.entries(favicons).filter(([hash]) => referenced.has(hash)),
    );

    const removedFavicons = Object.keys(favicons).length - Object.keys(nextFavicons).length;
    const removedUrls = Object.keys(byUrl).length - Object.keys(nextByUrl).length;
    const changedTabs = Object.entries(byTab).some(
      ([tabId, entry]) => nextByTab[tabId]?.favicons.length !== entry.favicons.length,
    );
    if (removedFavicons === 0 && removedUrls === 0 && droppedTabs === 0 && !changedTabs) {
      return;
    }

    this.store = { favicons: nextFavicons, byTab: nextByTab, byUrl: nextByUrl };
    scopeLog.info(`Cleaned ${removedFavicons} favicons and ${removedUrls} url references`);
    if (removedUrls > 0) {
      this.onByUrlChange?.();
    }
  }

  findFaviconByUrl(url: string, opts?: { size?: number }): NativeImage | null {
    const size = opts?.size ?? 12;
    const urlHash = this.makeUrlHash(url);
    const faviconHash = this.get(`byUrl.${urlHash}`);
    if (!faviconHash) {
      return null;
    }

    const favicon = this.get(`favicons.${faviconHash}`) as IFavicon | undefined;
    if (!favicon || this.isExpired(favicon)) {
      return null;
    }

    return this.imageOf(faviconHash, favicon.imgData, size);
  }

  getFaviconByUrl(url: string, opts?: { size?: number }): NativeImage {
    const favicon = this.findFaviconByUrl(url, opts);
    if (favicon) {
      return favicon;
    }

    const size = opts?.size ?? 12;
    let fallback = this.fallbackImages.get(size);
    if (!fallback) {
      fallback = nativeImage
        .createFromBuffer(DEFAULT_FAVICON)
        .resize({ width: size, height: size });
      fallback.setTemplateImage(true);
      this.fallbackImages.set(size, fallback);
    }
    return fallback;
  }

  private imageOf(hash: string, imgData: TFaviconData, size: number): NativeImage {
    const key = `${hash}:${size}`;
    const cached = this.images.get(key);
    if (cached?.imgData === imgData) {
      return cached.image;
    }

    if (this.images.size >= MAX_CACHED_IMAGES) {
      this.images.clear();
    }
    const image = nativeImage.createFromDataURL(imgData).resize({ width: size, height: size });
    this.images.set(key, { imgData, image });
    return image;
  }

  makeUrlHash(url: string): string {
    let finalUrl = url;
    try {
      const parsed = new URL(url);
      parsed.hash = '';
      finalUrl = parsed.toString();
    } catch {
      scopeLog.warn(`Invalid URL: ${url}`);
    }

    return createHash('sha256').update(finalUrl).digest('hex');
  }

  private referencedHashes(
    byTab: TFaviconsStore['byTab'],
    byUrl: TFaviconsStore['byUrl'],
  ): Set<string> {
    const hashes = new Set<string>(Object.values(byUrl));
    for (const entry of Object.values(byTab)) {
      hashes.add(entry.latest);
      entry.favicons.forEach((hash) => hashes.add(hash));
    }
    return hashes;
  }

  private makeHash(url: string): string {
    return createHash('sha256').update(url).digest('hex');
  }

  private isExpired(favicon: IFavicon): boolean {
    return Date.now() - favicon.created > FAVICON_DAYS_EXPIRATION;
  }
}
