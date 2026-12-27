import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

type ExtensionTarget =
  | NonNullable<typeof globalThis.chrome>
  | NonNullable<typeof globalThis.browser>;

contextBridge.executeInMainWorld({
  func: (
    isExtension: boolean,
    iniPopup: (width: number, height: number) => void,
    crxMessage: <T>(extensionId: string, method: string, ...args: unknown[]) => Promise<T>,
    crxEvent: <T>(
      eventName: string,
      callback: (event: IpcRendererEvent, params: T) => void,
    ) => void,
    crxListen: (extensionId: string, eventName: string) => void,
  ) => {
    if (!isExtension) {
      return;
    }

    // Ini extension popup
    if (typeof document !== 'undefined') {
      document.addEventListener('DOMContentLoaded', async () => {
        const elements = [document.documentElement, document.body].filter(
          (element): element is HTMLElement => element !== null,
        );
        const width = Math.ceil(
          Math.max(...elements.flatMap((element) => [element.scrollWidth, element.offsetWidth])),
        );
        const height = Math.ceil(
          Math.max(...elements.flatMap((element) => [element.scrollHeight, element.offsetHeight])),
        );
        iniPopup(width, height);
      });
    }

    // Chrome APIS
    const targets: ExtensionTarget[] = [];
    const chrome = globalThis.chrome;
    const browser = globalThis.browser;

    if (chrome) targets.push(chrome);
    if (browser) targets.push(browser);

    if (targets.length === 0) {
      console.error('Chrome API is not available in the extension context.');
      return;
    }

    const extensionId = chrome?.runtime?.id;
    if (!extensionId) {
      return;
    }

    const manifest = chrome.runtime.getManifest() as {
      permissions?: string[];
      optional_permissions?: string[];
    };
    const declared = new Set([
      ...(manifest.permissions ?? []),
      ...(manifest.optional_permissions ?? []),
    ]);

    type TListener = (...args: unknown[]) => void;
    type TApi = Record<string, unknown>;

    function createChromeEventApi(eventName: string) {
      const listeners = new Set<TListener>();
      let connected = false;

      const connect = () => {
        connected = true;
        crxEvent(eventName, (_e: unknown, params: unknown) => {
          const args = params && typeof params === 'object' ? Object.values(params) : [];
          for (const listener of listeners) {
            try {
              listener(...args);
            } catch (error) {
              console.error(error);
            }
          }
        });
        crxListen(extensionId, eventName);
      };

      return {
        addListener(listener: TListener) {
          listeners.add(listener);
          if (!connected) connect();
        },
        removeListener(listener: TListener) {
          listeners.delete(listener);
        },
        hasListener(listener: TListener) {
          return listeners.has(listener);
        },
        hasListeners() {
          return listeners.size > 0;
        },
      };
    }

    function createEvents(api: string, names: string[]): TApi {
      return Object.fromEntries(
        names.map((name) => [name, createChromeEventApi(`${api}.${name}`)]),
      );
    }

    function withLastError(message: string, callback: () => void) {
      const original = Object.getOwnPropertyDescriptor(chrome.runtime, 'lastError');
      Object.defineProperty(chrome.runtime, 'lastError', {
        value: { message },
        configurable: true,
      });
      try {
        callback();
      } finally {
        if (original) {
          Object.defineProperty(chrome.runtime, 'lastError', original);
        } else {
          Reflect.deleteProperty(chrome.runtime, 'lastError');
        }
      }
    }

    function createMethod(
      name: string,
      arity: number,
      normalize: (args: unknown[]) => unknown[] = (args) => args,
    ) {
      return (...input: unknown[]) => {
        const last = input.at(-1);
        const callback = typeof last === 'function' ? (last as TListener) : null;
        const given = normalize(callback ? input.slice(0, -1) : input);
        const args = Array.from({ length: arity }, (_, index) => given[index]);

        const result = crxMessage<unknown>(extensionId, name, ...args).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ''));
        });
        if (!callback) return result;

        result.then(
          (value) => callback(value),
          (error: Error) => withLastError(error.message, () => callback()),
        );
        return undefined;
      };
    }

    function createMethods(api: string, arities: Record<string, number>): TApi {
      return Object.fromEntries(
        Object.entries(arities).map(([name, arity]) => [
          name,
          createMethod(`${api}.${name}`, arity),
        ]),
      );
    }

    const optionalFirst = (type: string) => (args: unknown[]) =>
      typeof args[0] === type || args[0] == null ? args : [undefined, ...args];

    const apis: Record<string, TApi> = {
      tabs: {
        ...createMethods('tabs', {
          query: 1,
          get: 1,
          create: 1,
          duplicate: 1,
          remove: 1,
          move: 2,
          group: 1,
          ungroup: 1,
        }),
        update: createMethod('tabs.update', 1, (args) => {
          const [tabId, properties] = optionalFirst('number')(args);
          return [{ ...(properties as object), tabId }];
        }),
        reload: createMethod('tabs.reload', 1, ([tabData]) => [{ tabData }]),
        getCurrent: createMethod('tabs.getCurrent', 0),
        TAB_ID_NONE: -1,
        TAB_INDEX_NONE: -1,
        ...createEvents('tabs', [
          'onCreated',
          'onUpdated',
          'onRemoved',
          'onMoved',
          'onDetached',
          'onAttached',
          'onActivated',
          'onHighlighted',
          'onReplaced',
          'onZoomChange',
        ]),
      },
      tabGroups: {
        ...createMethods('tabGroups', { query: 1, get: 1, move: 2, update: 2 }),
        TAB_GROUP_ID_NONE: -1,
        ...createEvents('tabGroups', ['onCreated', 'onMoved', 'onRemoved', 'onUpdated']),
      },
      windows: {
        get: createMethod('windows.get', 2),
        remove: createMethod('windows.remove', 1),
        ...createMethods('windows', { getAll: 1, getCurrent: 1, getLastFocused: 1, create: 1 }),
        WINDOW_ID_NONE: -1,
        WINDOW_ID_CURRENT: -2,
        ...createEvents('windows', ['onCreated', 'onRemoved', 'onFocusChanged', 'onBoundsChanged']),
      },
      history: {
        ...createMethods('history', { search: 1, getVisits: 1 }),
        ...createEvents('history', ['onVisited', 'onVisitRemoved']),
      },
      cookies: createMethods('cookies', { getAll: 1 }),
      action: createMethods('action', {
        setIcon: 1,
        setBadgeText: 1,
        getBadgeText: 1,
        setBadgeBackgroundColor: 1,
        setBadgeTextColor: 1,
        openPopup: 1,
      }),
      bookmarks: {
        ...createMethods('bookmarks', {
          getTree: 0,
          getSubTree: 1,
          getChildren: 1,
          getRecent: 1,
          get: 1,
          search: 1,
          create: 1,
          update: 2,
          move: 2,
          remove: 1,
          removeTree: 1,
        }),
        ...createEvents('bookmarks', [
          'onChanged',
          'onCreated',
          'onRemoved',
          'onMoved',
          'onChildrenReordered',
          'onImportBegan',
          'onImportEnded',
        ]),
      },
      permissions: {
        ...createMethods('permissions', { contains: 1, request: 1, remove: 1, getAll: 0 }),
        ...createEvents('permissions', ['onAdded', 'onRemoved']),
      },
    };

    if (declared.has('identity')) {
      apis.identity = {
        getRedirectURL: (path = '') =>
          `https://${extensionId}.chromiumapp.org/${String(path).replace(/^\//, '')}`,
        launchWebAuthFlow: createMethod('identity.launchWebAuthFlow', 1),
      };
    }

    if (declared.has('notifications')) {
      apis.notifications = {
        ...createMethods('notifications', { update: 2, clear: 1, getAll: 0 }),
        create: createMethod('notifications.create', 2, optionalFirst('string')),
        ...createEvents('notifications', ['onClicked', 'onClosed', 'onButtonClicked']),
      };
    }

    const runtimeEvents = createEvents('runtime', ['onInstalled', 'onStartup']);

    for (const target of targets) {
      for (const [key, methods] of Object.entries(apis)) {
        Object.defineProperty(target, key, {
          value: { ...(target as unknown as Record<string, object>)[key], ...methods },
          enumerable: true,
          configurable: true,
        });
      }
      for (const [name, event] of Object.entries(runtimeEvents)) {
        Object.defineProperty(target.runtime, name, {
          value: event,
          enumerable: true,
          configurable: true,
        });
      }
    }
  },
  args: [
    process.type === 'service-worker' ||
      location.href.startsWith('chrome-extension://') ||
      /\/extension-popup-failed\/?\?/.test(location.href),
    (width: number, height: number) => {
      return ipcRenderer.send('extensions:ini-popup', {
        width,
        height,
      });
    },
    (extensionId: string, method: string, ...args: unknown[]) => {
      return ipcRenderer.invoke('extensions:crx-message', {
        extensionId,
        action: {
          method,
          args,
        },
        callerUrl: typeof location !== 'undefined' ? location.href : null,
      });
    },
    (eventName: string, callback: (event: IpcRendererEvent, params: unknown) => void) => {
      ipcRenderer.on(`extensions:crx-event:${eventName}`, callback);
    },
    (extensionId: string, eventName: string) => {
      ipcRenderer.send('extensions:crx-listen', { extensionId, eventName });
    },
  ],
});
