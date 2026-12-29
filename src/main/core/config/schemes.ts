import { z } from 'zod';
import { UI_THEMES, DEFAULT_UI_THEME } from '~/constants';
import { SUPPORTED_LOCALES } from '~/i18n/constants';

export const ConfigSearchEngineScheme = z
  .object({
    code: z.string(),
    label: z.string(),
    url: z.string(),
  })
  .strict();

export const ConfigPartitionScheme = z
  .object({
    name: z.string(),
    color: z.string(),
  })
  .strict();

export const ConfigThemeScheme = z
  .object({
    name: z.string(),
    primary: z.string(),
    secondary: z.string(),
    degrees: z.number(),
  })
  .strict();

export const ConfigTagScheme = z
  .object({
    id: z.string(),
    color: z.string(),
    textColor: z.string(),
    name: z.string(),
  })
  .strict();

export const ConfigScheme = z
  .object({
    searchEngines: z.array(ConfigSearchEngineScheme),
    partitions: z.array(ConfigPartitionScheme),
    downloadsFolder: z.string(),
    themes: z.array(ConfigThemeScheme),
    // Older versions of AwesomeB have no tags in their config.json, so the
    // field is optional and defaults to an empty list. A required field would
    // fail the validation of an old config and discard every other setting.
    tags: z.array(ConfigTagScheme).default([]),
    permissionsType: z.enum(['standard', 'strict']),
    shortcutMap: z.string(),
    shortcutsOverrides: z.record(z.string(), z.string()),
    historyRetentionDays: z.number().default(7),
    closedTabsRetentionDays: z.number().default(7),
    closedTabsMaxLength: z.number().int().min(1).default(30),
    uiTheme: z.enum(UI_THEMES).default(DEFAULT_UI_THEME),
    locale: z.enum(SUPPORTED_LOCALES as [string, ...string[]]).optional(),
    // Optional so configs written before the ad blocker existed still validate;
    // a required field would discard every other setting of an old config.
    adBlockEnabled: z.boolean().default(true),
    safeBrowsingEnabled: z.boolean().default(true),
    sidebarHoverPeek: z.boolean().default(true),
    bookmarksBarVisible: z.boolean().default(false),
    askBeforeDownload: z.boolean().default(true),
    aggressiveShortcuts: z.boolean().default(false),
    starRequestSeen: z.boolean().default(false),
  })
  .strict();

export type TSearchEngineCode = string;

export type IConfig = z.infer<typeof ConfigScheme>;
export type IConfigSearchEngine = z.infer<typeof ConfigSearchEngineScheme>;
export type IConfigPartition = z.infer<typeof ConfigPartitionScheme>;
export type IConfigTheme = z.infer<typeof ConfigThemeScheme>;
export type IConfigTag = z.infer<typeof ConfigTagScheme>;
