import { Window } from '@/core';
import { PromptBase } from './models';

export class PromptsManager {
  private readonly queue: PromptBase[] = [];
  private currentPrompt: PromptBase | null = null;

  constructor(public readonly window: Window) {}

  enqueue(prompt: PromptBase) {
    if (prompt.fromLockedDesktop) {
      prompt.dismiss();
      return;
    }

    this.queue.push(prompt);
    this.processQueue();
  }

  private async processQueue() {
    while (this.queue.length > 0 && this.queue[0].fromLockedDesktop) {
      this.queue.shift()!.dismiss();
    }

    if (this.queue.length === 0) {
      return;
    }
    this.currentPrompt = this.queue[0];
    this.currentPrompt.show();
  }

  get current(): PromptBase | null {
    return this.currentPrompt;
  }

  dismissFromLockedDesktops() {
    const current = this.currentPrompt;
    const start = current ? 1 : 0;
    const pending = this.queue.slice(start);

    for (const prompt of pending) {
      if (prompt.fromLockedDesktop) {
        prompt.dismiss();
      }
    }
    this.queue.splice(start, pending.length, ...pending.filter((p) => !p.fromLockedDesktop));

    if (current?.fromLockedDesktop) {
      current.dismiss();
      this.next();
    }
  }

  next() {
    if (this.currentPrompt) {
      this.currentPrompt.hide();
      this.queue.shift();
      this.currentPrompt = null;
      this.processQueue();
    }
  }
}
