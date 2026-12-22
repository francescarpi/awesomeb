import { Permissions } from './permissions';
export { ALLOWED_PERMISSIONS, HARMLESS_CHECK_PERMISSIONS, permissionKey } from './constants';
export { setupPermissionsIPC } from './ipc';

export const permissions = new Permissions();
