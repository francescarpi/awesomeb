import { Permissions } from './permissions';
export {
  ALLOWED_PERMISSIONS,
  HARMLESS_CHECK_PERMISSIONS,
  LOCAL_NETWORK_PERMISSION,
  permissionKey,
} from './constants';
export { setupPermissionsIPC } from './ipc';

export const permissions = new Permissions();
