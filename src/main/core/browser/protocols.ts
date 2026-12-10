import { protocol } from 'electron';
import { partitions, type Browser } from '@/core';
import {
  CHROME_THEME_HOST,
  isThemeExtension,
  safeRelativePath,
  sniffImageType,
} from '@/core/extensions/theme';
import path from 'path';
import fs from 'fs/promises';
import mimeTypes from 'mime-types';
import { INTERNAL_PROTOCOL, ALLOWED_PAGES } from '~/constants';

export function setupProtocols() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: INTERNAL_PROTOCOL,
      privileges: {
        secure: true,
        standard: true,
        allowServiceWorkers: false,
        bypassCSP: false,
        corsEnabled: true,
        supportFetchAPI: false,
        codeCache: true,
        stream: false,
      },
    },
  ]);
}

async function chromeThemeAsset(browser: Browser, url: URL): Promise<Response> {
  const notFound = new Response('', { status: 404 });
  const [extensionId, ...rest] = url.pathname.substring(1).split('/');
  const extension = extensionId ? browser.extensions.getExtension(extensionId) : null;
  if (!extension || !isThemeExtension(extension)) return notFound;

  let relative: string | null;
  try {
    relative = safeRelativePath(rest.map(decodeURIComponent).join('/'));
  } catch {
    return notFound;
  }
  if (!relative) return notFound;

  const lookedUp = mimeTypes.lookup(relative);
  if (lookedUp && !lookedUp.startsWith('image/')) return notFound;

  try {
    const root = await fs.realpath(extension.manifestPath);
    const filePath = await fs.realpath(path.join(root, relative));
    if (!filePath.startsWith(root + path.sep)) return notFound;
    const data = await fs.readFile(filePath);
    const contentType = lookedUp || sniffImageType(data);
    if (!contentType) return notFound;
    return new Response(data, { headers: { 'content-type': contentType } });
  } catch {
    return notFound;
  }
}

export function registerProtocols(browser: Browser) {
  partitions.internal.ses.protocol.handle(INTERNAL_PROTOCOL, async (request) => {
    const url = new URL(request.url);
    const page = url.hostname;

    if (page === CHROME_THEME_HOST) {
      return chromeThemeAsset(browser, url);
    }

    if (!ALLOWED_PAGES.includes(page)) {
      return new Response('', { status: 404 });
    }

    if (process.env.ELECTRON_RENDERER_URL) {
      let devServer: string;
      if (url.pathname === '/') {
        devServer = `${process.env.ELECTRON_RENDERER_URL}/${page}`;
      } else {
        devServer = `${process.env.ELECTRON_RENDERER_URL}/${url.pathname.substring(1)}${url.search}`;
      }
      return fetch(devServer);
    }

    let pathname = url.pathname;
    if (pathname === '/' || pathname === '') {
      pathname = `/${page}/index.html`;
    }

    const filePath = path.join(__dirname, '..', 'renderer', pathname);
    const data = await fs.readFile(filePath);
    const contentType = mimeTypes.lookup(filePath) || 'text/plain';

    return new Response(data, {
      headers: { 'content-type': contentType },
    });
  });
}
