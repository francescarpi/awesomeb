import { UIPageView, UIView, loadPage, type IViewBoundsOptions } from '@/ui';
import { Window, Partition, windowOpenHadler, Browser } from '@/core';
import { TWindowId } from '~/types';
import type { HandlerDetails, Size } from 'electron';
import {
  POPUP_CSS,
  POPUP_FALLBACK_DELAY,
  POPUP_FALLBACK_SIZE,
  POPUP_MAX_SIZE,
  POPUP_MIN_SIZE,
  POPUP_TOP_OFFSET,
} from './constants';
import { EXTENSION_ICON_SIZE, EXTENSION_POPUP_GAP } from '~/constants';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

export class ExtensionPopupOverlay extends UIPageView {
  constructor(winId: TWindowId) {
    super('extension-popup-overlay', {
      query: { winId: winId.toString() },
    });
  }

  refreshBounds(window: Window, _options?: IViewBoundsOptions) {
    const windowBounds = window.bounds;

    this.webContentsView.setBounds({
      x: 0,
      y: 0,
      width: windowBounds.width,
      height: windowBounds.height,
    });
  }
}

export class ExtensionPopup extends UIView {
  private measured = false;

  constructor(
    browser: Browser,
    partition: Partition,
    private readonly x: number,
    private readonly y: number,
  ) {
    super('extension-popup', {
      session: partition.ses,
      preferredSizeMode: true,
    });

    this.applySize(POPUP_MAX_SIZE.width, 1);

    this.webContents.on('did-navigate', () => {
      this.webContents.insertCSS(POPUP_CSS);
    });

    this.webContents.setWindowOpenHandler((details: HandlerDetails) => {
      return windowOpenHadler(browser, details);
    });

    this.webContents.on('did-fail-load', (_event, _errorCode, _errorDescription, validatedURL) => {
      const url = new URL(validatedURL);
      loadPage(
        this.webContents,
        'extension-popup-failed',
        url.searchParams as unknown as Record<string, string>,
      );
    });
  }

  registerPreferredSizeEvent(window: Window) {
    this.webContents.on('preferred-size-changed', (_event, size) => {
      if (size.width > 0 && size.height > 0) {
        this.reveal(window, size);
      }
    });

    this.webContents.on('did-finish-load', () => {
      setTimeout(() => {
        if (!this.measured && !this.isDestroyed) {
          this.reveal(window, POPUP_FALLBACK_SIZE);
        }
      }, POPUP_FALLBACK_DELAY);
    });
  }

  private reveal(window: Window, size: Size) {
    this.measured = true;
    const maxWidth = Math.min(POPUP_MAX_SIZE.width, this.right);
    const maxHeight = Math.min(POPUP_MAX_SIZE.height, window.bounds.height - this.top);
    this.applySize(
      clamp(Math.ceil(size.width), POPUP_MIN_SIZE, maxWidth),
      clamp(Math.ceil(size.height), POPUP_MIN_SIZE, maxHeight),
    );
    this.setBackgroundColor('#fff');
  }

  private get right(): number {
    return this.x + EXTENSION_ICON_SIZE + EXTENSION_POPUP_GAP;
  }

  private applySize(width: number, height: number) {
    this.setBounds({ x: this.right - width, y: this.y + POPUP_TOP_OFFSET, width, height });
  }

  refreshBounds(_window: Window, _options?: IViewBoundsOptions) {
    this.applySize(this.width, this.height);
  }
}
