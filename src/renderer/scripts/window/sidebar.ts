import type { TWindowId, IDesktop, IDownloads, IAppUpdaterInfo } from '~/types';
import {
  btnIcon,
  Renderer,
  c,
  h,
  getSearchParams,
  selectDesktopFromEvent,
  desktopMenuFromEvent,
  desktopIdFromEvent,
} from '#/scripts';
import BtnClose from '#/icons/close.svg?raw';
import BtnMinimize from '#/icons/down.svg?raw';
import BtnMaximize from '#/icons/up.svg?raw';
import BtnSidebar from '#/icons/sidebar.svg?raw';
import BtnNewTab from '#/icons/add-circle.svg?raw';
import BtnPerformCommand from '#/icons/command.svg?raw';
import IdleIcon from '#/icons/downloads.svg?raw';
import AnimatedIcon from '#/icons/downloads-animated.svg?raw';
import { DRAG_IMAGE_SIZE, DRAG_TARGET_BG } from './constants';
import { createDesktopDragImage, disposeDesktopDragImage, clearDragTargetBg } from './helpers';
import { animateDesktopDrop } from './desktop-drop';

export function renderWindowButtons(winId: TWindowId, renderer: Renderer) {
  renderer.update([
    btnIcon(BtnClose, {
      classNames: ['text-white'],
      size: 4,
      padded: true,
      onClick: () => abCommands.perform(winId, 'close-window'),
      key: 'close',
    }),
    btnIcon(BtnMinimize, {
      classNames: ['text-white'],
      size: 4,
      padded: true,
      onClick: () => abCommands.perform(winId, 'minimize-window'),
      key: 'minimize',
    }),
    btnIcon(BtnMaximize, {
      classNames: ['text-white'],
      size: 4,
      padded: true,
      onClick: () => abCommands.perform(winId, 'maximize-window'),
      key: 'maximize',
    }),
  ]);
}

export function renderActions(winId: TWindowId, renderer: Renderer) {
  renderer.update([
    btnIcon(BtnSidebar, {
      size: 5,
      padded: true,
      classNames: ['text-white', 'group-[.collapsed]/sidebar:ml-0.5'],
      onClick: () => abCommands.perform(winId, 'toggle-sidebar'),
      key: 'toggle',
    }),
    btnIcon(BtnNewTab, {
      size: 5,
      padded: true,
      classNames: ['text-white', 'group-[.collapsed]/sidebar:hidden'],
      onClick: () => abModal.open(winId, 'new-tab'),
      key: 'new-tab',
    }),
    btnIcon(BtnPerformCommand, {
      size: 5,
      padded: true,
      classNames: ['text-white', 'group-[.collapsed]/sidebar:hidden'],
      onClick: () => abModal.open(winId, 'perform-command'),
      key: 'perform',
    }),
  ]);
}

let dragImage: HTMLDivElement | undefined;
let draggedDesktopId: number | undefined;

export function renderDesktops(renderer: Renderer, desktops: IDesktop[]) {
  renderer.update(
    desktops.map((desktop) => {
      const shortName =
        desktop.shortName && desktop.shortName.trim() !== '' ? desktop.shortName : '';

      const hasActiveTabs = desktop.hasTabs && desktop.hasActiveTabs;
      const hasNoActiveTabs = desktop.hasTabs && !desktop.hasActiveTabs;

      return h(
        'div',
        {
          key: desktop.id,
          'data-desktop-id': String(desktop.id),
          class: c(
            'group/desktop',
            'relative',
            desktop.selected ? 'selected' : `group-[.collapsed]/sidebar:hidden`,
          ),
          style: 'app-region: no-drag;',
        },
        h(
          'div',
          {
            class: c(
              'border',
              'rounded-full',
              'cursor-pointer',
              'items-center',
              'justify-center',
              'relative',
              'flex',
              'select-none',
              'overflow-hidden',
              'w-9',
              'h-9',
              'text-sm',
              'group-[.collapsed]/sidebar:text-xs',
              'group-[.collapsed]/sidebar:w-8',
              'group-[.collapsed]/sidebar:h-8',
              'mx-auto',
              'desktop',
              'transition-shadow',
              'duration-200',
              'group-[.selected]/desktop:shadow-[0_0_0_3px_rgba(255,255,255,0.12)]',
              desktop.requireAttention && 'bg-red-500/20 border-error',
            ),
            onclick: selectDesktopFromEvent,
            oncontextmenu: desktopMenuFromEvent,
            draggable: 'true',
            ondragover: function (e: Event) {
              const dragEvent = e as DragEvent;
              dragEvent.preventDefault();
              if (dragEvent.dataTransfer) {
                dragEvent.dataTransfer.dropEffect = 'move';
              }
              (e.currentTarget as HTMLElement).classList.add(DRAG_TARGET_BG);
            },
            ondragleave: function (e: Event) {
              const badge = e.currentTarget as HTMLElement;
              const related = (e as DragEvent).relatedTarget as Node | null;
              if (related && badge.contains(related)) return;
              badge.classList.remove(DRAG_TARGET_BG);
            },
            ondragstart: function (e: Event) {
              const dragEvent = e as DragEvent;
              if (!dragEvent.dataTransfer) return;
              dragEvent.stopPropagation();
              dragEvent.dataTransfer.effectAllowed = 'move';
              dragEvent.dataTransfer.setData('text/plain', String(desktop.id));
              draggedDesktopId = desktop.id;

              disposeDesktopDragImage(dragImage);
              dragImage = createDesktopDragImage(String(desktop.id));

              dragEvent.dataTransfer.setDragImage(
                dragImage,
                DRAG_IMAGE_SIZE / 2,
                DRAG_IMAGE_SIZE / 2,
              );
            },
            ondrop: function (e: Event) {
              const dropEvent = e as DragEvent;
              dropEvent.preventDefault();
              dropEvent.stopPropagation();

              const targetId = desktopIdFromEvent(dropEvent);
              if (targetId !== null && targetId !== draggedDesktopId) {
                abDesktops.swap(getSearchParams().winId, draggedDesktopId!, targetId);
              }
            },
            ondragend: function () {
              disposeDesktopDragImage(dragImage);
              dragImage = undefined;
              draggedDesktopId = undefined;
              clearDragTargetBg();
            },
          },
          h('div', {
            class: c(
              'desktop-bg',
              'pointer-events-none',
              'absolute',
              'inset-0',
              'rounded-full',
              'bg-white/25',
              'transition-opacity',
              'duration-200',
              'ease-out',
              'motion-reduce:transition-none',
              desktop.selected ? 'opacity-100' : 'opacity-0',
            ),
          }),
          h(
            'span',
            {
              class: c(
                desktop.selected && shortName && 'hidden',
                shortName && 'group-hover/desktop:opacity-0',
              ),
            },
            desktop.id,
          ),
          h(
            'div',
            {
              class: c(
                'w-[3px]',
                'h-[3px]',
                'rounded-full',
                'absolute',
                'bottom-1',
                'left-1/2',
                '-translate-x-1/2',
                hasActiveTabs && 'bg-white',
                hasNoActiveTabs && 'bg-white/20',
              ),
            },
            '',
          ),
          h(
            'div',
            {
              class: c(
                'group-[.collapsed]/sidebar:text-[8px]',
                'text-[10px]',
                'whitespace-nowrap',
                'left-1/2',
                '-translate-x-1/2',
                'absolute',
                'opacity-0',
                'transition-opacity',
                'duration-200',
                'ease-out',
                'motion-reduce:transition-none',
                shortName
                  ? `group-[.selected]/desktop:opacity-100 group-hover/desktop:opacity-100`
                  : 'opacity-0',
              ),
            },
            shortName,
          ),
        ),
      );
    }),
  );
  animateDesktopDrop(desktops.find((desktop) => desktop.selected)?.id);
}

export function renderDownloadsButton(winId: TWindowId, renderer: Renderer, data?: IDownloads) {
  // const icon = completedFlash ? CompletedIcon : downloading ? AnimatedIcon : IdleIcon;
  const icon = data?.downloading ? AnimatedIcon : IdleIcon;
  renderer.update(
    h(
      'div',
      {
        style: 'app-region: no-drag;',
        class: 'relative select-none -ml-1 group-[.collapsed]/sidebar:ml-0',
      },
      h(
        'span',
        {
          class: c(
            !data?.activeCount && 'hidden',
            'bg-error',
            'text-error-content',
            'w-3',
            'h-3',
            'text-[9px]',
            'rounded-full',
            'flex',
            'items-center',
            'justify-center',
            'absolute',
            '-top-1',
            '-right-0.5',
          ),
        },
        data?.activeCount,
      ),
      btnIcon(icon, {
        classNames: ['text-white', 'w-4.5!', 'h-4.5!' /*completedFlash && 'icon-bounce'*/],
        size: 5,
        padded: true,
        id: 'downloads-icon',
        onClick: () => {
          const bounds = (
            document.getElementById('downloads-icon') as HTMLButtonElement
          ).getBoundingClientRect();
          abModal.openContextual(winId, 'contextual-downloads-modal', {
            bounds: {
              x: bounds.x,
              y: bounds.y,
              width: bounds.width,
              height: bounds.height,
            },
            anchor: 'bottom-left',
          });
        },
      }),
    ),
  );
}

export function renderWindowId(winId: TWindowId, renderer: Renderer) {
  renderer.update(
    h(
      'div',
      { class: 'text-xs text-white/50 tabular-nums group-[.collapsed]/sidebar:hidden' },
      `ID: ${winId}`,
    ),
  );
}

export function renderVersionAvailable(
  winId: TWindowId,
  renderer: Renderer,
  data: IAppUpdaterInfo | null,
  t: Record<string, string>,
) {
  if (!data) {
    renderer.update(h('div', {}));
    return;
  }

  switch (data.status) {
    case 'available': {
      renderer.update(
        h(
          'button',
          {
            class: c(
              'btn',
              'btn-xs',
              'btn-outline',
              'bg-white',
              'border-white',
              'text-black',
              'inline-flex',
              'w-full',
              'group-[.collapsed]/sidebar:hidden',
            ),
            style: 'app-region: no-drag;',
            id: 'appupdater-info-btn',
            onclick: (e) => {
              const bounds = (e.target as HTMLButtonElement).getBoundingClientRect();
              abModal.openContextual(winId, 'contextual-app-updater', {
                bounds: {
                  x: bounds.x,
                  y: bounds.y,
                  width: bounds.width,
                  height: bounds.height,
                },
                anchor: 'top-left',
              });
            },
          },
          t['pages:window.updateAvailable'],
        ),
      );
      break;
    }
    case 'downloading': {
      renderer.update(
        h(
          'span',
          {
            class: c(
              'btn',
              'btn-xs',
              'btn-outline',
              'bg-white',
              'border-white',
              'text-black',
              'inline-flex',
              'w-full',
              'group-[.collapsed]/sidebar:hidden',
            ),
          },
          t['pages:window.updateProgress'].replace('{{percent}}', data.progress.toFixed(0)),
        ),
      );
      break;
    }
    case 'downloaded': {
      renderer.update(
        h(
          'button',
          {
            class: c(
              'btn',
              'btn-xs',
              'btn-outline',
              'bg-white',
              'border-white',
              'text-black',
              'inline-flex',
              'w-full',
              'group-[.collapsed]/sidebar:hidden',
            ),
            style: 'app-region: no-drag;',
            onclick: () => {
              abAppUpdater.install(winId);
            },
          },
          t['pages:window.updateInstall'],
        ),
      );
      break;
    }
  }
}
