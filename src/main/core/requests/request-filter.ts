import type {
  CallbackResponse,
  OnBeforeRequestListenerDetails,
  Session,
  WebFrameMain,
} from 'electron';
import log from 'electron-log';
import type { Browser } from '@/core';
import { promptTabPermission } from '@/core/browser/events.session';
import { LOCAL_NETWORK_PERMISSION, permissionKey, permissions } from '@/core/permissions';
import { isWebUrl } from '@/core/tab/helpers';
import { getContentBlocker } from './content-blockers';
import { LocalNetworkGuard } from './local-network';

const scopeLog = log.scope('RequestFilter');

const guards = new WeakMap<Session, LocalNetworkGuard>();
const pendingAnswers = new Map<string, Promise<boolean>>();

export function installRequestFilter(browser: Browser, session: Session): void {
  const guard = guardFor(session);

  session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    const applyLocalNetworkRule = () => {
      isRequestAllowed(browser, guard, details).then(
        (allowed) => callback({ cancel: !allowed }),
        (error) => {
          scopeLog.error(`Could not check ${details.url}:`, error);
          callback({ cancel: true });
        },
      );
    };

    const blocker = getContentBlocker(session);
    if (!blocker) {
      applyLocalNetworkRule();
      return;
    }
    blocker.onBeforeRequest(details, (response: CallbackResponse) => {
      if (response.cancel || response.redirectURL) callback(response);
      else applyLocalNetworkRule();
    });
  });
}

export async function canFetchForPage(
  session: Session,
  pageUrl: string,
  url: string,
): Promise<boolean> {
  if (!isWebUrl(pageUrl)) return true;
  const decision = await guardFor(session).decide(pageUrl, new URL(url));
  return decision === 'allow' || (decision === 'ask' && storedAnswer(pageUrl) === true);
}

function guardFor(session: Session): LocalNetworkGuard {
  let guard = guards.get(session);
  if (!guard) {
    guard = new LocalNetworkGuard(session);
    guards.set(session, guard);
  }
  return guard;
}

async function isRequestAllowed(
  browser: Browser,
  guard: LocalNetworkGuard,
  details: OnBeforeRequestListenerDetails,
): Promise<boolean> {
  const target = new URL(details.url);
  if (!/^(https?|wss?):$/.test(target.protocol)) return true;

  const isDocument = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
  if (isDocument) guard.trackDocument(target);
  if (details.resourceType === 'mainFrame' || !details.initiatorOrigin) return true;

  const initiator =
    details.initiatorOrigin === 'null' ? closestWebOrigin(details.frame) : details.initiatorOrigin;
  if (initiator !== null && !isWebUrl(initiator)) return true;

  const decision = await guard.decide(initiator ?? 'https://opaque.invalid', target);
  if (decision !== 'ask') return decision === 'allow';
  if (!initiator) return false;

  return storedAnswer(initiator) ?? askForLocalNetwork(browser, details.webContentsId, initiator);
}

function closestWebOrigin(frame: WebFrameMain | null | undefined): string | null {
  for (let current = frame; current; current = current.parent) {
    if (isWebUrl(current.origin)) return current.origin;
  }
  return null;
}

function storedAnswer(origin: string): boolean | null {
  const host = permissionKey(origin);
  return host ? permissions.get(host, LOCAL_NETWORK_PERMISSION) : false;
}

function askForLocalNetwork(
  browser: Browser,
  webContentsId: number | undefined,
  origin: string,
): boolean | Promise<boolean> {
  const host = permissionKey(origin);
  const tabData = webContentsId ? browser.getTabByWebContentsId(webContentsId) : null;
  if (!host || !tabData || !browser.isTabAccessible(tabData)) {
    scopeLog.info(`Local network access for ${origin} denied: no accessible tab to ask in`);
    return false;
  }

  const key = `${tabData.tab.id} ${host}`;
  const pending = pendingAnswers.get(key);
  if (pending) return pending;

  const answer = new Promise<boolean>((resolve) => {
    promptTabPermission(
      browser,
      tabData,
      LOCAL_NETWORK_PERMISSION,
      host,
      tabData.tab.webContents.getURL() || origin,
      resolve,
    );
  }).finally(() => pendingAnswers.delete(key));
  pendingAnswers.set(key, answer);
  return answer;
}
