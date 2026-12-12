import type { VNode, VNodeChild } from './types';
import { h } from './vdom';
import { c } from './classnames';

export function pageSection(
  props: { title: string; desc?: string; actions?: VNodeChild },
  ...content: VNodeChild[]
): VNode {
  return h(
    'section',
    { class: 'flex flex-col gap-3 w-full' },
    h(
      'div',
      { class: 'flex flex-wrap items-end gap-4' },
      h(
        'div',
        { class: 'flex-1 min-w-48' },
        h('h2', { class: 'text-[15px] font-semibold' }, props.title),
        props.desc
          ? h('p', { class: 'mt-1 text-[13px] text-base-content/60', innerHTML: props.desc }, '')
          : null,
      ),
      props.actions ?? null,
    ),
    ...content,
  );
}

export function card(
  props: { class?: string; key?: string } | null,
  ...children: VNodeChild[]
): VNode {
  return h(
    'div',
    {
      key: props?.key,
      class: c('bg-base-200 border border-base-content/10 rounded-xl', props?.class),
    },
    ...children,
  );
}

export function cardRow(props: { class?: string } | null, ...children: VNodeChild[]): VNode {
  return h(
    'div',
    {
      class: c(
        'flex flex-wrap items-center gap-4 px-4 py-3 border-b border-base-content/10 last:border-b-0',
        props?.class,
      ),
    },
    ...children,
  );
}

export function emptyState(props: { icon?: string; title: string; desc?: string }): VNode {
  return h(
    'div',
    {
      class:
        'flex flex-col items-center gap-2 text-center px-6 py-12 border border-dashed border-base-content/20 rounded-xl',
    },
    props.icon
      ? h('div', {
          class: 'w-7 h-7 text-base-content/50 [&>svg]:w-full [&>svg]:h-full',
          innerHTML: props.icon,
        })
      : null,
    h('span', { class: 'text-sm font-semibold' }, props.title),
    props.desc ? h('span', { class: 'text-[13px] text-base-content/60' }, props.desc) : null,
  );
}

export function stickyBar(...children: VNodeChild[]): VNode {
  return h(
    'div',
    { class: 'sticky bottom-0 mt-auto pt-4 pb-2 z-10' },
    h(
      'div',
      {
        class:
          'flex flex-wrap items-center justify-end gap-3 px-3 py-2.5 rounded-xl bg-base-300 border border-base-content/10 shadow-lg',
      },
      ...children,
    ),
  );
}
