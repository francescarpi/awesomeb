interface IPoint {
  x: number;
  y: number;
}

const DROP_DURATION = 400;

const DROP_PHASES = [
  { offset: 0, progress: 0, sx: 1, sy: 1, easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)' },
  { offset: 0.28, progress: 0.12, sx: 1.32, sy: 0.84, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' },
  { offset: 0.68, progress: 0.9, sx: 1.28, sy: 0.78, easing: 'ease-out' },
  { offset: 0.84, progress: 1, sx: 0.88, sy: 1.1, easing: 'ease-in-out' },
  { offset: 1, progress: 1, sx: 1, sy: 1, easing: 'linear' },
];

let dropElement: HTMLElement | null = null;
let dropAnimation: Animation | null = null;
let selectedDesktopId: number | undefined;

export function buildDropKeyframes(from: IPoint, to: IPoint): Keyframe[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const angle = Math.atan2(dy, dx);
  return DROP_PHASES.map(({ offset, progress, sx, sy, easing }) => ({
    offset,
    easing,
    transform: `translate(${from.x + dx * progress}px, ${from.y + dy * progress}px) rotate(${angle}rad) scale(${sx}, ${sy})`,
  }));
}

function badgeOf(desktopId: number) {
  return document.querySelector<HTMLElement>(`[data-desktop-id="${desktopId}"] .desktop`);
}

function backgroundOf(badge: HTMLElement | null) {
  return badge?.querySelector<HTMLElement>('.desktop-bg') ?? null;
}

function restoreBackground(background: HTMLElement | null) {
  if (!background) return;
  background.style.transition = 'none';
  background.style.removeProperty('opacity');
  requestAnimationFrame(() => background.style.removeProperty('transition'));
}

function originInside(drop: HTMLElement, badge: HTMLElement): IPoint | null {
  const rect = badge.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const parentRect = (drop.offsetParent ?? drop.parentElement)!.getBoundingClientRect();
  return { x: rect.left - parentRect.left, y: rect.top - parentRect.top };
}

function currentDropOrigin(drop: HTMLElement): IPoint | null {
  if (!dropAnimation || dropAnimation.playState !== 'running') return null;
  const rect = drop.getBoundingClientRect();
  const parentRect = (drop.offsetParent ?? drop.parentElement)!.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2 - parentRect.left - drop.offsetWidth / 2,
    y: rect.top + rect.height / 2 - parentRect.top - drop.offsetHeight / 2,
  };
}

export function animateDesktopDrop(nextDesktopId: number | undefined) {
  const previousDesktopId = selectedDesktopId;
  selectedDesktopId = nextDesktopId;
  if (previousDesktopId === undefined || nextDesktopId === undefined) return;
  if (previousDesktopId === nextDesktopId) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  dropElement ??= document.getElementById('sidebar-desktops-drop');
  const drop = dropElement;
  const fromBadge = badgeOf(previousDesktopId);
  const toBadge = badgeOf(nextDesktopId);
  if (!drop || !fromBadge || !toBadge) return;

  const to = originInside(drop, toBadge);
  const from = currentDropOrigin(drop) ?? originInside(drop, fromBadge);
  if (!from || !to) return;

  dropAnimation?.cancel();

  const fromBackground = backgroundOf(fromBadge);
  const toBackground = backgroundOf(toBadge);
  if (fromBackground) {
    fromBackground.style.transition = 'none';
    requestAnimationFrame(() => fromBackground.style.removeProperty('transition'));
  }
  if (toBackground) {
    toBackground.style.transition = 'none';
    toBackground.style.opacity = '0';
  }

  drop.style.width = `${toBadge.offsetWidth}px`;
  drop.style.height = `${toBadge.offsetHeight}px`;

  const animation = drop.animate(buildDropKeyframes(from, to), {
    duration: DROP_DURATION,
    fill: 'forwards',
  });
  dropAnimation = animation;
  drop.style.opacity = '1';

  const finish = () => {
    if (dropAnimation !== animation) return;
    dropAnimation = null;
    drop.style.opacity = '0';
    animation.cancel();
    restoreBackground(toBackground);
  };
  animation.onfinish = finish;
  animation.oncancel = () => restoreBackground(toBackground);
}
