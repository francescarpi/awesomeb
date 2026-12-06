import { ipcRenderer, webFrame } from 'electron';
import { DOMMonitor } from '@ghostery/adblocker-content';
import type { IAdBlockerCosmetics } from '~/types';

export function wrapScriptlet(script: string): string {
  return `(function(){try{\n${script}\n}catch(e){}})();`;
}

function inject({ styles, scripts }: IAdBlockerCosmetics) {
  if (styles) {
    webFrame.insertCSS(styles, { cssOrigin: 'user' });
  }

  for (const script of scripts) {
    webFrame.executeJavaScript(wrapScriptlet(script)).catch(() => {});
  }
}

export function iniAdBlocker() {
  if (window !== window.top || !/^https?:/.test(window.location.href)) {
    return;
  }

  let initial: IAdBlockerCosmetics | null;

  try {
    initial = ipcRenderer.sendSync('adblocker:cosmetics-start', { url: window.location.href });
  } catch {
    return;
  }

  if (!initial) {
    return;
  }

  inject(initial);

  const { mutationObserver } = initial;

  window.addEventListener(
    'DOMContentLoaded',
    () => {
      const monitor = new DOMMonitor((update) => {
        if (update.type !== 'features') {
          return;
        }

        ipcRenderer
          .invoke('adblocker:cosmetics-update', {
            url: window.location.href,
            classes: update.classes,
            hrefs: update.hrefs,
            ids: update.ids,
          })
          .then((cosmetics: IAdBlockerCosmetics | null) => {
            if (cosmetics) {
              inject(cosmetics);
            }
          })
          .catch(() => {});
      });

      monitor.queryAll(window);

      if (mutationObserver) {
        monitor.start(window);
      }

      window.addEventListener('pagehide', () => monitor.stop(), { once: true });
    },
    { once: true, passive: true },
  );
}
