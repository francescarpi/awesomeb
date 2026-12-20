const HTML_THEME_ATTRIBUTE = /(<html\b[^>]*?\sdata-theme=")[^"]*(")/i;

export function withUiTheme(html: string, theme: string): string {
  return html.replace(HTML_THEME_ATTRIBUTE, `$1${theme}$2`);
}
