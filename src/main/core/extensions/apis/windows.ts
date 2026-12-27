import { Browser, Window } from '@/core';
import type { IExtension } from '~/types';
import { chromeTab, listWindowTabs, resolveWindow } from './tab-list';
import type { ChromeTabs } from './tabs';
import type { IApiContext } from './types';

const NEW_WINDOW_OFFSET = 30;

export class ChromeWindows {
  constructor(
    private readonly browser: Browser,
    private readonly tabs: ChromeTabs,
  ) {}

  private toChromeWindow(
    window: Window,
    extension: IExtension,
    populate = false,
  ): chrome.windows.Window {
    const { x, y, width, height } = window.bounds;
    return {
      id: window.id,
      focused: this.browser.activeWindow === window,
      incognito: false,
      alwaysOnTop: false,
      type: 'normal',
      state: window.fullScreen ? 'fullscreen' : 'normal',
      left: x,
      top: y,
      width,
      height,
      ...(populate && { tabs: listWindowTabs(window).map((tab) => chromeTab(extension, tab)) }),
    };
  }

  async get(
    window: Window,
    extension: IExtension,
    windowId: number,
    options?: chrome.windows.QueryOptions | null,
  ): Promise<chrome.windows.Window> {
    const target = resolveWindow(this.browser, window, windowId);
    return this.toChromeWindow(target, extension, options?.populate);
  }

  async getAll(
    _window: Window,
    extension: IExtension,
    options?: chrome.windows.QueryOptions | null,
  ): Promise<chrome.windows.Window[]> {
    return this.browser.windows.map((w) => this.toChromeWindow(w, extension, options?.populate));
  }

  async getCurrent(
    window: Window,
    extension: IExtension,
    options?: chrome.windows.QueryOptions | null,
  ): Promise<chrome.windows.Window> {
    return this.toChromeWindow(window, extension, options?.populate);
  }

  async getLastFocused(
    window: Window,
    extension: IExtension,
    options?: chrome.windows.QueryOptions | null,
  ): Promise<chrome.windows.Window> {
    return this.toChromeWindow(window, extension, options?.populate);
  }

  async create(
    window: Window,
    extension: IExtension,
    props?: chrome.windows.CreateData | null,
    callerUrl?: string,
    context?: IApiContext,
  ): Promise<chrome.windows.Window> {
    const { x, y, width, height } = window.bounds;
    const created = this.browser.createWindow(this.browser.idGenerator.nextWindowId, {
      bounds: {
        x: props?.left ?? x + NEW_WINDOW_OFFSET,
        y: props?.top ?? y + NEW_WINDOW_OFFSET,
        width: props?.width ?? width,
        height: props?.height ?? height,
      },
      withDesktops: true,
    });

    for (const url of [props?.url ?? []].flat()) {
      await this.tabs.create(window, extension, { url, windowId: created.id }, callerUrl, context);
    }
    return this.toChromeWindow(created, extension, true);
  }

  async remove(window: Window, _extension: IExtension, windowId: number): Promise<void> {
    resolveWindow(this.browser, window, windowId).bw.close();
  }
}
