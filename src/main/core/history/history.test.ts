import { expect, test, describe, beforeEach, afterEach } from 'vitest';
import { History } from './history';
import { userDataPath } from '@/paths';
import { flushStores } from '@/core/store';
import type { Tab } from '@/core';
import path from 'path';
import fs from 'fs';

// Helper to get the history file path (must match electron-store's naming)
function getHistoryFilePath() {
  return path.join(userDataPath(), 'history.json');
}

// Helper to clean up history file between tests
function cleanHistoryFile() {
  const filePath = getHistoryFilePath();
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

describe('History', () => {
  beforeEach(() => {
    cleanHistoryFile();
  });

  afterEach(() => {
    cleanHistoryFile();
  });

  test('constructor succeeds with valid defaults', () => {
    const history = new History();
    expect(history).toBeDefined();
  });

  test('constructor with corrupted disk falls back to defaults', () => {
    const filePath = getHistoryFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        tabs: 'not-an-object',
      }),
    );

    const history = new History();
    expect(history).toBeDefined();
    expect(history.get(999)).toBeNull();
  });

  test('get() returns null for non-existent tab', () => {
    const history = new History();
    const result = history.get(999);
    expect(result).toBeNull();
  });

  test('delete() removes tab history', () => {
    const filePath = getHistoryFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        tabs: {
          1: { index: 0, entries: [{ title: 'Example', url: 'https://example.com' }] },
        },
      }),
    );

    const history = new History();
    expect(history.get(1)).not.toBeNull();

    history.delete(1);
    expect(history.get(1)).toBeNull();
  });

  test('clear() empties all history', () => {
    const filePath = getHistoryFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        tabs: {
          1: { index: 0, entries: [{ title: 'Example', url: 'https://example.com' }] },
        },
      }),
    );

    const history = new History();
    expect(history.get(1)).not.toBeNull();

    history.clear();
    expect(history.get(1)).toBeNull();
  });

  test('_store with invalid data falls back to defaults', () => {
    const filePath = getHistoryFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        tabs: { 1: { index: 'not-a-number', entries: [] } },
      }),
    );

    const history = new History();
    expect(history).toBeDefined();
    expect(history.get(1)).toBeNull();
  });

  function tabWith(id: number, urls: string[], isPrivate = false): Tab {
    return {
      id,
      partition: { private: isPrivate },
      historyVisits: [],
      webContents: {
        navigationHistory: {
          getAllEntries: () => urls.map((url) => ({ url, title: url })),
          getActiveIndex: () => urls.length - 1,
        },
      },
    } as unknown as Tab;
  }

  test('save() is readable at once and reaches the disk on flush', () => {
    const history = new History();
    history.save(tabWith(1, ['https://a.com/', 'https://b.com/']));
    history.save(tabWith(2, ['https://c.com/']));

    expect(history.get(1)?.index).toBe(1);
    expect(history.get(1)?.entries.map(({ url }) => url)).toEqual([
      'https://a.com/',
      'https://b.com/',
    ]);

    flushStores();

    const reopened = new History();
    expect(reopened.get(1)?.entries).toHaveLength(2);
    expect(reopened.get(2)?.entries).toHaveLength(1);
  });

  test('delete() keeps the history of the other tabs', () => {
    const history = new History();
    history.save(tabWith(1, ['https://a.com/']));
    history.save(tabWith(2, ['https://b.com/']));

    history.delete(1);
    flushStores();

    const reopened = new History();
    expect(reopened.get(1)).toBeNull();
    expect(reopened.get(2)).not.toBeNull();
  });

  test('save() ignores private tabs', () => {
    const history = new History();
    history.save(tabWith(1, ['https://a.com/'], true));
    expect(history.get(1)).toBeNull();
  });
});
