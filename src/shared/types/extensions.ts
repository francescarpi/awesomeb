import type { IExtension, IExtensionManifest, IExtensionAction } from '@/core/extensions/schemes';

export interface IExtensions {
  path: string;
  extensions: IExtension[];
}

export type TExtensionId = string;

export interface IWebStoreInstallPrompt {
  id: TExtensionId;
  name: string;
  iconUrl: string | null;
  permissions: string[];
  optionalPermissions: string[];
}

export type { IExtension, IExtensionManifest, IExtensionAction };
