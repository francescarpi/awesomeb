import Store from 'electron-store';
import fs from 'fs';
import path from 'path';
import { net, type Session } from 'electron';
import { ExtensionsStoreScheme, type IExtensionsStore, type IExtension } from './schemes';
import { userDataPath, extensionsPath } from '@/paths';
import { TExtensionId } from '~/types';
import {
  loadLatestExtensionManifests,
  loadIcon,
  loadExtensionToSession,
  unloadExtensionFromSession,
} from './helpers';
import log from 'electron-log';
import { Browser, partitions, Partition, Window } from '@/core';
import { ExtensionPopupOverlay, ExtensionPopup } from './popup';
import { Chrome } from './chrome';
import type { BookmarksChangePayload } from '@/core/bookmarks/types';
import { validateStore } from '@/core/validation';
import { downloadCrx, parseCrx } from './crx';
import {
  readCrxManifest,
  stageExtension,
  commitStagedExtension,
  discardStagedExtension,
  pruneOtherVersions,
  rollbackCommittedExtension,
} from './install';
import { MANIFEST_MISMATCH_ERROR, sameGrants } from '@/core/webstore/permissions';
import { toggleTargetChangedError, uninstallTargetChangedError } from '@/core/webstore/helpers';
import { ExtensionUpdater, type IInstallOptions } from './updates';
import { isThemeExtension, parseChromeTheme } from './theme';
import { setChromeThemesProvider } from '@/core/themes';
import { localizeExtension } from './messages';
import { currentLocale } from '~/i18n';
import type { IChromeTheme } from '~/types';

const scopeLog = log.scope('Extensions');

export interface IExtensionInstallOptions extends IInstallOptions {
  requireAbsent?: boolean;
}

export interface IExtensionTargetExpectation {
  expectSource?: IExtension['source'];
  expectManifestPath?: string;
}

export type IExtensionUninstallOptions = IExtensionTargetExpectation;

export interface IExtensionToggleOptions extends IExtensionTargetExpectation {
  enabled?: boolean;
}

function alreadyInstalled(id: TExtensionId): Error {
  return new Error(`Extension ${id} is already installed`);
}

function matchesExpectation(extension: IExtension, expected: IExtensionTargetExpectation) {
  return (
    (expected.expectSource === undefined || extension.source === expected.expectSource) &&
    (expected.expectManifestPath === undefined ||
      path.resolve(extension.manifestPath) === path.resolve(expected.expectManifestPath))
  );
}

export class Extensions {
  private readonly _store: Store<IExtensionsStore>;
  private readonly _installing = new Set<TExtensionId>();
  public readonly chrome: Chrome;
  public readonly updater: ExtensionUpdater;

  constructor(private readonly _browser: Browser) {
    this.chrome = new Chrome(_browser);
    this.updater = new ExtensionUpdater(this, {
      fetch: (url, init) => net.fetch(url, init),
      chromeVersion: process.versions.chrome,
      isOnline: () => net.isOnline(),
    });

    const defaults: IExtensionsStore = {
      extensions: {},
    };

    // Validate defaults before passing to electron-store
    ExtensionsStoreScheme.parse(defaults);

    this._store = new Store<IExtensionsStore>({
      name: 'extensions',
      cwd: userDataPath(),
      defaults,
    });

    // Validate what electron-store loaded from disk, fall back to defaults if corrupted
    this._store.store = validateStore(
      ExtensionsStoreScheme,
      this._store.store,
      'Extensions',
      defaults,
    );

    setChromeThemesProvider(() => this.themes);
  }

  refresh() {
    const data = loadLatestExtensionManifests(extensionsPath());
    const existing = this._store.get('extensions');

    for (const extension of data) {
      const stored = existing[extension.id];
      const replaced =
        stored?.source === 'webstore' &&
        path.resolve(stored.manifestPath) !== path.resolve(extension.manifestPath);
      existing[extension.id] = {
        ...extension,
        enabled: stored?.enabled ?? false,
        ...(stored?.grantedPermissions && { grantedPermissions: stored.grantedPermissions }),
        source: replaced ? 'unpacked' : (stored?.source ?? extension.source),
      };
    }

    // Cleanup removed extensions
    for (const extId of Object.keys(existing)) {
      if (!data.find((ext) => ext.id === extId)) {
        delete existing[extId];
      }
    }

    // Validate before persisting
    ExtensionsStoreScheme.parse({ extensions: existing });
    this._store.set('extensions', existing);
  }

  get all(): IExtension[] {
    // Validate the full store on read
    ExtensionsStoreScheme.parse(this._store.store);
    const extensions = this._store.get('extensions');
    return Object.values(extensions);
  }

  get active(): IExtension[] {
    // Validate the full store on read
    ExtensionsStoreScheme.parse(this._store.store);
    return this.all.filter((ext) => ext.enabled && !isThemeExtension(ext));
  }

  get themes(): IChromeTheme[] {
    return this.all
      .filter((ext) => ext.enabled && isThemeExtension(ext))
      .map((ext) => parseChromeTheme(localizeExtension(ext, currentLocale())))
      .filter((theme): theme is IChromeTheme => theme !== null);
  }

  toggle(id: TExtensionId, options: IExtensionToggleOptions = {}): IExtension | null {
    const extension = this.getExtension(id);
    if (!extension) {
      scopeLog.warn(`Extension with id ${id} not found`);
      return null;
    }
    if (this._installing.has(id)) {
      throw new Error(`Extension ${id} is being installed`);
    }
    if (!matchesExpectation(extension, options)) {
      throw new Error(toggleTargetChangedError(id));
    }
    if (options.enabled === extension.enabled) return extension;

    const enabled = !extension.enabled;
    const extensions = this._store.get('extensions');
    extensions[id] = { ...extension, enabled };

    // Validate before persisting
    ExtensionsStoreScheme.parse({ extensions });
    this._store.set('extensions', extensions);
    this._browser.eventsChannel.emit('extensions:enabled-changed');

    this.loadUnloadExtensionToAllSessions(id, enabled ? 'load' : 'unload');
    this._browser.eventsChannel.emit('extensions:toggled', id, enabled);

    return this.getExtension(id);
  }

  async uninstall(id: TExtensionId, options: IExtensionUninstallOptions = {}): Promise<void> {
    const extension = this.getExtension(id);
    if (!extension) {
      throw new Error(`Extension ${id} not found`);
    }
    if (this._installing.has(id)) {
      throw new Error(`Extension ${id} is being installed`);
    }

    const root = path.resolve(extensionsPath());
    const extensionDir = path.resolve(root, id);
    if (path.dirname(extensionDir) !== root) {
      throw new Error(`Invalid extension id ${id}`);
    }

    this._installing.add(id);
    try {
      if (!matchesExpectation(extension, options)) {
        throw new Error(uninstallTargetChangedError(id));
      }

      const trashRoot = fs.lstatSync(extensionDir, { throwIfNoEntry: false })
        ? fs.mkdtempSync(path.join(userDataPath(), 'extension-uninstall-'))
        : null;

      await this.loadUnloadExtensionToAllSessions(id, 'unload');

      if (trashRoot) {
        try {
          fs.renameSync(extensionDir, path.join(trashRoot, 'content'));
        } catch (err) {
          fs.rmSync(trashRoot, { recursive: true, force: true });
          if (extension.enabled) {
            await this.loadUnloadExtensionToAllSessions(id, 'load');
          }
          throw err;
        }
      }

      try {
        const extensions = this._store.get('extensions');
        delete extensions[id];
        ExtensionsStoreScheme.parse({ extensions });
        this._store.set('extensions', extensions);
      } catch (err) {
        let restored = !trashRoot;
        if (trashRoot) {
          try {
            fs.renameSync(path.join(trashRoot, 'content'), extensionDir);
            restored = true;
            fs.rmSync(trashRoot, { recursive: true, force: true });
          } catch (restoreErr) {
            scopeLog.error(
              restored
                ? `Restored ${extensionDir} but could not delete ${trashRoot}`
                : `Could not restore ${extensionDir}; it was kept in ${trashRoot}`,
              restoreErr,
            );
          }
        }
        if (restored && extension.enabled) {
          await this.loadUnloadExtensionToAllSessions(id, 'load');
        }
        throw err;
      }

      if (trashRoot) {
        try {
          fs.rmSync(trashRoot, { recursive: true, force: true });
        } catch (err) {
          scopeLog.error(`Uninstalled ${id} but could not delete ${trashRoot}`, err);
        }
      }

      scopeLog.info(`Uninstalled extension ${id}`);
      this._browser.eventsChannel.emit('extensions:enabled-changed');
      this._browser.eventsChannel.emit('extensions:uninstalled', id, extension.source);
    } finally {
      this._installing.delete(id);
    }
  }

  isInstalling(id: TExtensionId): boolean {
    return this._installing.has(id);
  }

  getExtension(id: TExtensionId): IExtension | null {
    // Validate the full store on read
    ExtensionsStoreScheme.parse(this._store.store);
    const extensions = this._store.get('extensions');
    return Object.prototype.hasOwnProperty.call(extensions, id) ? extensions[id] : null;
  }

  openPopup(extensionId: TExtensionId, window: Window, partition: Partition, x: number, y: number) {
    const extension = this.getExtension(extensionId);
    if (!extension) {
      scopeLog.warn(`Extension with id ${extensionId} not found`);
      return;
    }

    const overlay = new ExtensionPopupOverlay(window.id);
    window.addView(overlay);

    const popup = new ExtensionPopup(this._browser, partition, x, y);
    const popupUrl = extension.manifest.action?.default_popup
      ? `chrome-extension://${extensionId}/${extension.manifest.action.default_popup}`
      : `chrome-extension://${extensionId}/`;

    popup.registerPreferredSizeEvent(window);

    popup.webContents.loadURL(popupUrl);

    window.addView(popup);

    // popup.webContents.openDevTools({ mode: 'detach' });

    window.renderViews();
  }

  closePopup(window: Window) {
    window.removeView('extension-popup-overlay');
    window.removeView('extension-popup');
  }

  iniPopup(window: Window, width: number, height: number) {
    const popup = window.getView<ExtensionPopup>('extension-popup');
    if (popup) {
      popup.setSize(width || 225, height || 100);
      popup.refreshBounds(window);
      popup.setVisible(true);
      // popup.webContents.openDevTools({ mode: 'detach' });
    }
  }

  updateIcon(extensionId: TExtensionId, details: chrome.action.TabIconDetails, callerUrl?: string) {
    const extension = this.getExtension(extensionId);
    if (!extension) {
      scopeLog.warn(`Extension with id ${extensionId} not found for updating icon`);
      return;
    }

    let iconPath: string | undefined;

    if (typeof details.path === 'string') {
      iconPath = details.path;
    }

    const icon = loadIcon(extension.manifestPath, iconPath, callerUrl);

    if (icon) {
      const newExtension = {
        ...extension,
        icon,
      };
      const extensions = this._store.get('extensions');
      extensions[extensionId] = newExtension;

      // Validate before persisting
      ExtensionsStoreScheme.parse({ extensions });
      this._store.set('extensions', extensions);
      this._browser.eventsChannel.emit('extensions:icon-updated', extensionId);
    }
  }

  setGrantedPermissions(extensionId: TExtensionId, grantedPermissions: string[]): void {
    const extensions = this._store.get('extensions');
    if (!Object.hasOwn(extensions, extensionId)) return;
    extensions[extensionId] = { ...extensions[extensionId], grantedPermissions };
    ExtensionsStoreScheme.parse({ extensions });
    this._store.set('extensions', extensions);
  }

  private hasServiceWorker(extension: IExtension): boolean {
    const background = extension.manifest.background as { service_worker?: string } | undefined;
    return typeof background?.service_worker === 'string';
  }

  notifyStartup(ses: Session): void {
    for (const extension of this.active) {
      if (!this.hasServiceWorker(extension)) continue;
      void this.chrome.events.emitToWorker(ses, extension.id, 'runtime.onStartup', {});
    }
  }

  private notifyInstalled(extension: IExtension, previousVersion?: string): void {
    if (!extension.enabled || !this.hasServiceWorker(extension) || isThemeExtension(extension)) {
      return;
    }
    const details = previousVersion ? { reason: 'update', previousVersion } : { reason: 'install' };
    void this.chrome.events.emitToWorker(
      partitions.default.ses,
      extension.id,
      'runtime.onInstalled',
      { details },
    );
  }

  async installFromWebStore(
    id: TExtensionId,
    confirmedManifest?: Record<string, unknown>,
    options: IExtensionInstallOptions = {},
  ): Promise<IExtension> {
    if (options.requireAbsent && this.getExtension(id)) throw alreadyInstalled(id);
    const crx = await downloadCrx(id, process.versions.chrome, (url, init) => net.fetch(url, init));
    return this.installFromCrx(crx, id, confirmedManifest, options);
  }

  async installFromCrx(
    crx: Buffer,
    expectedId: TExtensionId,
    confirmedManifest?: Record<string, unknown>,
    options: IExtensionInstallOptions = {},
  ): Promise<IExtension> {
    const { id, publicKey, zip } = parseCrx(crx, expectedId);
    const rawManifest = readCrxManifest(zip, publicKey);
    if (confirmedManifest && !sameGrants(rawManifest, confirmedManifest)) {
      throw new Error(MANIFEST_MISMATCH_ERROR);
    }

    if (this._installing.has(id)) {
      throw new Error(`Extension ${id} is already being installed`);
    }
    this._installing.add(id);

    try {
      const previous = this.getExtension(id);
      if (options.requireAbsent && previous) throw alreadyInstalled(id);
      if (
        options.update &&
        (previous?.source !== 'webstore' ||
          previous.manifest.version !== options.update.fromVersion)
      ) {
        throw new Error(`Extension ${id} changed before the update could be applied`);
      }
      const enabled = options.update ? previous?.enabled === true : true;

      const staged = stageExtension(id, zip, rawManifest, userDataPath());
      try {
        if (previous) {
          await this.loadUnloadExtensionToAllSessions(id, 'unload');
        }

        let manifestPath: string;
        try {
          manifestPath = commitStagedExtension(staged, extensionsPath());
        } catch (err) {
          if (previous?.enabled) {
            await this.loadUnloadExtensionToAllSessions(id, 'load');
          }
          throw err;
        }

        const extension: IExtension = {
          id,
          manifest: staged.manifest,
          manifestPath,
          icon: loadIcon(manifestPath, staged.manifest.action?.default_icon),
          enabled,
          source: 'webstore',
          ...(previous?.grantedPermissions && {
            grantedPermissions: previous.grantedPermissions,
          }),
        };
        try {
          const extensions = this._store.get('extensions');
          extensions[id] = extension;
          ExtensionsStoreScheme.parse({ extensions });
          this._store.set('extensions', extensions);
        } catch (err) {
          try {
            rollbackCommittedExtension(staged, extensionsPath());
          } catch (rollbackErr) {
            scopeLog.error(`Could not roll back ${manifestPath}`, rollbackErr);
          }
          if (previous?.enabled) {
            await this.loadUnloadExtensionToAllSessions(id, 'load');
          }
          throw err;
        }

        pruneOtherVersions(path.dirname(manifestPath), staged.manifest.version);

        if (enabled) {
          await this.loadUnloadExtensionToAllSessions(id, 'load');
        }
        this._browser.eventsChannel.emit('extensions:enabled-changed');
        this._browser.eventsChannel.emit('extensions:installed', id);
        this.notifyInstalled(extension, previous?.manifest.version);
        scopeLog.info(`Installed extension ${id} (${staged.manifest.version})`);

        return extension;
      } finally {
        if (staged.retainStaging) {
          scopeLog.error(
            `Could not restore previous version of ${id}; it was kept in ${staged.stagingRoot}`,
          );
        } else {
          discardStagedExtension(staged.stagingRoot);
        }
      }
    } finally {
      this._installing.delete(id);
    }
  }

  async loadUnloadExtensionToAllSessions(extensionId: TExtensionId, action: 'load' | 'unload') {
    const extension = this.getExtension(extensionId);
    if (!extension) {
      scopeLog.warn(`Extension with id ${extensionId} not found for ${action}`);
      return;
    }
    if (isThemeExtension(extension)) {
      return;
    }

    if (action === 'unload') {
      this.chrome.events.unsubscribeAll(extensionId);
      this.chrome.action.clearBadges(extensionId);
    }

    for (const partition of partitions.allForExtensions) {
      if (action === 'load') {
        await loadExtensionToSession(partition.ses, extension);
      } else {
        unloadExtensionFromSession(partition.ses, extension.id);
      }
    }
  }

  notifyBookmarksChanged(payload: BookmarksChangePayload): void {
    this.chrome.bookmarks.notifyChanged(payload);
  }
}
