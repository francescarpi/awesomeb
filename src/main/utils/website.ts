import i18next from 'i18next';
import { WEBSITE_URL } from '~/constants';
import { DEFAULT_LOCALE } from '~/i18n/constants';

export function getWebsiteUrl(path = ''): string {
  const locale = i18next.resolvedLanguage ?? DEFAULT_LOCALE;
  const prefix = locale === DEFAULT_LOCALE ? '' : `${locale}/`;
  return `${WEBSITE_URL}/${prefix}${path}`;
}
