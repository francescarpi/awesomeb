import { contextBridge, ipcRenderer } from 'electron';
import {
  WEBSTORE_EVENT_CHANNEL,
  isWebStoreUrl,
  toChromeUserAgent,
  withChromeBrandList,
} from '@/core/webstore/helpers';
import { WEBSTORE_API, createWebStoreCall, installWebStoreApi } from './webstore/api';
import { watchChromeLabels } from './webstore/labels';

if (isWebStoreUrl(location.href)) {
  watchChromeLabels(document);
  contextBridge.executeInMainWorld({
    func: installWebStoreApi,
    args: [
      WEBSTORE_API,
      createWebStoreCall(
        (channel, ...args) => ipcRenderer.invoke(channel, ...args),
        process.versions.chrome ?? '',
      ),
      (dispatch: (event: string, payload: unknown) => void) => {
        ipcRenderer.on(WEBSTORE_EVENT_CHANNEL, (_event, name: string, payload: unknown) =>
          dispatch(name, payload),
        );
      },
      toChromeUserAgent(navigator.userAgent),
      withChromeBrandList,
    ],
  });
}
