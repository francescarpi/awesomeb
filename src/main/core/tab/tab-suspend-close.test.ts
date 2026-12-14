import { expect, test, describe, beforeEach, afterEach, vi } from 'vitest';
import { Browser, partitions } from '@/core';
import { isRemoteDebuggingEnabled } from '@/core/automation';

vi.mock('@/core/automation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/automation')>();
  return { ...actual, isRemoteDebuggingEnabled: vi.fn(() => false) };
});

describe('Tab suspend and close cleanup', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    browser.createWindow(1, { withDesktops: true });
    vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function openTab() {
    const result = await browser.openURL('http://example.com');
    return result!;
  }

  test('suspending a loading tab stops and closes its webContents', async () => {
    const { window, tab } = await openTab();
    tab.setLoading(true);
    const stop = vi.spyOn(tab.webContents, 'stop');
    const close = vi.spyOn(tab.webContents, 'close');

    await window.suspendTab(tab.id);

    expect(stop).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    expect(tab.loading).toBe(false);
    expect(tab.suspended).toBe(true);
    expect(tab.eventsRegistered).toBe(false);
  });

  test('with remote debugging, suspending stops the load but keeps the webContents and its listeners', async () => {
    vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(true);
    const { window, tab } = await openTab();
    const stop = vi.spyOn(tab.webContents, 'stop');
    const close = vi.spyOn(tab.webContents, 'close');

    await window.suspendTab(tab.id);

    expect(stop).toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(tab.eventsRegistered).toBe(true);
  });

  test('with remote debugging, suspending mutes the tab and resuming unmutes it', async () => {
    vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(true);
    const { window, tab } = await openTab();
    vi.spyOn(tab.webContents, 'isAudioMuted').mockReturnValue(false);
    const setAudioMuted = vi.spyOn(tab.webContents, 'setAudioMuted');

    await window.suspendTab(tab.id);
    expect(setAudioMuted).toHaveBeenLastCalledWith(true);

    tab.resume();
    expect(setAudioMuted).toHaveBeenLastCalledWith(false);
    expect(setAudioMuted).toHaveBeenCalledTimes(2);
  });

  test('with remote debugging, a tab muted by the user stays muted after resuming', async () => {
    vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(true);
    const { window, tab } = await openTab();
    vi.spyOn(tab.webContents, 'isAudioMuted').mockReturnValue(true);
    const setAudioMuted = vi.spyOn(tab.webContents, 'setAudioMuted');

    await window.suspendTab(tab.id);
    tab.resume();

    expect(setAudioMuted).not.toHaveBeenCalled();
  });

  test('with remote debugging, resuming a tab whose load was interrupted reloads it instead of restoring history', async () => {
    vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(true);
    const { window, tab } = await openTab();
    vi.spyOn(tab.webContents.navigationHistory, 'getAllEntries').mockReturnValue([
      { url: 'http://example.com', title: '' },
    ]);
    const reload = vi.spyOn(tab.webContents, 'reload');
    const restore = vi.spyOn(tab.webContents.navigationHistory, 'restore');
    tab.setLoading(true);

    await window.suspendTab(tab.id);
    tab.resume();
    await tab.loadHistoryOrURL();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(restore).not.toHaveBeenCalled();
  });

  test('with remote debugging, resuming a fully loaded tab neither reloads nor restores history', async () => {
    vi.mocked(isRemoteDebuggingEnabled).mockReturnValue(true);
    const { window, tab } = await openTab();
    vi.spyOn(tab.webContents.navigationHistory, 'getAllEntries').mockReturnValue([
      { url: 'http://example.com', title: '' },
    ]);
    const reload = vi.spyOn(tab.webContents, 'reload');
    const restore = vi.spyOn(tab.webContents.navigationHistory, 'restore');
    tab.setLoading(false);

    await window.suspendTab(tab.id);
    tab.resume();
    await tab.loadHistoryOrURL();

    expect(reload).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
  });

  test('without remote debugging, suspending does not touch the audio', async () => {
    const { window, tab } = await openTab();
    const setAudioMuted = vi.spyOn(tab.webContents, 'setAudioMuted');

    await window.suspendTab(tab.id);
    tab.resume();

    expect(setAudioMuted).not.toHaveBeenCalled();
  });

  test('suspending rejects a pending certificate error and clears it', async () => {
    const { window, tab } = await openTab();
    const callback = vi.fn();
    tab.setCertificateError('https://example.com', 'ERR_CERT', callback);

    await window.suspendTab(tab.id);

    expect(callback).toHaveBeenCalledWith(false);
    expect(tab.certificateError).toBeNull();
    expect(tab.safe).toBe(true);
  });

  test('suspending cancels pending auth, certificate and permission requests', async () => {
    const { window, tab } = await openTab();
    const authCallback = vi.fn();
    const certCallback = vi.fn();
    const permissionCallback = vi.fn();
    tab.setBasicAuthCallback(authCallback);
    tab.setClientCertificates([[], certCallback]);
    tab.addPermissionRequest(['storage', 'example.com', 'http://example.com', permissionCallback]);

    await window.suspendTab(tab.id);

    expect(authCallback).toHaveBeenCalled();
    expect(certCallback).toHaveBeenCalled();
    expect(permissionCallback).toHaveBeenCalledWith(false);
    expect(tab.basicAuthCallback).toBeNull();
    expect(tab.clientCertificates).toBeNull();
    expect(tab.requestPermission).toBeNull();
  });

  test('suspending closes an open tab preview', async () => {
    const { window, tab } = await openTab();
    browser.openTabPreview(window, tab, 'http://example.org');
    const previewTab = tab.tabPreview!.tab;

    await window.suspendTab(tab.id);

    expect(tab.tabPreview).toBeNull();
    expect(window.hasView(previewTab.viewId)).toBe(false);
  });

  test('closing a tab clears find in page, certificate error and loading state', async () => {
    const { tab } = await openTab();
    const callback = vi.fn();
    tab.setLoading(true);
    tab.startFindInPage();
    tab.setCertificateError('https://example.com', 'ERR_CERT', callback);

    await browser.closeTab(tab.id);

    expect(tab.isClosed).toBe(true);
    expect(tab.findInPage).toBeNull();
    expect(tab.certificateError).toBeNull();
    expect(callback).toHaveBeenCalledWith(false);
    expect(tab.loading).toBe(false);
  });

  test('closing a tab removes its webContents from the index', async () => {
    const { tab } = await openTab();
    const removeIndex = vi.spyOn(browser, 'removeWebContentsIndex');

    await browser.closeTab(tab.id);

    expect(removeIndex).toHaveBeenCalledWith(tab.webContentsId);
  });

  test('closing a tab closes its open tab preview', async () => {
    const { window, tab } = await openTab();
    browser.openTabPreview(window, tab, 'http://example.org');
    const previewTab = tab.tabPreview!.tab;

    await browser.closeTab(tab.id);

    expect(tab.tabPreview).toBeNull();
    expect(window.hasView(previewTab.viewId)).toBe(false);
  });

  test('closing a private tab with a preview closes the preview', async () => {
    const result = await browser.openURL('http://example.com', {
      partitionId: partitions.private.id,
    });
    const { window, tab } = result!;
    browser.openTabPreview(window, tab, 'http://example.org');
    const previewTab = tab.tabPreview!.tab;

    await browser.closeTab(tab.id);

    expect(tab.tabPreview).toBeNull();
    expect(window.hasView(previewTab.viewId)).toBe(false);
  });
});
