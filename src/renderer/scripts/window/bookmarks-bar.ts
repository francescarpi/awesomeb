import { h, icon, Renderer, type VNode } from '#/scripts';
import { EBookmarkType, type IBookmarksBarItem, type TWindowId } from '~/types';
import { countFittingItems } from './bookmarks-bar.overflow';
import Folder from '#/icons/folder.svg?raw';
import Link from '#/icons/link.svg?raw';

const ITEM_GAP = 4;
const MENU_GAP = 4;

function openMenu(
  winId: TWindowId,
  button: HTMLElement,
  target: { folderId: string } | { fromIndex: number },
) {
  const { x, bottom } = button.getBoundingClientRect();
  abMenu.contextMenu(winId, 'bookmarks-bar', { ...target, x, y: bottom + MENU_GAP });
}

function renderItem(winId: TWindowId, item: IBookmarksBarItem): VNode {
  const isFolder = item.type === EBookmarkType.Folder;

  return h(
    'button',
    {
      key: item.id,
      'data-bookmark-id': item.id,
      class:
        'flex items-center gap-1.5 h-7 px-2 max-w-40 shrink-0 rounded-md text-xs text-white cursor-pointer hover:bg-white/20',
      title: item.url ? `${item.title}\n${item.url}` : item.title,
      onclick: (event) => {
        if (isFolder) {
          openMenu(winId, event.currentTarget as HTMLElement, { folderId: item.id });
        } else {
          abBookmarks.openFromBar(
            winId,
            item.id,
            (event as MouseEvent).metaKey || (event as MouseEvent).ctrlKey,
          );
        }
      },
    },
    item.favicon
      ? h('img', { src: item.favicon, class: 'w-4 h-4 shrink-0' })
      : icon(isFolder ? Folder : Link, 'text-white', '4'),
    item.title ? h('span', { class: 'truncate' }, item.title) : null,
  );
}

function updateOverflow(bar: HTMLElement) {
  const items = [...bar.querySelectorAll<HTMLElement>('[data-bookmark-id]')];
  const overflow = bar.querySelector<HTMLElement>('#bookmarks-bar-overflow');
  if (!overflow || bar.clientWidth === 0) return;

  overflow.style.display = '';
  const fitting = countFittingItems(
    items.map((item) => item.offsetWidth),
    bar.clientWidth,
    overflow.offsetWidth,
    ITEM_GAP,
  );

  items.forEach((item, index) => {
    item.style.visibility = index < fitting ? '' : 'hidden';
  });
  overflow.dataset.fromIndex = String(fitting);
  overflow.style.display = fitting < items.length ? '' : 'none';
}

export async function startBookmarksBar(winId: TWindowId) {
  const bar = document.getElementById('bookmarks-bar') as HTMLDivElement;
  const renderer = new Renderer(h('div', {})).render('bookmarks-bar');
  const t = await abI18n.t({ winId }, [
    { key: 'pages:bookmarksBar.empty' },
    { key: 'pages:bookmarksBar.more' },
  ]);

  const update = (items: IBookmarksBarItem[]) => {
    if (items.length === 0) {
      renderer.update(
        h('span', { class: 'px-2 text-xs text-white/70 truncate' }, t['pages:bookmarksBar.empty']),
      );
      return;
    }

    renderer.update([
      h(
        'div',
        { class: 'flex flex-1 min-w-0 gap-1 overflow-hidden' },
        ...items.map((item) => renderItem(winId, item)),
      ),
      h(
        'button',
        {
          id: 'bookmarks-bar-overflow',
          class: 'h-7 px-2 shrink-0 rounded-md text-sm text-white cursor-pointer hover:bg-white/20',
          title: t['pages:bookmarksBar.more'],
          'aria-label': t['pages:bookmarksBar.more'],
          onclick: (event) => {
            const button = event.currentTarget as HTMLElement;
            openMenu(winId, button, { fromIndex: Number(button.dataset.fromIndex) });
          },
        },
        '»',
      ),
    ]);
    updateOverflow(bar);
  };

  abBookmarks.onRefreshBar(update);
  new ResizeObserver(() => updateOverflow(bar)).observe(bar);
  update(await abBookmarks.getBar(winId));
}
