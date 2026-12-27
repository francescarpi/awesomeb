import type { IBookmark } from '~/types';
import type { VNodeProps } from '../vdom';
import type { IBookmarkDrop } from './move-bookmark';

type TPosition = IBookmarkDrop['position'];

const DRAGGED_CLASS = 'opacity-40';
const POSITION_CLASSES: Record<TPosition, string[]> = {
  into: ['outline-2', '-outline-offset-2', 'outline-primary', 'bg-primary/15'],
  before: ['shadow-[inset_0_3px_0_var(--color-primary)]'],
  after: ['shadow-[inset_0_-3px_0_var(--color-primary)]'],
};

export function dropPositions(ratio: number, allowed: TPosition[]): TPosition[] {
  const edge = allowed.includes('into') ? 0.3 : 0.5;
  const nearest: TPosition = ratio < edge ? 'before' : ratio >= 1 - edge ? 'after' : 'into';
  return [nearest, 'into' as const].filter(
    (position, index, positions) =>
      allowed.includes(position) && positions.indexOf(position) === index,
  );
}

export function bookmarkDrag(options: {
  canDrop: (bookmark: IBookmark, drop: IBookmarkDrop) => boolean;
  onDrop: (bookmark: IBookmark, drop: IBookmarkDrop) => void;
}): {
  source: (bookmark: IBookmark) => VNodeProps;
  target: (id: string, allowed: TPosition[]) => VNodeProps;
} {
  let dragged: IBookmark | null = null;

  const highlight = (event: Event, active: TPosition | null) => {
    const { classList } = event.currentTarget as HTMLElement;
    for (const [position, classes] of Object.entries(POSITION_CLASSES)) {
      classes.forEach((name) => classList.toggle(name, position === active));
    }
  };

  const findDrop = (event: Event, id: string, allowed: TPosition[]): IBookmarkDrop | null => {
    const bookmark = dragged;
    if (!bookmark) return null;
    const { top, height } = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const ratio = ((event as DragEvent).clientY - top) / height;
    const drops = dropPositions(ratio, allowed).map((position) => ({ position, id }));
    return drops.find((drop) => options.canDrop(bookmark, drop)) ?? null;
  };

  return {
    source: (bookmark) => ({
      draggable: 'true',
      ondragstart: (event) => {
        const { dataTransfer, currentTarget } = event as DragEvent;
        dragged = bookmark;
        dataTransfer?.setData('application/x-awesomeb-bookmark', bookmark.id);
        if (dataTransfer) dataTransfer.effectAllowed = 'move';
        (currentTarget as HTMLElement).classList.add(DRAGGED_CLASS);
      },
      ondragend: (event) => {
        dragged = null;
        (event.currentTarget as HTMLElement).classList.remove(DRAGGED_CLASS);
      },
    }),
    target: (id, allowed) => ({
      ondragover: (event) => {
        const drop = findDrop(event, id, allowed);
        highlight(event, drop?.position ?? null);
        if (drop) event.preventDefault();
      },
      ondragleave: (event) => {
        const { currentTarget, relatedTarget } = event as DragEvent;
        if (!(currentTarget as HTMLElement).contains(relatedTarget as Node | null)) {
          highlight(event, null);
        }
      },
      ondrop: (event) => {
        event.preventDefault();
        const drop = findDrop(event, id, allowed);
        highlight(event, null);
        if (dragged && drop) options.onDrop(dragged, drop);
        dragged = null;
      },
    }),
  };
}
