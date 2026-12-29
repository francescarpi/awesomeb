import { ISOLATED_WEB_PREFERENCES } from '@/renderer-security';
import { partitions } from '@/core/partitions';
import { isRemoteDebuggingEnabled } from '@/core/automation/remote-debugging';
import { BrowserWindow } from 'electron';
import log from 'electron-log';

const scopeLog = log.scope('SpareModalWindow');

const WARM_UP_DELAY = 1000;

export function createModalWindow(parent: BrowserWindow): BrowserWindow {
  const { width, height } = parent.getBounds();

  return new BrowserWindow({
    width,
    height,
    frame: false,
    parent,
    transparent: true,
    backgroundMaterial: 'none',
    backgroundColor: '#00000000',
    roundedCorners: true,
    accentColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    show: false,
    webPreferences: {
      ...ISOLATED_WEB_PREFERENCES,
      session: partitions.internal.ses,
    },
  });
}

export class SpareModalWindow {
  private _bw: BrowserWindow | null = null;
  private _ready = false;
  private _timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly _parent: BrowserWindow) {
    this._parent.once('show', () => this._schedule());
    this._parent.once('closed', () => this._discard());
  }

  take(): BrowserWindow | null {
    const bw = this._bw;
    if (!bw || !this._ready || bw.isDestroyed() || bw.webContents.isCrashed()) {
      this._discard();
      this._schedule();
      return null;
    }

    this._bw = null;
    this._ready = false;
    this._schedule();
    return bw;
  }

  private _schedule(): void {
    if (this._timer || isRemoteDebuggingEnabled()) {
      return;
    }
    this._timer = setTimeout(() => {
      this._timer = null;
      this._warmUp();
    }, WARM_UP_DELAY);
    this._timer.unref();
  }

  private _warmUp(): void {
    if (this._bw || this._parent.isDestroyed()) {
      return;
    }

    const bw = createModalWindow(this._parent);
    this._bw = bw;
    bw.once('ready-to-show', () => {
      this._ready = this._bw === bw;
    });
    bw.webContents.loadURL('about:blank').catch((error: unknown) => {
      scopeLog.warn('Could not prepare the spare modal window:', error);
    });
  }

  private _discard(): void {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (this._bw && !this._bw.isDestroyed()) {
      this._bw.destroy();
    }
    this._bw = null;
    this._ready = false;
  }
}
