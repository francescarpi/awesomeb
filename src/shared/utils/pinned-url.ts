const PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:', 'file:']);
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(?=[:/?#]|$)/i;
const INVALID_HOST = /[\s%]/;

export function parsePinnedUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }

  const defaultProtocol = LOCAL_HOST.test(trimmed) ? 'http' : 'https';
  const candidate = SCHEME.test(trimmed) ? trimmed : `${defaultProtocol}://${trimmed}`;

  try {
    const url = new URL(candidate);
    const isValid = PROTOCOLS.has(url.protocol) && !INVALID_HOST.test(url.hostname);
    return isValid ? url.toString() : null;
  } catch {
    return null;
  }
}
