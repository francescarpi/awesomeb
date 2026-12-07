import { describe, expect, test } from 'vitest';
import { buildDropKeyframes } from './desktop-drop';

function parse(transform: string) {
  const m = transform.match(
    /translate\(([-\d.]+)px, ([-\d.]+)px\) rotate\(([-\d.]+)rad\) scale\(([-\d.]+), ([-\d.]+)\)/,
  );
  if (!m) throw new Error(`Unexpected transform: ${transform}`);
  const [, x, y, angle, sx, sy] = m.map(Number);
  return { x, y, angle, sx, sy };
}

describe('buildDropKeyframes', () => {
  const from = { x: 10, y: 20 };
  const to = { x: 110, y: 20 };
  const frames = buildDropKeyframes(from, to).map((f) => parse(f.transform as string));

  test('starts as a circle on the source desktop and ends as a circle on the target', () => {
    expect(frames[0]).toEqual({ x: 10, y: 20, angle: 0, sx: 1, sy: 1 });
    expect(frames.at(-1)).toEqual({ x: 110, y: 20, angle: 0, sx: 1, sy: 1 });
  });

  test('stretches towards the target while barely leaving the source (resistance)', () => {
    const resist = frames[1];
    expect(resist.x - from.x).toBeLessThan((to.x - from.x) * 0.2);
    expect(resist.sx).toBeGreaterThan(1);
    expect(resist.sy).toBeLessThan(1);
  });

  test('is compressed while travelling', () => {
    const travel = frames[2];
    expect(travel.x).toBeGreaterThan(from.x + (to.x - from.x) / 2);
    expect(travel.sy).toBeLessThan(1);
  });

  test('aligns the deformation with the movement direction', () => {
    const vertical = buildDropKeyframes({ x: 0, y: 0 }, { x: 0, y: 50 }).map((f) =>
      parse(f.transform as string),
    );
    expect(vertical[1].angle).toBeCloseTo(Math.PI / 2);
  });
});
