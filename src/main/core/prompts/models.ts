import { IpcMainEvent } from 'electron';
import type { IWinDesConTab } from '~/types';
import type { UIModal } from '@/ui';

export class PromptBase {
  public modalId: number | null = null;
  private modal: UIModal | null = null;

  constructor(
    private readonly tabData: IWinDesConTab,
    protected readonly event: IpcMainEvent,
    private readonly type: 'alert' | 'confirm' | 'prompt',
  ) {}

  show() {
    const modal = this.tabData.window.modal.open(`prompt-${this.type}`, {
      query: this.query(),
    });
    this.modal = modal;
    this.modalId = modal.wcId;
  }

  hide() {
    if (this.modalId) {
      if (this.tabData.window.modal.modal === this.modal) {
        this.tabData.window.modal.close();
      }
      this.modal = null;
      this.modalId = null;
    }
  }

  protected query(): Record<string, string> {
    return {};
  }

  setReturnValue(response: unknown) {
    this.event.returnValue = response;
  }

  get fromLockedDesktop(): boolean {
    return this.tabData.window.isDesktopLocked(this.tabData.desktop);
  }

  dismiss() {
    const values = { alert: undefined, confirm: false, prompt: null };
    this.setReturnValue(values[this.type]);
  }
}

export class AlertPrompt extends PromptBase {
  constructor(
    tabData: IWinDesConTab,
    event: IpcMainEvent,
    private readonly message: string,
  ) {
    super(tabData, event, 'alert');
  }

  protected query(): Record<string, string> {
    return {
      message: this.message,
      url: this.event.sender.getURL(),
    };
  }
}

export class ConfirmPrompt extends PromptBase {
  constructor(
    tabData: IWinDesConTab,
    event: IpcMainEvent,
    private readonly message: string,
  ) {
    super(tabData, event, 'confirm');
  }

  protected query(): Record<string, string> {
    return {
      message: this.message,
      url: this.event.sender.getURL(),
    };
  }
}

export class PromptPrompt extends PromptBase {
  constructor(
    tabData: IWinDesConTab,
    event: IpcMainEvent,
    private readonly message: string,
    private readonly defaultValue: string | undefined,
  ) {
    super(tabData, event, 'prompt');
  }

  protected query(): Record<string, string> {
    return {
      message: this.message,
      defaultValue: this.defaultValue || '',
      url: this.event.sender.getURL(),
    };
  }
}
