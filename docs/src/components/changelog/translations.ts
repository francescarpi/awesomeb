const translations: Record<string, Record<string, string>> = {
  latest: { root: 'Latest version', es: 'Última versión', ca: 'Última versió' },
  all: { root: 'All', es: 'Todo', ca: 'Tot' },
  new: { root: 'New', es: 'Novedad', ca: 'Novetat' },
  fix: { root: 'Fix', es: 'Corrección', ca: 'Correcció' },
  security: { root: 'Security', es: 'Seguridad', ca: 'Seguretat' },
  chrome: { root: 'Chrome', es: 'Chrome', ca: 'Chrome' },
  filter: { root: 'Filter changes', es: 'Filtrar cambios', ca: 'Filtrar canvis' },
  notes: { root: 'View on GitHub', es: 'Ver en GitHub', ca: 'Veure a GitHub' },
  rss: { root: 'Subscribe via RSS', es: 'Suscribirse por RSS', ca: 'Subscriure’s per RSS' },
  guide: { root: 'See how it works', es: 'Ver cómo funciona', ca: 'Veure com funciona' },
  morePatch: { root: '1 more version', es: '1 versión más', ca: '1 versió més' },
  morePatches: { root: '$ more versions', es: '$ versiones más', ca: '$ versions més' },
};

export function useTranslations(locale: string | undefined) {
  const loc = locale || 'root';
  return (key: string) => translations[key][loc] || translations[key].root;
}

export function formatDate(
  date: string,
  locale: string | undefined,
  dateStyle: 'long' | 'medium' = 'medium',
): string {
  return new Intl.DateTimeFormat(locale || 'en', { dateStyle, timeZone: 'UTC' }).format(
    new Date(date),
  );
}
