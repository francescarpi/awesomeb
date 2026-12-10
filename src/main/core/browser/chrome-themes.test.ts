import { expect, test, describe, beforeEach, afterEach, vi } from 'vitest';
import { Browser, partitions, setChromeThemesProvider, getTheme, defaultTheme } from '@/core';
import type { IChromeTheme } from '~/types';

const springFlowers: IChromeTheme = {
  extensionId: 'abc',
  name: 'Spring Flowers',
  frameColor: 'rgb(66, 116, 201)',
  shadeColor: 'rgb(64, 64, 64)',
  backgroundImage: 'awesomeb://chrome-theme/abc/bg.png?v=1',
  backgroundPosition: 'center bottom',
};

describe('Chrome themes on desktops', () => {
  let browser: Browser;
  let available: IChromeTheme[];

  beforeEach(() => {
    browser = new Browser();
    partitions.init();
    available = [springFlowers];
    setChromeThemesProvider(() => available);
  });

  afterEach(() => {
    setChromeThemesProvider(() => []);
  });

  function setup() {
    const window = browser.createWindow(1);
    window.createDefaultDesktops();
    const [first, second] = window.desktops;
    first.setTheme(getTheme('chrome:abc'));
    return { window, first, second };
  }

  test('each desktop keeps its own theme', () => {
    const { first, second } = setup();

    expect(browser.renderer.theme(first).chrome).toEqual(springFlowers);
    expect(browser.renderer.theme(second).chrome).toBeNull();
  });

  test('a desktop falls back to the default theme when its Chrome theme goes away', () => {
    const { first } = setup();

    available = [];
    browser.eventsChannel.emit('extensions:enabled-changed');

    expect(first.theme.name).toBe(defaultTheme.name);
    expect(first.theme.chrome).toBeNull();
  });

  test('a desktop picks up the new data of an updated Chrome theme', () => {
    const { first } = setup();

    available = [{ ...springFlowers, backgroundImage: 'awesomeb://chrome-theme/abc/bg.png?v=2' }];
    browser.eventsChannel.emit('extensions:enabled-changed');

    expect(first.theme.chrome?.backgroundImage).toBe('awesomeb://chrome-theme/abc/bg.png?v=2');
  });

  test('changing the theme of a background desktop does not repaint the window', () => {
    const { window, second } = setup();
    const refresh = vi.spyOn(browser.toRenderer, 'refreshThemes');
    expect(window.selectedDesktop).not.toBe(second);

    second.setTheme(getTheme('chrome:abc'));

    expect(refresh).not.toHaveBeenCalled();
  });
});
