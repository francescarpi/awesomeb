import type { ISplitDivider, TSplitDividerId, TWindowId } from '~/types';
import { initResizeHandle } from './resize-handle';

const DIVIDER_IDS: TSplitDividerId[] = ['primary', 'secondary'];

const dividers = new Map<TSplitDividerId, ISplitDivider>();

function resizerElement(id: TSplitDividerId): HTMLElement | null {
  return document.getElementById(`split-resizer-${id}`);
}

function axisPosition(event: PointerEvent, divider: ISplitDivider): number {
  return divider.orientation === 'vertical' ? event.clientX : event.clientY;
}

function dividerCenter(divider: ISplitDivider): number {
  const { x, y, width, height } = divider.bounds;
  return divider.orientation === 'vertical' ? x + width / 2 : y + height / 2;
}

export function updateSplitResizers(splitDividers: ISplitDivider[]) {
  dividers.clear();
  for (const divider of splitDividers) {
    dividers.set(divider.id, divider);
  }

  for (const id of DIVIDER_IDS) {
    const resizer = resizerElement(id);
    if (!resizer) {
      continue;
    }

    const divider = dividers.get(id);
    if (!divider) {
      resizer.classList.add('hidden');
      continue;
    }

    resizer.dataset.orientation = divider.orientation;
    resizer.style.left = `${divider.bounds.x}px`;
    resizer.style.top = `${divider.bounds.y}px`;
    resizer.style.width = `${divider.bounds.width}px`;
    resizer.style.height = `${divider.bounds.height}px`;
    resizer.classList.remove('hidden');
  }
}

export function initSplitResizers(winId: TWindowId) {
  for (const id of DIVIDER_IDS) {
    const resizer = resizerElement(id);
    if (!resizer) {
      continue;
    }

    let grabOffset = 0;

    initResizeHandle(resizer, {
      resizingClass: () =>
        dividers.get(id)?.orientation === 'horizontal'
          ? 'split-resizing-row'
          : 'split-resizing-col',
      begin: (event) => {
        const divider = dividers.get(id);
        if (!divider) {
          return false;
        }
        grabOffset = axisPosition(event, divider) - dividerCenter(divider);
        return true;
      },
      value: (event) => {
        const divider = dividers.get(id);
        if (!divider || divider.length <= 0) {
          return null;
        }
        const center = axisPosition(event, divider) - grabOffset;
        return ((center - divider.start) / divider.length) * 100;
      },
      apply: (size) => abWindow.resizeSplit(winId, id, size),
      reset: () => abWindow.resetSplitSize(winId, id),
    });
  }
}
