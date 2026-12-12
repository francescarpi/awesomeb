import { INTERNAL_PROTOCOL } from '~/constants';

export function isViewSourceUrl(url: string | null): boolean {
  if (!url) {
    return false;
  }
  return url.startsWith('view-source:');
}

export function isInternalUrl(url: string | null | undefined): boolean {
  if (!url) {
    return false;
  }
  return url.startsWith(`${INTERNAL_PROTOCOL}://`);
}
