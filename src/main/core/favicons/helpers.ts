import { net } from 'electron';
import log from 'electron-log';
import { isWebUrl } from '@/core/tab/helpers';
import { MAX_FAVICON_BYTES, MAX_FAVICON_REDIRECTS, NORMALIZED_SIZE } from './constants';
import { faviconDecoder } from './decoder';
import { encodePng } from './png';

const scopeLog = log.scope('FaviconsHelpers');

export function bufferToDataUrl(contentType: string, buffer: Buffer): string {
  return `data:${contentType};base64,${buffer.toString('base64')}`;
}

export async function normalizeToPng(buffer: Buffer): Promise<string> {
  const pixels = await faviconDecoder.decode(buffer);
  return bufferToDataUrl('image/png', encodePng(pixels, NORMALIZED_SIZE));
}

export async function fetchFaviconUsingNet(
  url: string,
  canFetch?: (url: string) => Promise<boolean>,
  redirects = 0,
): Promise<string> {
  if (!isWebUrl(url)) {
    throw new Error('Unsupported favicon URL');
  }
  if (redirects > MAX_FAVICON_REDIRECTS) {
    throw new Error('Too many favicon redirects');
  }
  if (canFetch && !(await canFetch(url))) {
    throw new Error('The favicon is in the local network');
  }

  return new Promise((resolve, reject) => {
    const request = net.request({ url, redirect: 'manual' });
    const chunks: Buffer[] = [];
    let receivedBytes = 0;

    request.on('redirect', (_statusCode, _method, redirectUrl) => {
      request.abort();
      fetchFaviconUsingNet(redirectUrl, canFetch, redirects + 1).then(resolve, reject);
    });

    request.on('response', (response) => {
      const contentType = (response.headers['content-type'] as string) || 'image/png';

      if (['text/html'].includes(contentType)) {
        reject();
        return;
      }

      response.on('data', (chunk) => {
        receivedBytes += chunk.length;
        if (receivedBytes > MAX_FAVICON_BYTES) {
          chunks.length = 0;
          reject(new Error('Favicon is too large'));
          request.abort();
          return;
        }
        chunks.push(chunk);
      });

      response.on('end', async () => {
        try {
          const buffer = Buffer.concat(chunks);
          const dataUrl = await normalizeToPng(buffer);
          resolve(dataUrl);
        } catch (err) {
          scopeLog.warn(`Failed to normalize favicon from ${url}:`, err);
          reject();
        }
      });

      response.on('error', reject);
    });

    request.on('error', reject);
    request.end();
  });
}
