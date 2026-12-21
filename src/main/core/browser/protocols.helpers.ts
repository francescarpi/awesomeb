const HTML_THEME_ATTRIBUTE = /(<html\b[^>]*?\sdata-theme=")[^"]*(")/i;

export function withUiTheme(html: string, theme: string): string {
  return html.replace(HTML_THEME_ATTRIBUTE, `$1${theme}$2`);
}

export function isInternalPagePath(page: string, pathname: string): boolean {
  if (pathname === '' || pathname === '/') return true;
  if (pathname.includes('..') || pathname.includes('\\')) return false;
  return pathname.startsWith('/_astro/') || pathname.startsWith(`/${page}/`);
}
