import { dialog, webContents, type MessageBoxOptions, type WebContents } from 'electron';
import log from 'electron-log';
import type { Browser } from '@/core';
import { currentLocale, t } from '~/i18n';
import { localizeExtension } from '@/core/extensions/messages';
import type { IWebStoreHost, IWebStoreTarget } from './webstore';
import { InstallPrompts, buildInstallPrompt, type IPromptWindow } from './prompt';

const scopeLog = log.scope('WebStore');

export function createWebStoreHost(
  browser: Pick<Browser, 'getTabByWebContentsId'>,
  allWebContents: () => WebContents[] = () => webContents.getAllWebContents(),
  prompts: InstallPrompts = new InstallPrompts(),
): IWebStoreHost {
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
      const options: MessageBoxOptions = {
        type: 'question',
        buttons: [t('common:extensionUninstall.confirm'), t('common:cancel')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: t('common:extensionUninstall.title'),
        message: t('common:extensionUninstall.message', {
          name: localizeExtension(extension, currentLocale()).manifest.name,
        }),
        detail: t('common:extensionUninstall.detail'),
      };
      const owner = browser.getTabByWebContentsId(sender.id)?.window.bw;
      const { response } = owner
        ? await dialog.showMessageBox(owner, options)
        : await dialog.showMessageBox(options);
      return response === 0;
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
