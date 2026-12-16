import type {
  IEntity,
  IPartitionEntity,
  ITabEntity,
  IThemeEntity,
  TEntityType,
  TWindowId,
} from '~/types';
import TabIcon from '#/icons/tab.svg?raw';
import { DEFAULT_FAVICON_SVG } from '#/scripts/vdom';
import { pickerManager, type IPickerSection, type IPickerToken } from './index';
import { filterItems, type IPickerItem, type TPickerIcon } from './state';

export const PICKER_TOKEN_KEYS = [
  'common:picker.sections.profile',
  'common:picker.sections.target',
  'common:picker.tokens.profile',
  'common:picker.tokens.target',
  'common:picker.hints.profile',
  'common:picker.hints.target',
] as const;

type TI18n = Record<string, string>;

export function entityItems(
  section: string,
  entities: IEntity[],
  icon?: (entity: IEntity) => TPickerIcon | undefined,
): IPickerItem[] {
  return entities.map((entity) => ({
    section,
    id: entity.id,
    label: entity.label,
    detail: entity.extra,
    dimmed: entity.isDimmed,
    current: entity.selected,
    icon: icon?.(entity),
  }));
}

export function tabIcon(entity: IEntity, favicon?: string | null): TPickerIcon {
  const tab = entity as ITabEntity;
  if (tab.emoji) return { type: 'text', text: tab.emoji };
  if (favicon) return { type: 'image', src: favicon };
  return { type: 'svg', svg: DEFAULT_FAVICON_SVG };
}

export async function tabIcons(
  winId: TWindowId,
  entities: IEntity[],
): Promise<(entity: IEntity) => TPickerIcon> {
  const favicons = new Map(
    await Promise.all(
      entities.map(async (entity) => {
        const tab = entity as ITabEntity;
        const favicon = tab.emoji
          ? null
          : await abFavicons.get(winId, parseInt(tab.id, 10)).catch(() => null);
        return [tab.id, favicon] as const;
      }),
    ),
  );
  return (entity) => tabIcon(entity, favicons.get(entity.id));
}

export function partitionIcon(entity: IEntity): TPickerIcon {
  return { type: 'swatch', color: (entity as IPartitionEntity).color };
}

export function themeIcon(entity: IEntity): TPickerIcon {
  const theme = entity as IThemeEntity;
  return {
    type: 'background',
    background: theme.image
      ? `center / cover url(${JSON.stringify(theme.image)})`
      : `linear-gradient(${theme.degrees}deg, ${theme.primary}, ${theme.secondary})`,
  };
}

export function profileToken(
  t: TI18n,
  profiles: IPartitionEntity[],
  defaultId: string,
): IPickerToken {
  return {
    key: 'profile',
    trigger: '@',
    title: t['common:picker.tokens.profile'],
    hint: t['common:picker.hints.profile'],
    section: { label: t['common:picker.sections.profile'] },
    options: profiles.map((p) => ({ id: p.id, label: p.label, icon: partitionIcon(p) })),
    defaultId,
  };
}

export function targetToken(t: TI18n, targets: IEntity[], defaultId: string): IPickerToken {
  return {
    key: 'target',
    trigger: '>',
    title: t['common:picker.tokens.target'],
    hint: t['common:picker.hints.target'],
    section: { label: t['common:picker.sections.target'], icon: { type: 'svg', svg: TabIcon } },
    options: targets.map((target) => ({ id: target.id, label: target.label })),
    defaultId,
  };
}

export function defaultProfileId(profiles: IPartitionEntity[]): string {
  return (profiles.find((p) => p.selected) ?? profiles[0])?.id ?? '';
}

export async function listPicker(props: {
  winId: TWindowId;
  entity: TEntityType;
  titleKey: string;
  placeholderKey: string;
  acceptKey?: string;
  icon?: (entity: IEntity) => TPickerIcon | undefined;
  icons?: (entities: IEntity[]) => Promise<(entity: IEntity) => TPickerIcon | undefined>;
  sectionIcon?: TPickerIcon;
  onAccept: (item: IPickerItem) => void;
}): Promise<void> {
  const acceptKey = props.acceptKey ?? 'common:picker.select';
  const [entities, t] = await Promise.all([
    abEntities.fetch<IEntity>(props.winId, props.entity),
    abI18n.t({ winId: props.winId }, [
      { key: props.titleKey },
      { key: props.placeholderKey },
      { key: acceptKey },
    ]),
  ]);

  const icon = props.icons ? await props.icons(entities) : props.icon;
  const all = entityItems('list', entities, icon);
  const section: IPickerSection = { label: t[props.titleKey], icon: props.sectionIcon };

  await pickerManager({
    winId: props.winId,
    placeholder: t[props.placeholderKey],
    acceptHint: t[acceptKey],
    sections: { list: section },
    items: (query) => filterItems(all, query),
    onAccept: (item) => props.onAccept(item),
  });
}
