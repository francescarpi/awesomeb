export { AdBlocker } from './adblocker';
export { setupAdBlockerIPC } from './ipc';
export type * from './types';

import { AdBlocker } from './adblocker';

export const adblocker = new AdBlocker();
