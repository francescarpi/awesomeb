import { Window } from './window';
import log from 'electron-log';

const scopeLog = log.scope('WindowEvents');

export function registerWindowEvents(window: Window) {
  //--------------------------------------------------------------------------------------
  window.bw.on('focus', () => {
    scopeLog.info(`Window focused: ${window.id}`);
    window.browser.eventsChannel.emit('window:window-focus', window.id);
  });

  //--------------------------------------------------------------------------------------
  window.bw.on('blur', () => {
    window.sidebarPeek.onWindowBlur();
    if (window.modal) {
      return;
    }
    scopeLog.info(`Window blurred: ${window.id}`);
    window.browser.eventsChannel.emit('window:window-blur', window.id);
  });

  //--------------------------------------------------------------------------------------
  window.bw.on('resize', () => {
    window.browser.eventsChannel.emit('window:window-did-resize', window);
  });

  //--------------------------------------------------------------------------------------
  window.bw.on('move', () => {
    window.renderViews();
  });

  //--------------------------------------------------------------------------------------
  window.bw.on('enter-html-full-screen', () => {
    const floating = window.focusedFloatingTab;
    if (floating) {
      window.setFullScreenTab(floating.tab.id);
    }
    window.setFullScreen(true);
  });

  //--------------------------------------------------------------------------------------
  window.bw.on('leave-html-full-screen', () => {
    window.setFullScreen(false);
  });

  //--------------------------------------------------------------------------------------
  window.bw.on('close', () => {
    window.browser.removeWindow(window.id);
  });
}
