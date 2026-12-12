import type { VNode, VNodeChild } from './types';
import { h } from './vdom';

export const MODAL_TITLE_CLASS = 'text-base font-semibold mb-6';

export function modalTitle(...children: VNodeChild[]): VNode {
  return h('h1', { class: MODAL_TITLE_CLASS }, ...children);
}

export function modalFooter(...children: VNodeChild[]): VNode {
  return h(
    'div',
    { class: 'flex justify-end items-center gap-2 mt-8 pt-6 border-t border-base-content/10' },
    ...children,
  );
}
