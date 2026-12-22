import { beforeEach, describe, expect, test, vi } from 'vitest';
import { EventEmitter } from 'events';
import { net } from 'electron';
import { faviconDecoder } from './decoder';
import { bufferToDataUrl, fetchFaviconUsingNet, normalizeToPng } from './helpers';
import { encodePng } from './png';

interface FakeResponse extends EventEmitter {
  headers: Record<string, string>;
}

function makeFakeResponse(headers: Record<string, string>): FakeResponse {
  const emitter = new EventEmitter() as FakeResponse;
  emitter.headers = headers;
  return emitter;
}

function makeFakeRequest(
  response: FakeResponse,
): EventEmitter & { write: () => void; abort: () => void; end: () => void } {
  const emitter = new EventEmitter() as EventEmitter & {
    write: () => void;
    abort: () => void;
    end: () => void;
  };
  emitter.write = (): void => {};
  emitter.abort = (): void => {};
  emitter.end = (): void => {
    emitter.emit('response', response);
  };
  return emitter;
}

const pixels = Buffer.alloc(32 * 32 * 4, 0x7f);
const icon = bufferToDataUrl('image/png', encodePng(pixels, 32));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(faviconDecoder, 'decode').mockResolvedValue(pixels);
});

test('normalizeToPng writes the decoded pixels as a PNG', async () => {
  expect(await normalizeToPng(Buffer.from('anything'))).toBe(icon);
});

describe('fetchFaviconUsingNet', () => {
  test('does not request a favicon the page cannot reach', async () => {
    const spy = vi.spyOn(net, 'request');
    spy.mockClear();

    await expect(
      fetchFaviconUsingNet('http://192.168.1.1/favicon.ico', async () => false),
    ).rejects.toThrow('local network');
    expect(spy).not.toHaveBeenCalled();
  });

  test('checks where a favicon redirects to before following it', async () => {
    const request = Object.assign(new EventEmitter(), { abort: vi.fn(), end: vi.fn() });
    const spy = vi.spyOn(net, 'request').mockReturnValue(request as never);
    spy.mockClear();
    const canFetch = vi.fn(async (url: string) => !url.includes('192.168'));

    const promise = fetchFaviconUsingNet('https://example.com/favicon.ico', canFetch);
    await vi.waitFor(() => expect(request.end).toHaveBeenCalled());
    request.emit('redirect', 302, 'GET', 'http://192.168.1.1/favicon.ico');

    await expect(promise).rejects.toThrow('local network');
    expect(request.abort).toHaveBeenCalled();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test.each(['image/x-icon', 'image/svg+xml', undefined])(
    'decodes a response with content type %s',
    async (contentType) => {
      const response = makeFakeResponse(contentType ? { 'content-type': contentType } : {});
      vi.spyOn(net, 'request').mockReturnValue(makeFakeRequest(response) as never);

      const promise = fetchFaviconUsingNet('https://example.com/favicon.ico');
      response.emit('data', Buffer.from('im'));
      response.emit('data', Buffer.from('age'));
      response.emit('end');

      expect(await promise).toBe(icon);
      expect(faviconDecoder.decode).toHaveBeenCalledWith(Buffer.from('image'));
    },
  );

  test('rejects on text/html content without invoking conversion', async () => {
    const fakeResponse = makeFakeResponse({ 'content-type': 'text/html' });
    const fakeRequest = makeFakeRequest(fakeResponse);
    vi.spyOn(net, 'request').mockReturnValue(fakeRequest as never);

    await expect(fetchFaviconUsingNet('https://example.com')).rejects.toBeUndefined();
  });

  test('rejects when the image cannot be decoded', async () => {
    vi.mocked(faviconDecoder.decode).mockRejectedValue(new Error('bad image'));
    const response = makeFakeResponse({ 'content-type': 'image/png' });
    vi.spyOn(net, 'request').mockReturnValue(makeFakeRequest(response) as never);

    const promise = fetchFaviconUsingNet('https://example.com/favicon.png');
    response.emit('end');

    await expect(promise).rejects.toBeUndefined();
  });
});

describe('bufferToDataUrl', () => {
  test('generates the correct data URL for a PNG buffer', () => {
    const buffer = Buffer.from([0xaa, 0xbb]);
    const url = bufferToDataUrl('image/png', buffer);
    expect(url).toBe(`data:image/png;base64,${buffer.toString('base64')}`);
  });

  test('uses the provided content type verbatim in the prefix', () => {
    const buffer = Buffer.from('<svg></svg>');
    const url = bufferToDataUrl('image/svg+xml', buffer);
    expect(url.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(url).toBe(`data:image/svg+xml;base64,${buffer.toString('base64')}`);
  });

  test.each(['file:///etc/hosts', 'data:image/png;base64,AA', 'awesomeb://settings/'])(
    'does not request %s',
    async (url) => {
      const spy = vi.spyOn(net, 'request').mockClear();

      await expect(fetchFaviconUsingNet(url)).rejects.toThrow('Unsupported favicon URL');
      expect(spy).not.toHaveBeenCalled();
    },
  );

  test('aborts a favicon that is too large', async () => {
    const response = makeFakeResponse({ 'content-type': 'image/png' });
    const request = Object.assign(makeFakeRequest(response), { abort: vi.fn() });
    vi.spyOn(net, 'request').mockReturnValue(request as never);

    const promise = fetchFaviconUsingNet('https://example.com/huge.png');
    response.emit('data', Buffer.alloc(6 * 1024 * 1024));

    await expect(promise).rejects.toThrow('Favicon is too large');
    expect(request.abort).toHaveBeenCalled();
  });
});
