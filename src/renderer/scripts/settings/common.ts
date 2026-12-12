import { h, type VNode, pageSection, card, stickyBar } from '#/scripts';

export function box(title: string, desc: string, ...content: VNode[]): VNode {
  return pageSection({ title, desc }, card({ class: 'p-4 text-sm' }, ...content));
}

export function saveBar(label: string, onSave: () => void): VNode {
  return stickyBar(h('button', { class: 'btn btn-sm btn-primary', onclick: onSave }, label));
}

export function inputColorPicker(color: string): VNode {
  return h(
    'div',
    { class: 'color-picker' },
    h(
      'input',
      {
        'data-function': 'color-picker',
        'data-format': 'hex',
        class: 'w-full rounded px-4 text-center h-[30px]',
        value: color,
      },
      '',
    ),
  );
}
