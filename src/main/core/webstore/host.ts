import { dialog, webContents, type MessageBoxOptions, type WebContents } from 'electron';
import log from 'electron-log';
import type { Browser } from '@/core';
import { currentLocale, t } from '~/i18n';
import { localizeExtension } from '@/core/extensions/messages';
import type { IExtension } from '~/types';
import type { IWebStoreHost, IWebStoreTarget } from './webstore';
import { InstallPrompts, buildInstallPrompt, type IPromptWindow } from './prompt';

const scopeLog = log.scope('WebStore');

interface IConfirmText {
  title: string;
  message: string;
  detail: string;
  confirm: string;
}

function extensionName(extension: IExtension): string {
  return localizeExtension(extension, currentLocale()).manifest.name;
}

export function createWebStoreHost(
  browser: Pick<Browser, 'getTabByWebContentsId'>,
  allWebContents: () => WebContents[] = () => webContents.getAllWebContents(),
  prompts: InstallPrompts = new InstallPrompts(),
): IWebStoreHost {
  async function confirm(sender: WebContents, text: IConfirmText): Promise<boolean> {
    const options: MessageBoxOptions = {
      type: 'question',
      buttons: [text.confirm, t('common:cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: text.title,
      message: text.message,
      detail: text.detail,
    };
    const owner = browser.getTabByWebContentsId(sender.id)?.window.bw;
    const { response } = owner
      ? await dialog.showMessageBox(owner, options)
      : await dialog.showMessageBox(options);
    return response === 0;
  }

  return {
    async confirmInstall(request, sender) {
      const window: IPromptWindow | undefined = browser.getTabByWebContentsId(sender.id)?.window;
      if (!window) {
        scopeLog.warn(`Install of ${request.id} requested outside a tab; cancelled`);
        return false;
      }
      return prompts.request(window, buildInstallPrompt(request, t), sender);
    },
    installPrompt(windowId, wcId) {
      return prompts.get(windowId, wcId);
    },
    respondInstallPrompt(windowId, wcId, accepted) {
      return prompts.respond(windowId, wcId, accepted);
    },
    async confirmUninstall(extension, sender) {
      return confirm(sender, {
        title: t('common:extensionUninstall.title'),
        message: t('common:extensionUninstall.message', { name: extensionName(extension) }),
        detail: t('common:extensionUninstall.detail'),
        confirm: t('common:extensionUninstall.confirm'),
      });
    },
    async confirmSetEnabled(extension, enabled, sender) {
      const key = enabled ? 'extensionEnable' : 'extensionDisable';
      return confirm(sender, {
        title: t(`common:${key}.title`),
        message: t(`common:${key}.message`, { name: extensionName(extension) }),
        detail: t(`common:${key}.detail`),
        confirm: t(`common:${key}.confirm`),
      });
    },
    targets() {
      const targets: IWebStoreTarget[] = [];
      for (const contents of allWebContents()) {
        if (contents.isDestroyed()) continue;
        try {
          targets.push({ session: contents.session, frames: contents.mainFrame.framesInSubtree });
        } catch (err) {
          scopeLog.warn(`Could not list frames of web contents ${contents.id}`, err);
        }
      }
      return targets;
    },
  };
}
