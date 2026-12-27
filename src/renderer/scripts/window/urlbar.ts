import { h, btnIcon, c, Renderer } from '#/scripts';
import type { TWindowId, TTabId, IURLTabData, IToolbarExtension, THistoryDirection } from '~/types';
import BtnBack from '#/icons/back.svg?raw';
import BtnForward from '#/icons/forward.svg?raw';
import BtnReload from '#/icons/reload.svg?raw';
import BtnCancel from '#/icons/close.svg?raw';
import SafeIcon from '#/icons/safe.svg?raw';
import UnsafeIcon from '#/icons/unsafe.svg?raw';
import BtnCopy from '#/icons/copy.svg?raw';
import BtnSplit from '#/icons/split.svg?raw';
import BtnMenu from '#/icons/menu.svg?raw';

function openHistoryMenu(
  winId: TWindowId,
  tabId: TTabId,
  direction: THistoryDirection,
  button: HTMLElement,
) {
  const { x, y, width, height } = button.getBoundingClientRect();
  abModal.openContextual(winId, 'contextual-tab-history', {
    bounds: { x, y, width, height },
    anchor: 'top-left',
    query: { tabId: tabId.toString(), direction },
  });
}

export function renderNavUrl(
  winId: TWindowId,
  renderer: Renderer,
  data: IURLTabData = {
    safe: false,
    url: '',
    loading: false,
    tabId: -1,
    canGoBack: false,
    canGoForward: false,
    hasURL: false,
    hasSplit: false,
    isInternal: false,
  },
) {
  const showSafe = data.hasURL && !data.loading && data.safe && !data.isInternal;
  const showUnsafe = data.hasURL && !data.loading && !data.safe;

  renderer.update([
    ////////////////////////////////////////////////////////////////////////////
    // Navigation butons
    h(
      'div',
      { class: 'flex items-center h-full -ml-1' },
      h(
        'div',
        { class: 'flex items-center' },
        btnIcon(BtnBack, {
          size: 5,
          padded: true,
          classNames: ['text-white'],
          disabled: !data.canGoBack,
          onClick: () => abCommands.perform(winId, 'go-back'),
          onHold: (button) => openHistoryMenu(winId, data.tabId, 'back', button),
        }),
        btnIcon(BtnForward, {
          size: 5,
          padded: true,
          classNames: ['text-white'],
          disabled: !data.canGoForward,
          onClick: () => abCommands.perform(winId, 'go-forward'),
          onHold: (button) => openHistoryMenu(winId, data.tabId, 'forward', button),
        }),
        data.loading
          ? btnIcon(BtnCancel, {
              size: 5,
              padded: true,
              classNames: ['text-white'],
              onClick: () => abCommands.perform(winId, 'stop-tab'),
            })
          : btnIcon(BtnReload, {
              size: 5,
              padded: true,
              classNames: ['text-white'],
              disabled: !data.hasURL,
              onClick: () => abCommands.perform(winId, 'reload-tab'),
            }),
      ),
    ),
    ////////////////////////////////////////////////////////////////////////////
    // Url box
    h(
      'div',
      { class: 'bg-white/10 rounded-lg flex-1 h-7.5 pl-3 mx-1 border border-white/15' },
      h(
        'div',
        { class: 'flex gap-2 items-center w-full h-full' },
        h('span', {
          class: c('loading', 'loading-spinner', 'loading-xs', !data.loading && 'hidden'),
        }),
        h('div', {
          innerHTML: SafeIcon,
          class: c(
            'w-4',
            'h-4',
            '[&>svg]:w-full',
            '[&>svg]:h-full',
            'cursor-pointer',
            'hover:bg-white/20',
            'hover:rounded',
            !showSafe && 'hidden',
          ),
          onclick: () => {
            if (data.safe) {
              abModal.open(winId, 'certificate-info');
            }
          },
        }),
        h(
          'div',
          {
            class: c(
              !data.isInternal && 'hidden',
              'text-xs',
              'bg-white/20',
              'px-1',
              'rounded-full',
              '-mx-1',
              'cursor-default',
            ),
          },
          'AwesomeB',
        ),
        h('div', {
          innerHTML: UnsafeIcon,
          class: c(
            'w-4',
            'h-4',
            '[&>svg]:w-full',
            '[&>svg]:h-full',
            'text-error',
            !showUnsafe && 'hidden',
          ),
        }),
        h('input', {
          class: 'rounded-lg text-sm pr-2 cursor-pointer w-full outline-none',
          value: data.url,
          readonly: true,
          onclick: () => {
            if (data.hasURL) {
              abModal.open(winId, 'edit-url');
            } else {
              abModal.open(winId, 'new-tab');
            }
          },
        }),
      ),
    ),
    ////////////////////////////////////////////////////////////////////////////
    // Copy url button
    btnIcon(BtnCopy, {
      size: 5,
      padded: true,
      classNames: ['text-white'],
      disabled: !data.hasURL,
      onClick: () => abCommands.perform(winId, 'copy-url'),
    }),
    ////////////////////////////////////////////////////////////////////////////
    // Split menu button (if there is split view)
    btnIcon(BtnSplit, {
      size: 5,
      padded: true,
      classNames: ['text-white', data.hasSplit ? '' : 'hidden'],
      disabled: !data.hasURL,
      onClick: () => abMenu.contextMenu(winId, 'split'),
    }),
  ]);
}

export function renderExtensions(
  winId: TWindowId,
  renderer: Renderer,
  extensions: IToolbarExtension[] = [],
) {
  renderer.update(
    extensions.map((extension) =>
      h(
        'button',
        {
          class: 'relative shrink-0 cursor-pointer',
          onclick: (e) => {
            const bounds = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const y = Math.round(bounds.y);
            const x = Math.round(bounds.x);
            abExtensions.openPopup(winId, extension.id, x, y);
          },
        },
        h('img', {
          src: extension.icon,
          class: `w-5 h-5 rounded object-cover p-0.5 border border-black/30 bg-white/80 hover:bg-white`,
        }),
        extension.badge.text
          ? h(
              'span',
              {
                class:
                  'absolute -bottom-1 -right-1 max-w-6 truncate rounded px-0.5 text-[9px] leading-3 font-semibold pointer-events-none',
                style: {
                  backgroundColor: extension.badge.color ?? '#1a73e8',
                  color: extension.badge.textColor ?? '#ffffff',
                },
              },
              extension.badge.text,
            )
          : null,
      ),
    ),
  );
}

export function renderMenuButton(winId: TWindowId, renderer: Renderer) {
  renderer.update(
    btnIcon(BtnMenu, {
      size: 5,
      padded: true,
      classNames: ['text-white'],
      onClick: () => abMenu.contextMenu(winId, 'main'),
    }),
  );
}
