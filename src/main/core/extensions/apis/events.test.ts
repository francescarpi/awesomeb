import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Session } from 'electron';
import { Browser, partitions } from '@/core';
import type { IExtension } from '~/types';
import { ChromeEvents } from './events';

const ID = 'abcdefghijklmnopabcdefghijklmnop';

describe('ChromeEvents', () => {
  let browser: Browser;
  let events: ChromeEvents;
  let extension: IExtension;
  const worker = { send: vi.fn() };
  const startWorkerForScope = vi.fn();
  const ses = {
    serviceWorkers: { getAllRunning: () => ({}), startWorkerForScope },
  } as unknown as Session;

  beforeEach(() => {
    vi.clearAllMocks();
    startWorkerForScope.mockResolvedValue(worker);
    extension = {
      id: ID,
      enabled: true,
      manifest: { permissions: ['bookmarks'] },
    } as unknown as IExtension;
    browser = new Browser();
    events = new ChromeEvents(browser);
    vi.spyOn(browser.extensions, 'getExtension').mockImplementation(() => extension);
    vi.spyOn(partitions, 'allForExtensions', 'get').mockReturnValue([{ ses }] as never);
  });

  test('starts a stopped worker that listens to the event', async () => {
    events.subscribe(ID, 'bookmarks.onCreated', ses);
    events.emit('bookmarks.onCreated', { id: '1' }, { permission: 'bookmarks' });
    await vi.waitFor(() => expect(worker.send).toHaveBeenCalled());

    expect(startWorkerForScope).toHaveBeenCalledWith(`chrome-extension://${ID}/`);
    expect(worker.send).toHaveBeenCalledWith('extensions:crx-event:bookmarks.onCreated', {
      id: '1',
    });
  });

  test('retries while the worker cannot start yet', async () => {
    startWorkerForScope.mockRejectedValueOnce(new Error('Failed to start service worker.'));
    await events.emitToWorker(ses, ID, 'runtime.onStartup', {});

    expect(startWorkerForScope).toHaveBeenCalledTimes(2);
    expect(worker.send).toHaveBeenCalledTimes(1);
  });

  test('leaves a worker stopped when it does not listen to the event', () => {
    events.subscribe(ID, 'bookmarks.onRemoved', ses);
    events.emit('bookmarks.onCreated', { id: '1' });

    expect(startWorkerForScope).not.toHaveBeenCalled();
  });

  test.each([
    ['has no permission', { manifest: { permissions: [] } }],
    ['is disabled', { enabled: false }],
  ])('sends nothing to an extension that %s', (_name, changes) => {
    events.subscribe(ID, 'bookmarks.onCreated', ses);
    extension = { ...extension, ...changes } as unknown as IExtension;
    events.emit('bookmarks.onCreated', { id: '1' }, { permission: 'bookmarks' });

    expect(startWorkerForScope).not.toHaveBeenCalled();
  });

  test('forgets the listeners of an unloaded extension', () => {
    events.subscribe(ID, 'bookmarks.onCreated', ses);
    events.unsubscribeAll(ID);
    events.emit('bookmarks.onCreated', { id: '1' });

    expect(events.hasSubscribers('bookmarks.onCreated')).toBe(false);
    expect(startWorkerForScope).not.toHaveBeenCalled();
  });
});
