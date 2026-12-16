import FaviconSvg from '#/icons/favicon.svg?raw';
import type { VNode, VNodeProps } from './types';
import { h } from './vdom';
import { c } from './classnames';

export const DEFAULT_FAVICON_SVG = FaviconSvg;

function markBroken(event: Event) {
  (event.currentTarget as HTMLImageElement).dataset.broken = '';
}

function unmarkBroken(event: Event) {
  delete (event.currentTarget as HTMLImageElement).dataset.broken;
}

export function favicon(
  src: string | null | undefined,
  cls: string,
  attrs: VNodeProps = {},
): VNode {
  return h(
    'span',
    { ...attrs, class: cls },
    src
      ? h(
          'img',
          {
            src,
            class: 'peer block w-full h-full data-broken:hidden',
            draggable: 'false',
            alt: '',
            onerror: markBroken,
            onload: unmarkBroken,
          },
          '',
        )
      : null,
    h(
      'span',
      {
        class: c(
          'w-full',
          'h-full',
          '[&>svg]:w-full',
          '[&>svg]:h-full',
          src ? 'hidden peer-data-broken:block' : 'block',
        ),
        innerHTML: FaviconSvg,
      },
      '',
    ),
  );
}
