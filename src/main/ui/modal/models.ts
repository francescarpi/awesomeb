import type { BrowserWindow } from 'electron';
import { UIWindow } from '../window';
import { IContextualModalParams, TPage } from '~/types';
import { loadPage, openDevTools } from '../helpers';
import { IProps } from './types';
import { Window } from '@/core';
import { createModalWindow } from './spare';
import { UIPageView, type IViewBoundsOptions } from '../view';

export class UIModal {
  public readonly bw: BrowserWindow;
  public readonly query: Record<string, string>;
  private readonly modal: boolean;

  constructor(
    private readonly parent: UIWindow,
    public readonly page: TPage,
    props?: IProps & { spare?: BrowserWindow | null },
  ) {
    this.modal = props?.modal !== undefined ? props.modal : true;

    this.bw = props?.spare ?? createModalWindow(this.parent.bw);

    this.query = {
      winId: this.parent.winId.toString(),
      position: props?.position || 'center',
      ...(props?.query || {}),
    };

    loadPage(this.bw.webContents, this.page, this.query);

    openDevTools(this.bw.webContents, 'modal');

    this.refreshBounds();

    this.bw.once('ready-to-show', () => {
      this.bw.show();
    });

    this.bw.once('closed', () => {
      this.parent.focus();
      parent.bw.off('move', this.refreshBounds);
    });

    parent.bw.on('move', this.refreshBounds);
  }

  private refreshBounds() {
    if (this.modal) {
      const parentBounds = this.parent.bw.getBounds();
      this.bw.setBounds({
        x: parentBounds.x,
        y: parentBounds.y,
        width: parentBounds.width,
        height: parentBounds.height,
      });
    } else {
      const parentBounds = this.parent.bw.getBounds();
      const modalBounds = this.bw.getBounds();
      const x = parentBounds.x + (parentBounds.width - modalBounds.width) / 2;
      const y = parentBounds.y + (parentBounds.height - modalBounds.height) / 2;
      this.bw.setBounds({ x, y, width: modalBounds.width, height: modalBounds.height });
    }
  }

  get wcId(): number {
    return this.bw.isDestroyed() ? -1 : this.bw.webContents.id;
  }
}

export class UIContextualModal extends UIPageView {
  constructor(win: UIWindow, page: TPage, props: IContextualModalParams) {
    super('contextual-modal', {
      page,
      query: {
        winId: win.winId.toString(),
        x: props.bounds.x.toString(),
        y: props.bounds.y.toString(),
        width: props.bounds.width.toString(),
        height: props.bounds.height.toString(),
        anchor: props.anchor,
        ...(props.query || {}),
      },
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
