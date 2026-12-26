import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EventEmitter } from 'events';
import * as electron from 'electron';
import { FaviconDecoder } from './decoder';

const pixels = Buffer.alloc(32 * 32 * 4, 1);

describe('FaviconDecoder', () => {
  let views: { options: Electron.WebContentsViewConstructorOptions; webContents: FakeContents }[];
  let execute: (code: string) => Promise<unknown>;
  let onRequest: (details: { url: string }, callback: (r: { cancel: boolean }) => void) => void;

  class FakeContents extends EventEmitter {
    destroyed = false;
    loadURL = vi.fn(async () => undefined);
    setWindowOpenHandler = vi.fn();
    executeJavaScript = vi.fn((code: string) => execute(code));
    isDestroyed = () => this.destroyed;
    close = vi.fn(() => {
      this.destroyed = true;
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    views = [];
    execute = async () => pixels.toString('base64');
    vi.spyOn(electron, 'WebContentsView').mockImplementation(function (options) {
      const view = { options: options!, webContents: new FakeContents() };
      views.push(view);
      return view as never;
    } as never);
    vi.spyOn(electron.session, 'fromPartition').mockReturnValue({
      webRequest: {
        onBeforeRequest: (_filter: unknown, listener: typeof onRequest) => {
          onRequest = listener;
        },
      },
      setPermissionRequestHandler: vi.fn(),
      setPermissionCheckHandler: vi.fn(),
    } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test('returns the pixels drawn by a sandboxed page without preload or network', async () => {
    expect(await new FaviconDecoder().decode(Buffer.from('icon'))).toEqual(pixels);

    const { webPreferences } = views[0].options;
    expect(webPreferences).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      webSecurity: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      allowRunningInsecureContent: false,
    });
    expect(webPreferences?.preload).toBeUndefined();

    const cancelled = (url: string) => {
      const callback = vi.fn();
      onRequest({ url }, callback);
      return callback.mock.calls[0][0].cancel;
    };
    expect(cancelled('https://example.com/')).toBe(true);
    expect(cancelled('blob:null/1')).toBe(false);
  });

  test.each([
    ['an object', { length: 5464 }],
    ['too few pixels', Buffer.alloc(100).toString('base64')],
    ['too many pixels', Buffer.alloc(8192).toString('base64')],
    ['something that is not base64', '<'.repeat(5462) + '=='],
  ])('refuses %s', async (_name, value) => {
    execute = async () => value;
    await expect(new FaviconDecoder().decode(Buffer.from('icon'))).rejects.toThrow('not pixels');
  });

  test('refuses a fully transparent image', async () => {
    execute = async () => Buffer.alloc(pixels.length).toString('base64');
    await expect(new FaviconDecoder().decode(Buffer.from('icon'))).rejects.toThrow('empty');
  });

  test('gives up on an image that hangs and opens a new page for the next one', async () => {
    const decoder = new FaviconDecoder();
    execute = () => new Promise(() => undefined);
    const hung = expect(decoder.decode(Buffer.from('icon'))).rejects.toThrow('too long');
    await vi.advanceTimersByTimeAsync(5000);
    await hung;
    expect(views[0].webContents.close).toHaveBeenCalled();

    execute = async () => pixels.toString('base64');
    expect(await decoder.decode(Buffer.from('icon'))).toEqual(pixels);
    expect(views).toHaveLength(2);
  });

  test('recovers when the page crashes', async () => {
    const decoder = new FaviconDecoder();
    execute = () => new Promise(() => undefined);
    const crashed = expect(decoder.decode(Buffer.from('icon'))).rejects.toThrow('crashed');
    await vi.advanceTimersByTimeAsync(0);
    views[0].webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    await crashed;

    execute = async () => pixels.toString('base64');
    expect(await decoder.decode(Buffer.from('icon'))).toEqual(pixels);
    expect(views).toHaveLength(2);
  });

  test('reuses the page and closes it when idle', async () => {
    const decoder = new FaviconDecoder();
    await Promise.all([decoder.decode(Buffer.from('a')), decoder.decode(Buffer.from('b'))]);
    expect(views).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(30000);
    expect(views[0].webContents.close).toHaveBeenCalled();
  });
});
