import { describe, expect, test } from 'vitest';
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
