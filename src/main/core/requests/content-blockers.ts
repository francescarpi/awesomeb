import type { ElectronBlocker } from '@ghostery/adblocker-electron';
import type { Session } from 'electron';

const contentBlockers = new WeakMap<Session, ElectronBlocker>();

export function setContentBlocker(session: Session, blocker: ElectronBlocker | null): void {
  if (!blocker) {
    contentBlockers.delete(session);
    session.webRequest.onHeadersReceived(null);
    return;
  }
  contentBlockers.set(session, blocker);
  session.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) =>
    blocker.onHeadersReceived(details, callback),
  );
}

export function getContentBlocker(session: Session): ElectronBlocker | null {
  return contentBlockers.get(session) ?? null;
}
