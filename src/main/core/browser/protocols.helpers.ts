const HTML_THEME_ATTRIBUTE = /(<html\b[^>]*?\sdata-theme=")[^"]*(")/i;

export function withUiTheme(html: string, theme: string): string {
  return html.replace(HTML_THEME_ATTRIBUTE, `$1${theme}$2`);
}

export function isInternalPagePath(page: string, pathname: string): boolean {
  if (pathname === '' || pathname === '/') return true;
  if (pathname.includes('..') || pathname.includes('\\')) return false;
  return pathname.startsWith('/_astro/') || pathname.startsWith(`/${page}/`);
}

const UI_ASSET_PATH = /^\/_astro\/[\w.\-/]+$/;
const UI_PAGE_PATH = /^\/([a-z0-9-]+)\/(?:index\.html)?$/;

export function resolveUiFile(pathname: string, pages?: readonly string[]): string | null {
  if (pathname.includes('..') || pathname.includes('\\') || pathname.includes('%')) return null;
  if (UI_ASSET_PATH.test(pathname)) return pathname.slice(1);

  const match = UI_PAGE_PATH.exec(pathname);
  if (!match) return null;
  const [, page] = match;
  if (pages && !pages.includes(page)) return null;
  return `${page}/index.html`;
}
