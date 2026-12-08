import type { Session } from 'electron';
import { WEBSTORE_URL_PATTERNS, rewriteWebStoreHeaders } from './helpers';

export function registerWebStoreSession(ses: Session) {
  ses.webRequest.onBeforeSendHeaders({ urls: WEBSTORE_URL_PATTERNS }, (details, callback) => {
    callback({ requestHeaders: rewriteWebStoreHeaders(details.url, details.requestHeaders) });
  });
}
