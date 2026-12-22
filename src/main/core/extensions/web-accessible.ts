import { matchesHostPattern } from './apis/access';

interface IWebAccessibleEntry {
  resources?: unknown;
  matches?: unknown;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

function matchesResource(pattern: string, pathname: string): boolean {
  const source = pattern
    .replace(/^\/+/, '')
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^/${source}$`).test(pathname);
}

export function isWebAccessible(
  manifest: Record<string, unknown> | undefined,
  openerUrl: string,
  pathname: string,
): boolean {
  const entries = manifest?.web_accessible_resources;
  if (!Array.isArray(entries)) return false;

  return entries.some((entry: unknown) => {
    if (typeof entry === 'string') return matchesResource(entry, pathname);
    if (!entry || typeof entry !== 'object') return false;
    const { resources, matches } = entry as IWebAccessibleEntry;
    return (
      strings(resources).some((pattern) => matchesResource(pattern, pathname)) &&
      strings(matches).some((pattern) => matchesHostPattern(pattern, openerUrl))
    );
  });
}
