import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { buildDropAnimation } from './desktop-drop';

function parse(keyframe: Keyframe) {
  const m = (keyframe.transform as string).match(
    /translate\(([-\d.]+)px, ([-\d.]+)px\) rotate\(([-\d.]+)rad\) scale\(([-\d.]+), ([-\d.]+)\)/,
  );
  if (!m) throw new Error(`Unexpected transform: ${keyframe.transform}`);
  const [, x, y, angle, sx, sy] = m.map(Number);
  return { offset: keyframe.offset as number, x, y, angle, sx, sy };
}

describe('buildDropAnimation', () => {
  const size = 36;
  const from = { x: 10, y: 20 };
  const to = { x: 110, y: 20 };
  const { head, tail, duration } = buildDropAnimation(from, to, size);
  const heads = head.map(parse);
  const tails = tail.map(parse);

  test('the head starts as a circle on the source and ends as a circle on the target', () => {
    expect(heads[0]).toMatchObject({ x: 10, y: 20, angle: 0, sx: 1, sy: 1 });
    expect(heads.at(-1)).toMatchObject({ x: 110, y: 20, angle: 0, sx: 1, sy: 1 });
  });

  test('the head struggles to leave: it barely moves during the first third', () => {
    const resisting = heads.filter((f) => f.offset > 0 && f.offset <= 0.4);
    expect(resisting.length).toBeGreaterThan(0);
    for (const f of resisting) {
      expect(f.x - from.x).toBeLessThanOrEqual(size * 0.6);
      expect(f.sx).toBeGreaterThan(1);
    }
  });

  test('the tail stays on the source and shrinks away before the head arrives', () => {
    for (const f of tails) {
      expect(f).toMatchObject({ x: from.x, y: from.y });
    }
    expect(tails[0].sx).toBe(1);
    const gone = tails.find((f) => f.sx === 0)!;
    const arrived = heads.find((f) => f.x >= to.x)!;
    expect(gone.offset).toBeLessThan(arrived.offset);
  });

  test('the head is compressed while travelling', () => {
    const midway = heads.find((f) => f.x > from.x + (to.x - from.x) / 2)!;
    expect(midway.sy).toBeLessThan(0.9);
  });

  test('the head bounces slightly past the target and squashes before settling', () => {
    expect(Math.max(...heads.map((f) => f.x))).toBeGreaterThan(to.x);
    expect(Math.max(...heads.map((f) => f.x))).toBeLessThan(to.x + size / 2);
    const arrival = heads.findIndex((f) => f.x >= to.x);
    expect(Math.min(...heads.slice(arrival).map((f) => f.sx))).toBeLessThan(0.95);
  });

  test('stays quick', () => {
    expect(duration).toBeLessThanOrEqual(450);
  });

  test('aligns the deformation with the movement direction', () => {
    const vertical = buildDropAnimation({ x: 0, y: 0 }, { x: 0, y: 50 }, size).head.map(parse);
    expect(vertical[1].angle).toBeCloseTo(Math.PI / 2);
  });
});

describe('animateDesktopDrop', () => {
  let animate: ReturnType<typeof vi.fn>;
  let pendingCancels: (() => void)[];

  function mountSidebar(collapsed = false) {
    document.body.innerHTML = `
      <div id="sidebar-container" class="${collapsed ? 'collapsed' : ''}">
        <div id="sidebar-desktops-drop">
          <div data-drop="tail"></div>
          <div data-drop="head"></div>
        </div>
        ${[1, 2, 3]
          .map(
            (id) =>
              `<div data-desktop-id="${id}"><div class="desktop"><div class="desktop-bg"></div></div></div>`,
          )
          .join('')}
      </div>`;
    document.querySelectorAll<HTMLElement>('.desktop').forEach((badge, index) => {
      badge.getBoundingClientRect = () =>
        ({ left: index * 44, top: 0, width: 36, height: 36 }) as DOMRect;
    });
  }

  function backgroundOf(id: number) {
    return document.querySelector<HTMLElement>(`[data-desktop-id="${id}"] .desktop-bg`)!;
  }

  beforeEach(() => {
    vi.resetModules();
    pendingCancels = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => cb(0));
    animate = vi.fn(function () {
      const animation = {
        playState: 'running',
        onfinish: null as null | (() => void),
        oncancel: null as null | (() => void),
        cancel() {
          animation.playState = 'idle';
          pendingCancels.push(() => animation.oncancel?.());
        },
      };
      return animation;
    });
    HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate'];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('does not animate while the sidebar is collapsed', async () => {
    mountSidebar(true);
    const { animateDesktopDrop } = await import('./desktop-drop');
    animateDesktopDrop(1);
    animateDesktopDrop(2);
    expect(animate).not.toHaveBeenCalled();
    expect(backgroundOf(2).style.opacity).toBe('');
  });

  test('animates when the sidebar is expanded', async () => {
    mountSidebar();
    const { animateDesktopDrop } = await import('./desktop-drop');
    animateDesktopDrop(1);
    animateDesktopDrop(2);
    expect(animate).toHaveBeenCalledTimes(2);
    expect(backgroundOf(2).style.opacity).toBe('0');
  });

  test('a late cancel of an interrupted drop does not reveal the current target', async () => {
    mountSidebar();
    const { animateDesktopDrop } = await import('./desktop-drop');
    animateDesktopDrop(1);
    animateDesktopDrop(2);
    animateDesktopDrop(3);
    animateDesktopDrop(2);
    pendingCancels.forEach((dispatch) => dispatch());
    expect(backgroundOf(2).style.opacity).toBe('0');
    expect(backgroundOf(3).style.opacity).toBe('');
  });
});
