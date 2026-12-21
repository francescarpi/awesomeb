import { INTERNAL_PROTOCOL } from '~/constants';

export function isViewSourceUrl(url: string | null): boolean {
  if (!url) {
    return false;
  }
  return url.startsWith('view-source:');
}

export function isWebUrl(url: unknown): url is string {
  if (typeof url !== 'string') {
    return false;
  }
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export function isInternalUrl(url: string | null | undefined): boolean {
  if (!url) {
    return false;
  }
  return url.startsWith(`${INTERNAL_PROTOCOL}://`);
}
