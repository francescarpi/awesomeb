import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { session, type Session } from 'electron';
import { config } from '@/core';
import { BROWSER_PRELOAD, TAB_PRELOAD } from '@/paths';
import { Partitions } from './partitions';

function fakeSession() {
  return {
    registerPreloadScript: vi.fn(),
    setSpellCheckerLanguages: vi.fn(),
  } as unknown as Session;
}

describe('Partitions.sync', () => {
  let partitions: Partitions;

  beforeEach(() => {
    vi.spyOn(session, 'fromPartition').mockImplementation(() => fakeSession());
    config.set('partitions', []);
    partitions = new Partitions();
    partitions.init();
  });

  afterEach(() => {
    config.set('partitions', []);
    vi.restoreAllMocks();
  });

  test('only the internal session receives the browser preload', () => {
    partitions.sync([{ name: 'Work', color: '#ff0000' }]);

    expect(partitions.internal.ses.registerPreloadScript).toHaveBeenCalledExactlyOnceWith({
      type: 'frame',
      filePath: BROWSER_PRELOAD,
    });
    expect(partitions.isInternal(partitions.internal.ses)).toBe(true);
    for (const { ses } of partitions.all) {
      expect(partitions.isInternal(ses)).toBe(false);
      expect(ses.registerPreloadScript).not.toHaveBeenCalledWith(
        expect.objectContaining({ filePath: BROWSER_PRELOAD }),
      );
    }
  });

  test('private browsing stays in memory with only the tab preload and no extensions', () => {
    expect(partitions.private.id).toBe('private');
    expect(partitions.private.ses.registerPreloadScript).toHaveBeenCalledExactlyOnceWith({
      type: 'frame',
      filePath: TAB_PRELOAD,
    });
    expect(partitions.allForExtensions).not.toContain(partitions.private);
    expect(partitions.allForExtensions).not.toContain(partitions.internal);
  });

  test('adds new custom partitions and reports them', () => {
    const result = partitions.sync([{ name: 'Work', color: '#ff0000' }]);

    expect(result.added.map((p) => p.id)).toEqual(['persist:work']);
    expect(result.removed).toEqual([]);
    expect(partitions.get('persist:work')?.color).toBe('#ff0000');
    expect(partitions.allForExtensions.map((p) => p.id)).toEqual([
      'persist:default',
      'persist:work',
    ]);
  });

  test('removes partitions missing from the config and reports them', () => {
    partitions.sync([
      { name: 'Work', color: '#ff0000' },
      { name: 'Home', color: '#00ff00' },
    ]);

    const result = partitions.sync([{ name: 'Home', color: '#00ff00' }]);

    expect(result.added).toEqual([]);
    expect(result.removed.map((p) => p.id)).toEqual(['persist:work']);
    expect(partitions.get('persist:work')).toBeNull();
    expect(partitions.customPartitions.map((p) => p.id)).toEqual(['persist:home']);
  });

  test('updates the color of existing partitions without reporting them as added', () => {
    partitions.sync([{ name: 'Work', color: '#ff0000' }]);
    const work = partitions.get('persist:work');

    const result = partitions.sync([{ name: 'Work', color: '#0000ff' }]);

    expect(result.added).toEqual([]);
    expect(result.removed).toEqual([]);
    expect(partitions.get('persist:work')).toBe(work);
    expect(work?.color).toBe('#0000ff');
  });

  test('follows the order of the config', () => {
    partitions.sync([
      { name: 'Work', color: '#ff0000' },
      { name: 'Home', color: '#00ff00' },
    ]);

    partitions.sync([
      { name: 'Home', color: '#00ff00' },
      { name: 'Work', color: '#ff0000' },
    ]);

    expect(partitions.customPartitions.map((p) => p.id)).toEqual(['persist:home', 'persist:work']);
  });

  test('reuses the same partition when a removed profile is added again', () => {
    partitions.sync([{ name: 'Work', color: '#ff0000' }]);
    const work = partitions.get('persist:work')!;
    const registerPreloadScript = vi.mocked(work.ses.registerPreloadScript);
    const registeredCalls = registerPreloadScript.mock.calls.length;

    partitions.sync([]);
    const result = partitions.sync([{ name: 'Work', color: '#123456' }]);

    expect(result.added).toEqual([work]);
    expect(partitions.get('persist:work')).toBe(work);
    expect(work.color).toBe('#123456');
    expect(registerPreloadScript.mock.calls.length).toBe(registeredCalls);
  });

  test('ignores names that collide with a built-in partition', () => {
    const result = partitions.sync([
      { name: 'Default', color: '#ff0000' },
      { name: 'Work', color: '#00ff00' },
    ]);

    expect(result.added.map((p) => p.id)).toEqual(['persist:work']);
    expect(partitions.customPartitions.map((p) => p.id)).toEqual(['persist:work']);
    expect(partitions.get('persist:default')).toBeNull();
  });

  test('ignores duplicated names', () => {
    const result = partitions.sync([
      { name: 'Work', color: '#ff0000' },
      { name: 'work', color: '#00ff00' },
    ]);

    expect(result.added.map((p) => p.id)).toEqual(['persist:work']);
    expect(partitions.customPartitions).toHaveLength(1);
  });
});
