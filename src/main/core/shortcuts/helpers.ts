import i18next from 'i18next';
import type { IShortcut, IShortcutMap } from '~/types';
import { config } from '@/core';
import { getShortcutMaps } from './index';
import { DEFAULT_SHORTCUTS_MAP } from '~/constants';

interface IResolvedMap {
  map: IShortcutMap;
  mapId: string;
  overrides: Record<string, string>;
  language: string;
  platform: NodeJS.Platform;
  translated: boolean;
}

let resolved: IResolvedMap | null = null;

function resolvedMap(): IShortcutMap {
  const mapId = config.getProperty('shortcutMap');
  const overrides = config.getProperty('shortcutsOverrides');
  const { language, isInitialized: translated } = i18next;
  const { platform } = process;

  if (
    resolved?.mapId !== mapId ||
    resolved.overrides !== overrides ||
    resolved.language !== language ||
    resolved.platform !== platform ||
    resolved.translated !== translated
  ) {
    resolved = { map: getActiveMap(), mapId, overrides, language, platform, translated };
  }
  return resolved.map;
}

export function getShortcut(id: string): IShortcut {
  const map = resolvedMap();
  const shortcut = map.shortcuts[id];
  if (!shortcut) {
    throw new Error(`Shortcut with id "${id}" not found in map "${map.id}".`);
  }
  return shortcut;
}

export function getDefaultMap(): IShortcutMap {
  const id = config.getProperty('shortcutMap') || DEFAULT_SHORTCUTS_MAP;
  const map = getShortcutMaps()[id];
  if (!map) {
    throw new Error(`Shortcut map with id "${id}" not found.`);
  }
  return map;
}

export function getActiveMap(): IShortcutMap {
  const baseMap = getDefaultMap();
  const cloned: IShortcutMap = {
    id: baseMap.id,
    name: baseMap.name,
    shortcuts: Object.fromEntries(Object.entries(baseMap.shortcuts).map(([k, v]) => [k, { ...v }])),
  };

  const overrides = config.getProperty('shortcutsOverrides') ?? {};
  for (const [id, key] of Object.entries(overrides)) {
    if (cloned.shortcuts[id]) {
      cloned.shortcuts[id] = { ...cloned.shortcuts[id], key };
    }
  }

  return cloned;
}
