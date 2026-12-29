import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CachedStore, flushStores } from './cached-store';

type IData = {
  items: Record<string, { name: string }>;
  count: number;
};

const defaults: IData = { items: {}, count: 0 };

let cwd: string;
const file = () => path.join(cwd, 'data.json');
const onDisk = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as IData;
const temporaryFiles = () => fs.readdirSync(cwd).filter((name) => name.endsWith('.tmp'));
const create = (writeDelay?: number) =>
  new CachedStore<IData>({ name: 'data', cwd, defaults, writeDelay });

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cached-store-'));
});

afterEach(() => {
  flushStores();
  vi.restoreAllMocks();
  fs.rmSync(cwd, { recursive: true, force: true });
});

describe('CachedStore', () => {
  test('reads the file once while it does not change', () => {
    const store = create();
    store.set('items.a', { name: 'A' });
    store.get('items.a');
    const read = vi.spyOn(fs, 'readFileSync');

    for (let i = 0; i < 20; i++) {
      expect(store.get('items.a')).toEqual({ name: 'A' });
    }

    expect(read).not.toHaveBeenCalled();
  });

  test('writes immediately without a write delay', () => {
    const store = create();
    store.set('count', 3);
    expect(onDisk().count).toBe(3);
    expect(store.get('count')).toBe(3);
  });

  test('sees changes made to the file by someone else', () => {
    const store = create();
    expect(store.get('count')).toBe(0);

    fs.writeFileSync(file(), JSON.stringify({ items: {}, count: 42 }));

    expect(store.get('count')).toBe(42);
  });

  test('answers missing keys like electron-store', () => {
    const store = create();
    expect(store.get('items.missing')).toBeUndefined();
    expect(store.get('items.missing.name' as 'items.missing', { name: 'x' })).toEqual({
      name: 'x',
    });
    expect(store.get('items.constructor' as 'items.a')).toBeUndefined();
  });

  test('keeps the previous snapshot intact when a nested key is set', () => {
    const store = create(1000);
    store.set('items.a', { name: 'A' });
    const before = store.get('items');

    store.set('items.b', { name: 'B' });

    expect(before).toEqual({ a: { name: 'A' } });
    expect(store.get('items')).toEqual({ a: { name: 'A' }, b: { name: 'B' } });
  });
});

describe('CachedStore with a write delay', () => {
  test('answers with the new value before it reaches the disk', () => {
    const store = create(1000);
    store.set('count', 7);

    expect(store.get('count')).toBe(7);
    expect(onDisk().count).toBe(0);
  });

  test('groups the writes and saves them in the background', async () => {
    const store = create(10);
    const rename = vi.spyOn(fs, 'renameSync');
    for (let i = 1; i <= 50; i++) store.set('count', i);

    await vi.waitFor(() => expect(onDisk().count).toBe(50));

    expect(rename).toHaveBeenCalledTimes(1);
    expect(temporaryFiles()).toEqual([]);
    expect(store.get('count')).toBe(50);
  });

  test('flushStores writes what is pending', () => {
    const store = create(60_000);
    store.set('items.a', { name: 'A' });
    store.store = { ...store.store, count: 9 };

    flushStores();

    expect(onDisk()).toEqual({ items: { a: { name: 'A' } }, count: 9 });
  });

  test('a flush during a background write is not overwritten by older data', async () => {
    const store = create(1);
    const open = fs.promises.open.bind(fs.promises);
    let release = () => {};
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const opened = vi.spyOn(fs.promises, 'open').mockImplementation(async (...args) => {
      await blocked;
      return open(...args);
    });

    store.set('count', 1);
    await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    store.set('count', 2);
    store.flush();
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onDisk().count).toBe(2);
    expect(store.get('count')).toBe(2);
    expect(temporaryFiles()).toEqual([]);
  });

  test('falls back to a direct write when the background one fails', async () => {
    const store = create(1);
    vi.spyOn(fs.promises, 'open').mockRejectedValue(new Error('EPERM'));

    store.set('count', 5);

    await vi.waitFor(() => expect(onDisk().count).toBe(5));
  });

  test('a deletion keeps the changes that were pending', () => {
    const store = create(60_000);
    store.set('items.a', { name: 'A' });
    store.set('items.b', { name: 'B' });
    store.delete('items.a' as 'items');

    expect(store.get('items')).toEqual({ b: { name: 'B' } });
    expect(onDisk().items).toEqual({ b: { name: 'B' } });
  });
});
