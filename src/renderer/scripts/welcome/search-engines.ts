export interface ISearchEnginePreset {
  name: string;
  url: string;
  color: string;
}

export const QUERY_TOKEN = '{query}';

export const SEARCH_ENGINE_PRESETS: ISearchEnginePreset[] = [
  { name: 'Google', url: 'https://www.google.com/search?q={query}', color: '#6aa5ff' },
  { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}', color: '#ff8a5c' },
  { name: 'Brave Search', url: 'https://search.brave.com/search?q={query}', color: '#ff6a4d' },
  { name: 'Ecosia', url: 'https://www.ecosia.org/search?q={query}', color: '#4be38a' },
  {
    name: 'Startpage',
    url: 'https://www.startpage.com/sp/search?query={query}',
    color: '#8f9bff',
  },
  { name: 'Bing', url: 'https://www.bing.com/search?q={query}', color: '#35d6d0' },
];

export function isValidSearchEngine(name: string, url: string): boolean {
  return name.trim() !== '' && url.includes(QUERY_TOKEN) && URL.canParse(url);
}
