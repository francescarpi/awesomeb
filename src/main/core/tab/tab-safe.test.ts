import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Browser, partitions } from '@/core';

describe('Tab security state', () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    browser.createWindow(1, { withDesktops: true });
  });

  test('is not safe on plain http pages', async () => {
    const { tab } = (await browser.openURL('http://example.com'))!;
    expect(tab.safe).toBe(false);
  });

  test('stays unsafe after the user accepts an invalid certificate', async () => {
    const data = (await browser.openURL('https://bad.example.com'))!;
    const { tab } = data;
    expect(tab.safe).toBe(true);

    const callback = vi.fn();
    tab.setCertificateError('https://bad.example.com/', 'ERR_CERT', callback);
    tab.trustCertificateError();

    expect(callback).toHaveBeenCalledWith(true);
    expect(tab.certificateError).toBeNull();
    expect(tab.safe).toBe(false);
    expect(browser.renderer.urlBarData(data).safe).toBe(false);

    tab.setUrl('https://good.example.com/');
    expect(tab.safe).toBe(true);
  });
});
