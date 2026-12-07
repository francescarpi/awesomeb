interface IPoint {
  x: number;
  y: number;
}

type TDropProgress = number | 'resist' | 'neck';

interface IDropPhase {
  offset: number;
  progress: TDropProgress;
  sx: number;
  sy: number;
  easing: string;
}

const DROP_DURATION = 440;
const RESIST_DISTANCE = 0.45;
const NECK_DISTANCE = 1;

const HEAD_PHASES: IDropPhase[] = [
  { offset: 0, progress: 0, sx: 1, sy: 1, easing: 'cubic-bezier(0.6, 0, 0.8, 0.4)' },
  { offset: 0.34, progress: 'resist', sx: 1.15, sy: 0.88, easing: 'ease-in-out' },
  { offset: 0.5, progress: 'neck', sx: 1.2, sy: 0.84, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' },
  { offset: 0.62, progress: 0.7, sx: 1.3, sy: 0.78, easing: 'cubic-bezier(0.2, 0, 0.4, 1)' },
  { offset: 0.76, progress: 1.05, sx: 1.04, sy: 0.96, easing: 'ease-in-out' },
  { offset: 0.88, progress: 0.99, sx: 0.88, sy: 1.12, easing: 'ease-in-out' },
  { offset: 0.95, progress: 1.005, sx: 1.03, sy: 0.97, easing: 'ease-out' },
  { offset: 1, progress: 1, sx: 1, sy: 1, easing: 'linear' },
];

const TAIL_PHASES = [
  { offset: 0, scale: 1, easing: 'ease-in' },
  { offset: 0.34, scale: 0.75, easing: 'ease-in-out' },
  { offset: 0.5, scale: 0.42, easing: 'ease-in' },
  { offset: 0.58, scale: 0, easing: 'linear' },
  { offset: 1, scale: 0, easing: 'linear' },
];

let dropElement: HTMLElement | null = null;
let dropAnimations: Animation[] = [];
let dropTargetBackground: HTMLElement | null = null;
let selectedDesktopId: number | undefined;

function dropTransform(x: number, y: number, angle: number, sx: number, sy: number) {
  return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${angle.toFixed(4)}rad) scale(${sx}, ${sy})`;
}

export function buildDropAnimation(from: IPoint, to: IPoint, size: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy) || 1;
  const angle = Math.atan2(dy, dx);
  const pixelProgress = {
    resist: Math.min(0.35, (size * RESIST_DISTANCE) / distance),
    neck: Math.min(0.55, (size * NECK_DISTANCE) / distance),
  };

  const head: Keyframe[] = HEAD_PHASES.map(({ offset, progress, sx, sy, easing }) => {
    const p = typeof progress === 'number' ? progress : pixelProgress[progress];
    return {
      offset,
      easing,
      transform: dropTransform(from.x + dx * p, from.y + dy * p, angle, sx, sy),
    };
  });

  const tail: Keyframe[] = TAIL_PHASES.map(({ offset, scale, easing }) => ({
    offset,
    easing,
    transform: dropTransform(from.x, from.y, angle, scale, scale),
  }));

  return { head, tail, duration: DROP_DURATION };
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

function originInside(drop: HTMLElement, element: HTMLElement): IPoint | null {
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const dropRect = drop.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2 - dropRect.left,
    y: rect.top + rect.height / 2 - dropRect.top,
  };
}

function currentHeadOrigin(drop: HTMLElement, headElement: HTMLElement): IPoint | null {
  if (!dropAnimations.some((animation) => animation.playState === 'running')) return null;
  return originInside(drop, headElement);
}

function stopDesktopDrop() {
  const animations = dropAnimations;
  const background = dropTargetBackground;
  dropAnimations = [];
  dropTargetBackground = null;
  if (dropElement) dropElement.style.opacity = '0';
  animations.forEach((animation) => animation.cancel());
  restoreBackground(background);
}

export function animateDesktopDrop(nextDesktopId: number | undefined) {
  const previousDesktopId = selectedDesktopId;
  selectedDesktopId = nextDesktopId;
  if (previousDesktopId === undefined || nextDesktopId === undefined) return;
  if (previousDesktopId === nextDesktopId) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (document.getElementById('sidebar-container')?.classList.contains('collapsed')) {
    stopDesktopDrop();
    return;
  }

  dropElement ??= document.getElementById('sidebar-desktops-drop');
  const drop = dropElement;
  const headElement = drop?.querySelector<HTMLElement>('[data-drop="head"]');
  const tailElement = drop?.querySelector<HTMLElement>('[data-drop="tail"]');
  const fromBadge = badgeOf(previousDesktopId);
  const toBadge = badgeOf(nextDesktopId);
  if (!drop || !headElement || !tailElement || !fromBadge || !toBadge) return;

  const center = (point: IPoint | null) =>
    point && { x: point.x - toBadge.offsetWidth / 2, y: point.y - toBadge.offsetHeight / 2 };
  const to = center(originInside(drop, toBadge));
  const from = center(currentHeadOrigin(drop, headElement) ?? originInside(drop, fromBadge));
  if (!from || !to) return;

  dropAnimations.forEach((animation) => animation.cancel());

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
  dropTargetBackground = toBackground;

  for (const element of [headElement, tailElement]) {
    element.style.width = `${toBadge.offsetWidth}px`;
    element.style.height = `${toBadge.offsetHeight}px`;
  }

  const { head, tail, duration } = buildDropAnimation(from, to, toBadge.offsetWidth);
  const headAnimation = headElement.animate(head, { duration, fill: 'forwards' });
  const tailAnimation = tailElement.animate(tail, { duration, fill: 'forwards' });
  const animations = [headAnimation, tailAnimation];
  dropAnimations = animations;
  drop.style.opacity = '0.2';

  headAnimation.onfinish = () => {
    if (dropAnimations !== animations) return;
    stopDesktopDrop();
  };
  headAnimation.oncancel = () => {
    if (toBackground !== dropTargetBackground) restoreBackground(toBackground);
  };
}
