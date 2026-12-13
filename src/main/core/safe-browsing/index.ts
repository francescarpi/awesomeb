export { SafeBrowsing, SAFE_BROWSING_LISTS } from './safe-browsing';
export { detectDeceptiveUrl, hasLookalikeHostname } from './heuristics';

import { SafeBrowsing } from './safe-browsing';

export const safeBrowsing = new SafeBrowsing();
