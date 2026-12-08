import type { IBrandVersion } from '@/core/webstore/helpers';

export interface IWebStoreEnvelope {
  value?: unknown;
  error?: string;
}

export type TWebStoreInvoke = (channel: string, ...args: unknown[]) => Promise<IWebStoreEnvelope>;
export type TWebStoreCall = (
  namespace: string,
  method: string,
  args: unknown[],
) => Promise<IWebStoreEnvelope>;

export type TWebStoreDispatch = (event: string, payload: unknown) => void;
export type TWebStoreSubscribe = (dispatch: TWebStoreDispatch) => void;

export interface IWebStoreApiSpec {
  [namespace: string]: {
    methods: string[];
    events: string[];
    enums?: Record<string, Record<string, string>>;
  };
}

const IPC_METHODS: Record<string, string> = {
  'webstorePrivate.beginInstallWithManifest3': 'webstore:begin-install',
  'webstorePrivate.completeInstall': 'webstore:complete-install',
  'webstorePrivate.getExtensionStatus': 'webstore:get-extension-status',
  'management.getAll': 'webstore:management-get-all',
  'management.get': 'webstore:management-get',
  'management.uninstall': 'webstore:management-uninstall',
  'management.setEnabled': 'webstore:management-set-enabled',
};

const RESULTS = [
  '',
  'success',
  'user_gesture_required',
  'unknown_error',
  'feature_disabled',
  'unsupported_extension_type',
  'missing_dependencies',
  'install_error',
  'user_cancelled',
  'invalid_id',
  'blacklisted',
  'blocked_by_policy',
  'install_in_progress',
  'launch_in_progress',
  'manifest_error',
  'icon_error',
  'invalid_icon_url',
  'already_installed',
  'blocked_for_child_account',
];

function toChromeEnum(values: string[]): Record<string, string> {
  return Object.fromEntries(values.map((value) => [value.toUpperCase(), value]));
}

function localAnswers(chromeVersion: string): Record<string, unknown> {
  return {
    'webstorePrivate.isInIncognitoMode': false,
    'webstorePrivate.getBrowserLogin': { login: '' },
    'webstorePrivate.getStoreLogin': '',
    'webstorePrivate.setStoreLogin': undefined,
    'webstorePrivate.getReferrerChain': '',
    'webstorePrivate.getWebGLStatus': 'webgl_allowed',
    'webstorePrivate.getIsLauncherEnabled': false,
    'webstorePrivate.enableAppLauncher': undefined,
    'webstorePrivate.getEphemeralAppsEnabled': false,
    'webstorePrivate.isPendingCustodianApproval': false,
    'webstorePrivate.getMV2DeprecationStatus': 'inactive',
    'webstorePrivate.getFullChromeVersion': {
      version_number: chromeVersion,
      app_name: 'Google Chrome',
    },
  };
}

export const WEBSTORE_API: IWebStoreApiSpec = {
  webstorePrivate: {
    methods: [...Object.keys(IPC_METHODS), ...Object.keys(localAnswers(''))]
      .filter((key) => key.startsWith('webstorePrivate.'))
      .map((key) => key.slice('webstorePrivate.'.length)),
    events: [],
    enums: {
      Result: toChromeEnum(RESULTS),
      WebGlStatus: toChromeEnum(['webgl_allowed', 'webgl_blocked']),
      ExtensionInstallStatus: toChromeEnum([
        'can_request',
        'request_pending',
        'blocked_by_policy',
        'installable',
        'enabled',
        'disabled',
        'terminated',
        'blacklisted',
        'custodian_approval_required',
        'force_installed',
        'deprecated_manifest_version',
        'corrupted',
      ]),
      MV2DeprecationStatus: toChromeEnum(['inactive', 'warning', 'soft_disable', 'hard_disable']),
    },
  },
  management: {
    methods: ['getAll', 'get', 'uninstall', 'setEnabled'],
    events: ['onInstalled', 'onUninstalled', 'onEnabled', 'onDisabled'],
    enums: {
      ExtensionDisabledReason: toChromeEnum(['unknown', 'permissions_increase']),
      ExtensionType: toChromeEnum([
        'extension',
        'hosted_app',
        'packaged_app',
        'legacy_packaged_app',
        'theme',
        'login_screen_extension',
      ]),
      ExtensionInstallType: toChromeEnum(['admin', 'development', 'normal', 'sideload', 'other']),
      LaunchType: toChromeEnum([
        'OPEN_AS_REGULAR_TAB',
        'OPEN_AS_PINNED_TAB',
        'OPEN_AS_WINDOW',
        'OPEN_FULL_SCREEN',
      ]),
    },
  },
};

export function createWebStoreCall(invoke: TWebStoreInvoke, chromeVersion: string): TWebStoreCall {
  const answers = localAnswers(chromeVersion);
  return async (namespace, method, args) => {
    const key = `${namespace}.${method}`;
    const channel = IPC_METHODS[key];
    if (channel) {
      try {
        return (await invoke(channel, ...args)) ?? { error: `${key} failed` };
      } catch (err) {
        return { error: err instanceof Error ? err.message : `${key} failed` };
      }
    }
    if (key in answers) return { value: answers[key] };
    return { error: `${key} is not supported` };
  };
}

// Serialized by contextBridge.executeInMainWorld: it must not reference anything outside its body.
export function installWebStoreApi(
  spec: IWebStoreApiSpec,
  call: TWebStoreCall,
  subscribe: TWebStoreSubscribe,
  userAgent: string,
  withChromeBrandList: (brands: IBrandVersion[]) => IBrandVersion[],
) {
  type Callback = (value?: unknown) => void;
  const scope = globalThis as unknown as { chrome?: Record<string, unknown> };
  const chrome = scope.chrome ?? {};
  scope.chrome = chrome;

  function runCallback(callback: Callback, response: IWebStoreEnvelope) {
    const created = !chrome.runtime;
    if (created) chrome.runtime = {};
    const runtime = chrome.runtime as Record<string, unknown>;
    if (response.error) {
      Object.defineProperty(runtime, 'lastError', {
        value: { message: response.error },
        configurable: true,
      });
    }
    try {
      callback(response.value);
    } finally {
      delete runtime.lastError;
      if (created) delete chrome.runtime;
    }
  }

  function createMethod(namespace: string, method: string) {
    return (...input: unknown[]) => {
      const args = [...input];
      const callback =
        typeof args[args.length - 1] === 'function' ? (args.pop() as Callback) : undefined;
      while (args.length > 0 && args[args.length - 1] === undefined) args.pop();
      const pending = Promise.resolve()
        .then(() => call(namespace, method, args))
        .then(
          (response): IWebStoreEnvelope => response ?? { error: `${namespace}.${method} failed` },
          (err: unknown): IWebStoreEnvelope => ({
            error: err instanceof Error ? err.message : `${namespace}.${method} failed`,
          }),
        );
      if (callback) {
        pending.then((response) => runCallback(callback, response));
        return undefined;
      }
      return pending.then((response) => {
        if (response.error) throw new Error(response.error);
        return response.value;
      });
    };
  }

  type Listener = (payload: unknown) => void;
  const listeners = new Map<string, Set<Listener>>();

  function createEvent(key: string) {
    const registered = new Set<Listener>();
    listeners.set(key, registered);
    return {
      addListener: (listener: Listener) => {
        if (typeof listener === 'function') registered.add(listener);
      },
      removeListener: (listener: Listener) => {
        registered.delete(listener);
      },
      hasListener: (listener: Listener) => registered.has(listener),
      hasListeners: () => registered.size > 0,
    };
  }

  for (const [namespace, { methods, events, enums }] of Object.entries(spec)) {
    const api: Record<string, unknown> = { ...enums };
    for (const method of methods) api[method] = createMethod(namespace, method);
    for (const event of events) api[event] = createEvent(`${namespace}.${event}`);
    chrome[namespace] = api;
  }

  subscribe((event, payload) => {
    const registered = listeners.get(event);
    if (!registered) return;
    for (const listener of [...registered]) {
      try {
        listener(payload);
      } catch (err) {
        console.error(`Error in event handler for ${event}:`, err);
      }
    }
  });

  if (typeof Navigator === 'undefined') return;

  Object.defineProperty(Navigator.prototype, 'userAgent', {
    get: () => userAgent,
    configurable: true,
  });
  Object.defineProperty(Navigator.prototype, 'appVersion', {
    get: () => userAgent.replace(/^Mozilla\//, ''),
    configurable: true,
  });

  type UAData = {
    brands: IBrandVersion[];
    mobile: boolean;
    platform: string;
    getHighEntropyValues: (hints: string[]) => Promise<Record<string, unknown>>;
  };
  const uaData = (navigator as unknown as { userAgentData?: UAData }).userAgentData;
  if (!uaData) return;

  const brands = withChromeBrandList(uaData.brands);
  const chromeUAData = {
    brands,
    mobile: uaData.mobile,
    platform: uaData.platform,
    getHighEntropyValues: async (hints: string[]) => {
      const values = await uaData.getHighEntropyValues(hints);
      return {
        ...values,
        ...(Array.isArray(values.brands)
          ? { brands: withChromeBrandList(values.brands as IBrandVersion[]) }
          : {}),
        ...(Array.isArray(values.fullVersionList)
          ? { fullVersionList: withChromeBrandList(values.fullVersionList as IBrandVersion[]) }
          : {}),
      };
    },
    toJSON: () => ({ brands, mobile: uaData.mobile, platform: uaData.platform }),
  };
  Object.defineProperty(Navigator.prototype, 'userAgentData', {
    get: () => chromeUAData,
    configurable: true,
  });
}
