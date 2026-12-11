import { Browser, getCommand, TCommandTrigger, Window } from '@/core';
import { type IpcMainInvokeEvent } from 'electron';
import log from 'electron-log';
import { createHandler, windowChecker, modalChecker, viewChecker, multiConditional } from '@/utils';

const scopeLog = log.scope('IPCCommands');

export function setupCommandsIPC(browser: Browser) {
  //--------------------------------------------------------------------------------------
  createHandler<{
    trigger: TCommandTrigger;
    params: Record<string, unknown> | undefined;
    win: Window;
    event: IpcMainInvokeEvent;
  }>(
    'commands:perform',
    'handle',
    browser,
    [
      multiConditional(
        [[(args) => typeof args.winId === 'number', [windowChecker]]],
        [modalChecker, viewChecker.bind(null, ['tab-switcher'])],
      ),
    ],
    async ({ trigger, params, win, event }) => {
      const command = getCommand(trigger);
      if (!command) {
        scopeLog.error(`Command not found for trigger: ${trigger}`);
        return;
      }

      if (!win.isCommandAllowed(trigger)) {
        scopeLog.info(`Command ${trigger} blocked: desktop ${win.selectedDesktop.id} is locked`);
        return;
      }

      scopeLog.info(`Performing command for trigger: ${trigger}`);

      const comesFromPerformCommand = event.sender.getURL().includes('perform-command');

      if (comesFromPerformCommand && command.modal) {
        // Show command page...
        const query = {
          ...(command.modal.props?.query || {}),
        };
        const selectedDesktop = win.selectedDesktop;
        query['desktopId'] = selectedDesktop.id.toString();
        query['desktopLabel'] = selectedDesktop.label;

        win.openModal(command.modal.page, { ...command.modal.props, query });
        return;
      }

      const promises: Promise<unknown>[] = [];

      // Close modal
      if (win.modal && win.modal.isOpen) {
        promises.push(
          new Promise((resolve) => {
            win.modal.close();
            resolve(null);
          }),
        );
      }

      // Perform command
      promises.push(browser.performCommand(win, trigger, params));

      Promise.all(promises).then((result) => {
        if (command.onPerformed) {
          command.onPerformed(result[1] as unknown as void);
        }
      });
    },
  );
}
