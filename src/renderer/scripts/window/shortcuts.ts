import { acceleratorToDisplay, isMacPlatform } from '~/utils/shortcuts';
import { Renderer, h } from '#/scripts';
import type { TWindowId } from '~/types';

export async function renderShortcuts(winId: TWindowId, renderer: Renderer) {
  try {
    const map = await abShortcuts.active(winId);

    const platform = isMacPlatform() ? 'mac' : 'win';
    const shortcuts = [map.shortcuts.newTab, map.shortcuts.performCommand].filter((shortcut) =>
      shortcut?.key?.trim(),
    );

    renderer.update(
      shortcuts.map((shortcut) => {
        const keys = acceleratorToDisplay(shortcut.key, platform);
        return h(
          'div',
          { key: `${keys} ${shortcut.label}`, class: 'flex items-center gap-3 mb-2 last:mb-0' },
          h(
            'kbd',
            {
              class:
                'min-w-9 px-1.5 py-0.5 rounded-md bg-white/15 text-xs font-medium text-center shadow-[inset_0_-1px_0_rgba(0,0,0,0.12)]',
            },
            keys,
          ),
          h('span', {}, shortcut.label),
        );
      }),
    );
  } catch (error) {
    console.error('Failed to load active shortcuts', error);
  }
}
