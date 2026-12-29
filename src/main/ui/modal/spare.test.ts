import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as electron from 'electron';
import type { BrowserWindow } from 'electron';

const created: FakeWindow[] = [];

class FakeWindow extends EventEmitter {
  destroyed = false;
  crashed = false;
  webContents = {
    loadURL: vi.fn(() => Promise.resolve()),
    isCrashed: () => this.crashed,
  };

  constructor() {
    super();
    created.push(this);
  }

  getBounds = () => ({ x: 0, y: 0, width: 1200, height: 800 });
  isDestroyed = () => this.destroyed;
  destroy = () => {
    this.destroyed = true;
  };
}

vi.mock('electron', async (original) => ({
  ...(await original<typeof electron>()),
  BrowserWindow: FakeWindow,
}));
vi.mock('@/core/automation/remote-debugging', () => ({
  isRemoteDebuggingEnabled: () => remoteDebugging,
}));
vi.mock('@/core/partitions', () => ({ partitions: { internal: { ses: {} } } }));

let remoteDebugging = false;

const { SpareModalWindow } = await import('./spare');

function setup() {
  const parent = new FakeWindow();
  created.length = 0;
  return { parent, spare: new SpareModalWindow(parent as unknown as BrowserWindow) };
}

function warmUp(parent: FakeWindow) {
  parent.emit('show');
  vi.advanceTimersByTime(1000);
  created[0].emit('ready-to-show');
}

describe('SpareModalWindow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    remoteDebugging = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('prepares an empty window once the parent is visible', () => {
    const { parent, spare } = setup();
    vi.advanceTimersByTime(5000);
    expect(created).toHaveLength(0);

    warmUp(parent);

    expect(created[0].webContents.loadURL).toHaveBeenCalledWith('about:blank');
    expect(spare.take()).toBe(created[0]);
  });

  test('gives each window only once and prepares another', () => {
    const { parent, spare } = setup();
    warmUp(parent);

    const first = spare.take();
    expect(spare.take()).toBeNull();

    vi.advanceTimersByTime(1000);
    created[1].emit('ready-to-show');
    expect(spare.take()).toBe(created[1]);
    expect(created[1]).not.toBe(first);
  });

  test('does not give a window that is not ready', () => {
    const { parent, spare } = setup();
    parent.emit('show');
    vi.advanceTimersByTime(1000);

    expect(spare.take()).toBeNull();
    expect(created[0].destroyed).toBe(true);
  });

  test('replaces a window whose renderer crashed', () => {
    const { parent, spare } = setup();
    warmUp(parent);
    created[0].crashed = true;

    expect(spare.take()).toBeNull();
    expect(created[0].destroyed).toBe(true);
  });

  test('destroys the window with its parent and prepares no more', () => {
    const { parent } = setup();
    warmUp(parent);

    parent.destroyed = true;
    parent.emit('closed');
    vi.advanceTimersByTime(5000);

    expect(created[0].destroyed).toBe(true);
    expect(created).toHaveLength(1);
  });

  test('prepares nothing while remote debugging is on', () => {
    remoteDebugging = true;
    const { parent, spare } = setup();
    parent.emit('show');
    vi.advanceTimersByTime(5000);

    expect(created).toHaveLength(0);
    expect(spare.take()).toBeNull();
  });
});
