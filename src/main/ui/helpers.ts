import { WebContents } from 'electron';
import { config } from '@/core/config';
import { DEFAULT_UI_THEME } from '~/constants';
import { currentLocale, getRendererBundleHash } from '~/i18n/i18n';
import log from 'electron-log';
import { uiPageUrl } from '@/core/browser/protocols';

const scopeLog = log.scope('UIHelpers');

export async function loadPage(wc: WebContents, page: string, query: Record<string, string> = {}) {
  const locale = currentLocale();
  const finalQuery = {
    theme: config.getProperty('uiTheme') ?? DEFAULT_UI_THEME,
    ...query,
    i18nLocale: locale,
    i18nHash: getRendererBundleHash(locale),
  };

  if (process.env.ELECTRON_RENDERER_URL) {
    const params = new URLSearchParams(finalQuery);
    const finalUrl = `${process.env.ELECTRON_RENDERER_URL}/${page}?${params.toString()}`;
    scopeLog.debug(`Loading page: ${finalUrl}`);
    await wc.loadURL(finalUrl).catch(() => {});
  } else {
    await wc.loadURL(uiPageUrl(page, finalQuery)).catch(() => {});
  }
}

export function openDevTools(wc: WebContents, expectedTarget: string) {
  const target = process.env.AB_DEVTOOLS;
  if (target === expectedTarget) {
    wc.openDevTools({ mode: 'detach' });
  }
}
