import { History } from './history';
export { NavigationEntryScheme } from './schemes';
export { sanitizeHistory, appendHistoryEntry, historyVisits, navigationEntries } from './helpers';

export const history = new History();
