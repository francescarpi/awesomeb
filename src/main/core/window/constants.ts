export const MIN_DESKTOPS = 5;
export const MAX_DESKTOPS = 9;

export const LOCKED_DESKTOP_COMMANDS: ReadonlySet<string> = new Set([
  'next-desktop',
  'previous-desktop',
  'select-desktop',
  'add-desktop',
  'move-desktop-left',
  'move-desktop-right',
  'select-tab',
  'open-closed',
  'select-first-tab-require-attention',
  'new-window',
  'close-window',
  'minimize-window',
  'maximize-window',
  'save-session',
  'check-for-updates',
  'copy-version',
]);

export const LOCKED_DESKTOP_MODALS: ReadonlySet<string> = new Set([
  'perform-command',
  'select-desktop',
  'select-tab',
  'open-closed',
  'new-window',
  'about',
]);

export const SYSTEM_MODALS: ReadonlySet<string> = new Set([
  'prompt-alert',
  'prompt-confirm',
  'prompt-prompt',
  'login',
  'request-permission',
  'client-certificate',
  'webstore-install',
  'quitting',
]);

export const TAB_REQUEST_MODALS: ReadonlySet<string> = new Set([
  'login',
  'request-permission',
  'client-certificate',
]);

export const TAB_LIST_MODALS: ReadonlySet<string> = new Set(['select-tab', 'open-closed']);
