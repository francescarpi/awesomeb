import Store from 'electron-store';
import { net } from 'electron';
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
} from './install';

const scopeLog = log.scope('Extensions');

export class Extensions {
  private readonly _store: Store<IExtensionsStore>;
  private readonly _installing = new Set<TExtensionId>();
  public readonly chrome: Chrome;

  constructor(private readonly _browser: Browser) {
    this.chrome = new Chrome(_browser);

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
  }

  refresh() {
    const path = extensionsPath();
    const data = loadLatestExtensionManifests(path);
    const existing = this._store.get('extensions');

    for (const extension of data) {
      existing[extension.id] = {
        ...extension,
        enabled: existing[extension.id]?.enabled ?? false,
        source: existing[extension.id]?.source ?? extension.source,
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
    return this.all.filter((ext) => ext.enabled);
  }

  toggle(id: TExtensionId): IExtension | null {
    const extension = this.getExtension(id);
    if (!extension) {
      scopeLog.warn(`Extension with id ${id} not found`);
      return null;
    }

    const enabled = !extension.enabled;
    const extensions = this._store.get('extensions');
    extensions[id] = { ...extension, enabled };

    // Validate before persisting
    ExtensionsStoreScheme.parse({ extensions });
    this._store.set('extensions', extensions);
    this._browser.eventsChannel.emit('extensions:enabled-changed');

    this.loadUnloadExtensionToAllSessions(id, enabled ? 'load' : 'unload');

    return this.getExtension(id);
  }

  getExtension(id: TExtensionId): IExtension | null {
    // Validate the full store on read
    ExtensionsStoreScheme.parse(this._store.store);
    return this._store.get(`extensions.${id}`) || null;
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

  async installFromWebStore(id: TExtensionId): Promise<IExtension> {
    const crx = await downloadCrx(id, process.versions.chrome, (url) => net.fetch(url));
    return this.installFromCrx(crx, id);
  }

  async installFromCrx(crx: Buffer, expectedId: TExtensionId): Promise<IExtension> {
    const { id, publicKey, zip } = parseCrx(crx, expectedId);
    const rawManifest = readCrxManifest(zip, publicKey);

    if (this._installing.has(id)) {
      throw new Error(`Extension ${id} is already being installed`);
    }
    this._installing.add(id);

    try {
      const staged = stageExtension(id, zip, rawManifest, userDataPath());
      try {
        const previous = this.getExtension(id);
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
          enabled: true,
          source: 'webstore',
        };
        const extensions = this._store.get('extensions');
        extensions[id] = extension;
        ExtensionsStoreScheme.parse({ extensions });
        this._store.set('extensions', extensions);

        await this.loadUnloadExtensionToAllSessions(id, 'load');
        this._browser.eventsChannel.emit('extensions:enabled-changed');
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
