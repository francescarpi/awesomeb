import { ISOLATED_WEB_PREFERENCES } from '@/renderer-security';
import { session, WebContentsView } from 'electron';
import log from 'electron-log';
import { MAX_FAVICON_PIXELS, NORMALIZED_SIZE } from './constants';

const scopeLog = log.scope('FaviconDecoder');

const PARTITION = 'favicon-decoder';
const DECODE_TIMEOUT_MS = 5000;
const IDLE_TIMEOUT_MS = 30000;
const PIXELS_BYTES = NORMALIZED_SIZE * NORMALIZED_SIZE * 4;
const PIXELS_BASE64 = new RegExp(`^[A-Za-z0-9+/]{${Math.ceil(PIXELS_BYTES / 3) * 4 - 2}}==$`);

const PAGE = `data:text/html,${encodeURIComponent(
  `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob:">`,
)}`;

async function drawImage(
  base64: string,
  type: string,
  size: number,
  maxPixels: number,
): Promise<string> {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The image is not valid'));
      image.src = url;
    });
    const width = image.naturalWidth || size;
    const height = image.naturalHeight || size;
    if (width * height > maxPixels) throw new Error('The image has too many pixels');

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    const scale = size / Math.max(width, height);
    const [drawnWidth, drawnHeight] = [width * scale, height * scale];
    context.drawImage(
      image,
      (size - drawnWidth) / 2,
      (size - drawnHeight) / 2,
      drawnWidth,
      drawnHeight,
    );
    return btoa(String.fromCharCode(...context.getImageData(0, 0, size, size).data));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function imageType(buffer: Buffer): string {
  return /<svg[\s>]/i.test(buffer.subarray(0, 4096).toString('utf8')) ? 'image/svg+xml' : '';
}

export class FaviconDecoder {
  private _view: WebContentsView | null = null;
  private _ready: Promise<void> | null = null;
  private _closed: Promise<never> | null = null;
  private _idleTimer: NodeJS.Timeout | null = null;
  private _queue: Promise<unknown> = Promise.resolve();

  decode(buffer: Buffer): Promise<Buffer> {
    const result = this._queue.then(() => this.decodeNext(buffer));
    this._queue = result.catch(() => null);
    return result;
  }

  private async decodeNext(buffer: Buffer): Promise<Buffer> {
    if (this._idleTimer) clearTimeout(this._idleTimer);
    const view = this.open();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Decoding the favicon took too long'));
        this.close();
      }, DECODE_TIMEOUT_MS);
    });

    const args = [
      buffer.toString('base64'),
      imageType(buffer),
      NORMALIZED_SIZE,
      MAX_FAVICON_PIXELS,
    ];
    const code = `(${drawImage.toString()})(...${JSON.stringify(args)})`;
    const drawing = this._ready!.then(() => view.webContents.executeJavaScript(code));
    drawing.catch(() => null);

    try {
      const pixels: unknown = await Promise.race([drawing, timeout, this._closed!]);
      if (typeof pixels !== 'string' || !PIXELS_BASE64.test(pixels)) {
        throw new Error('The favicon decoder returned something that is not pixels');
      }
      const rgba = Buffer.from(pixels, 'base64');
      if (rgba.every((byte) => byte === 0)) throw new Error('The favicon is empty');
      return rgba;
    } finally {
      clearTimeout(timer);
      if (this._view) {
        this._idleTimer = setTimeout(() => this.close(), IDLE_TIMEOUT_MS);
        this._idleTimer.unref();
      }
    }
  }

  private open(): WebContentsView {
    if (this._view && !this._view.webContents.isDestroyed()) return this._view;

    const ses = session.fromPartition(PARTITION);
    ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, ({ url }, callback) =>
      callback({ cancel: !/^(data|blob):/.test(url) }),
    );
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);

    const view = new WebContentsView({
      webPreferences: {
        ...ISOLATED_WEB_PREFERENCES,
        session: ses,
        webgl: false,
        backgroundThrottling: false,
      },
    });
    const { webContents } = view;
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    webContents.on('will-navigate', (event) => event.preventDefault());
    this._closed = new Promise<never>((_resolve, reject) => {
      webContents.once('render-process-gone', (_event, { reason }) => {
        scopeLog.warn(`The favicon decoder stopped: ${reason}`);
        reject(new Error(`The favicon decoder stopped: ${reason}`));
        if (this._view === view) this.close();
      });
    });
    this._closed.catch(() => null);
    this._view = view;
    this._ready = webContents.loadURL(PAGE);
    this._ready.catch(() => null);
    return view;
  }

  private close(): void {
    const view = this._view;
    if (this._idleTimer) clearTimeout(this._idleTimer);
    this._idleTimer = null;
    this._view = null;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
  }
}

export const faviconDecoder = new FaviconDecoder();
