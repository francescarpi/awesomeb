import { BrowserWindow } from 'electron';
import { Browser, Window } from '@/core';
import { safeBrowsing } from '@/core/safe-browsing';
import type { IExtension } from '~/types';
import { partitionOf } from './tab-list';
import type { IApiContext } from './types';

const AUTH_WINDOW_SIZE = { width: 520, height: 720 };
const WEB_PROTOCOLS = new Set(['http:', 'https:']);

export class ChromeIdentity {
  constructor(private readonly browser: Browser) {}

  async launchWebAuthFlow(
    window: Window,
    extension: IExtension,
    { url, interactive }: chrome.identity.WebAuthFlowDetails,
    _callerUrl?: string,
    context?: IApiContext,
  ): Promise<string> {
    if (!URL.canParse(url) || !WEB_PROTOCOLS.has(new URL(url).protocol)) {
      throw new Error('Authorization page could not be loaded.');
    }
    if (!interactive) {
      throw new Error('User interaction required.');
    }
    if (!this.browser.windows.includes(window)) {
      throw new Error('No current window.');
    }

    const redirectOrigin = `https://${extension.id}.chromiumapp.org`;
    const authWindow = new BrowserWindow({
      ...AUTH_WINDOW_SIZE,
      parent: window.bw,
      title: new URL(url).origin,
      autoHideMenuBar: true,
      webPreferences: {
        session: partitionOf(context, window).ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const { webContents } = authWindow;

    return new Promise<string>((resolve, reject) => {
      let settled = false;

      const settle = (finish: () => void) => {
        if (settled) return;
        settled = true;
        finish();
        if (!authWindow.isDestroyed()) authWindow.destroy();
      };

      const guard = (event: { preventDefault(): void }, target: string) => {
        if (URL.canParse(target) && new URL(target).origin === redirectOrigin) {
          event.preventDefault();
          settle(() => resolve(target));
        } else if (safeBrowsing.check(target)) {
          event.preventDefault();
          settle(() => reject(new Error('Authorization page could not be loaded.')));
        }
      };

      webContents.on('will-redirect', (event) => {
        if (event.isMainFrame) guard(event, event.url);
      });
      webContents.on('will-navigate', (event) => guard(event, event.url));
      webContents.on('did-navigate', (_event, target) => {
        authWindow.setTitle(URL.canParse(target) ? new URL(target).origin : '');
      });
      authWindow.on('page-title-updated', (event) => event.preventDefault());
      webContents.setWindowOpenHandler(({ url: target }) => {
        if (URL.canParse(target) && WEB_PROTOCOLS.has(new URL(target).protocol)) {
          void webContents.loadURL(target).catch(() => undefined);
        }
        return { action: 'deny' };
      });
      authWindow.on('closed', () =>
        settle(() => reject(new Error('The user did not approve access.'))),
      );

      if (safeBrowsing.check(url)) {
        settle(() => reject(new Error('Authorization page could not be loaded.')));
        return;
      }
      webContents.loadURL(url).catch(() => {
        if (webContents.isDestroyed() || webContents.getURL()) return;
        settle(() => reject(new Error('Authorization page could not be loaded.')));
      });
    });
  }
}
