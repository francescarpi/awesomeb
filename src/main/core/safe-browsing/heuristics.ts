import { domainToUnicode } from 'node:url';
import type { TSafeBrowsingThreat } from '~/types';

const CONFUSABLE_SCRIPTS = [/\p{Script=Cyrillic}/u, /\p{Script=Greek}/u, /\p{Script=Armenian}/u];
const LATIN = /\p{Script=Latin}/u;
const CYRILLIC = /\p{Script=Cyrillic}/u;
const LATIN_LOOKALIKE_CYRILLIC = /^[аеорсхуіјѕԁһӏԛԝʼ0-9-]+$/u;
const CYRILLIC_COUNTRY_TLDS = new Set([
  'ru',
  'su',
  'by',
  'ua',
  'kz',
  'bg',
  'mk',
  'rs',
  'kg',
  'tj',
  'mn',
  'uz',
]);

function isLookalikeLabel(label: string, tld: string): boolean {
  if (LATIN.test(label) && CONFUSABLE_SCRIPTS.some((script) => script.test(label))) {
    return true;
  }

  const asciiTld = /^[a-z]+$/.test(tld);
  return (
    asciiTld &&
    !CYRILLIC_COUNTRY_TLDS.has(tld) &&
    CYRILLIC.test(label) &&
    LATIN_LOOKALIKE_CYRILLIC.test(label)
  );
}

export function hasLookalikeHostname(hostname: string): boolean {
  if (!hostname.split('.').some((label) => label.startsWith('xn--'))) {
    return false;
  }

  const labels = domainToUnicode(hostname).split('.');
  const tld = labels[labels.length - 1];
  return labels.slice(0, -1).some((label) => isLookalikeLabel(label, tld));
}

export function detectDeceptiveUrl(url: URL): TSafeBrowsingThreat | null {
  if (url.username || url.password) {
    return 'deceptive-url';
  }

  if (hasLookalikeHostname(url.hostname)) {
    return 'lookalike-domain';
  }

  return null;
}
