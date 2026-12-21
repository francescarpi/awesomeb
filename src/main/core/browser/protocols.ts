import { protocol, type Session } from 'electron';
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
import { config } from '@/core/config';
import {
  INTERNAL_PROTOCOL,
  ALLOWED_PAGES,
  DEFAULT_UI_THEME,
  UI_HOST,
  UI_PROTOCOL,
} from '~/constants';
import { RENDERER_FOLDER } from '@/paths';
import { isInternalPagePath, resolveUiFile, withUiTheme } from './protocols.helpers';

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
    {
      scheme: UI_PROTOCOL,
      privileges: {
        secure: true,
        standard: true,
        allowServiceWorkers: false,
        bypassCSP: false,
        corsEnabled: false,
        supportFetchAPI: true,
        codeCache: true,
        stream: false,
      },
    },
  ]);
}

export function uiPageUrl(page: string, query: Record<string, string>): string {
  return `${UI_PROTOCOL}://${UI_HOST}/${page}/?${new URLSearchParams(query).toString()}`;
}

export function registerUiProtocol(ses: Session, pages?: readonly string[]): void {
  if (ses.protocol.isProtocolHandled(UI_PROTOCOL)) return;

  ses.protocol.handle(UI_PROTOCOL, async (request) => {
    const notFound = new Response('', { status: 404 });
    const url = new URL(request.url);
    if (url.host !== UI_HOST) return notFound;

    const relative = resolveUiFile(url.pathname, pages);
    if (!relative) return notFound;

    try {
      const data = await fs.readFile(path.join(RENDERER_FOLDER, relative));
      return new Response(data, {
        headers: {
          'content-type': mimeTypes.lookup(relative) || 'application/octet-stream',
          'x-content-type-options': 'nosniff',
        },
      });
    } catch {
      return notFound;
    }
  });
}

async function themedHtml(response: Response): Promise<Response> {
  if (!response.headers.get('content-type')?.includes('text/html')) return response;
  const theme = config.getProperty('uiTheme') ?? DEFAULT_UI_THEME;
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(withUiTheme(await response.text(), theme), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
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

  try {
    const root = await fs.realpath(extension.manifestPath);
    const filePath = await fs.realpath(path.join(root, relative));
    if (!filePath.startsWith(root + path.sep)) return notFound;
    const data = await fs.readFile(filePath);
    const contentType = sniffImageType(data);
    if (!contentType) return notFound;
    return new Response(data, {
      headers: { 'content-type': contentType, 'x-content-type-options': 'nosniff' },
    });
  } catch {
    return notFound;
  }
}

export function registerProtocols(browser: Browser) {
  registerUiProtocol(partitions.internal.ses);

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
      return themedHtml(await fetch(devServer));
    }

    if (!isInternalPagePath(page, url.pathname)) {
      return new Response('', { status: 404 });
    }

    let pathname = url.pathname;
    if (pathname === '/' || pathname === '') {
      pathname = `/${page}/index.html`;
    }

    const filePath = path.join(RENDERER_FOLDER, pathname);
    const data = await fs.readFile(filePath);
    const contentType = mimeTypes.lookup(filePath) || 'text/plain';

    return themedHtml(
      new Response(data, {
        headers: { 'content-type': contentType },
      }),
    );
  });
}
