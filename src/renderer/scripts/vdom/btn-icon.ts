import type { VNode } from './types';
import { h } from './vdom';
import { c } from './classnames';
import { cancelHold, consumeHold, startHold } from './hold';

export function btnIcon(
  icon: string,
  props?: {
    onClick?: (e: Event) => void;
    onHold?: (el: HTMLElement) => void;
    classNames?: string[];
    doubleConfirmation?: boolean;
    size?: number;
    id?: string;
    dataAction?: string;
    disabled?: boolean;
    key?: string;
    padded?: boolean;
  },
): VNode {
  const {
    onClick,
    onHold,
    classNames,
    doubleConfirmation,
    size = 5.5,
    dataAction,
    disabled = false,
    key,
    padded = false,
  } = props || {};
  let numClicks = 0;
  let timeout: ReturnType<typeof setTimeout> | null = null;

  const buttonClass = c(
    'text-base-content',
    'transition-colors',
    'duration-300',
    padded ? 'box-content p-1 rounded-md' : 'rounded',
    'flex',
    'items-center',
    'justify-center',
    '[&>svg]:w-full',
    '[&>svg]:h-full',
    `w-${size}`,
    `h-${size}`,
    disabled
      ? 'opacity-40'
      : c(padded ? 'hover:bg-white/15' : 'hover:bg-white/30', 'cursor-pointer'),
    ...(classNames || []),
  );

  // Delegation mode: single-confirm call sites (TabContainers Close/Minus)
  // supply a stable module-level handler that reads data-tab-id / data-action
  // at event time. Skip the per-call wrapper closure entirely so the VDOM sees
  // the SAME onClick ref across rebuilds — zero listener churn.
  if (dataAction && !doubleConfirmation) {
    return h(
      'div',
      {
        class: buttonClass,
        style: 'app-region: no-drag',
        id: props?.id,
        'data-action': dataAction,
        innerHTML: icon,
        onClick,
        key,
      },
      '',
    );
  }

  return h(
    'div',
    {
      class: buttonClass,
      style: 'app-region: no-drag',
      id: props?.id,
      innerHTML: icon,
      disabled: props?.disabled || false,
      key,
      ...(onHold && {
        onPointerdown: (e: Event) => {
          const target = e.currentTarget as HTMLElement;
          if (!disabled && (e as PointerEvent).button === 0) {
            startHold(() => onHold(target));
          }
        },
        onPointerup: cancelHold,
        onPointerleave: cancelHold,
        onPointercancel: cancelHold,
      }),
      onClick: (e: Event) => {
        e.stopPropagation();
        if (disabled || (onHold && consumeHold())) {
          return;
        }

        if (doubleConfirmation) {
          if (numClicks === 0) {
            (e.target as SVGElement).classList.add('text-error');
            numClicks += 1;
            timeout = setTimeout(() => {
              numClicks = 0;
              timeout = null;
              (e.target as SVGElement).classList.remove('text-error');
            }, 3000);
          } else if (onClick) {
            if (timeout) clearTimeout(timeout);
            onClick(e);
          }
        } else if (onClick) {
          onClick(e);
        }
      },
    },
    '',
  );
}
