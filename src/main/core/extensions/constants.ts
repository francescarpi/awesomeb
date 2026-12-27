export const POPUP_MAX_SIZE = { width: 800, height: 600 };
export const POPUP_FALLBACK_SIZE = { width: 225, height: 100 };
export const POPUP_FALLBACK_DELAY = 200;
export const POPUP_MIN_SIZE = 25;
export const POPUP_TOP_OFFSET = 30;
export const POPUP_CSS = `
  body { margin: 0 !important; }
  html::after {
    content: '';
    position: fixed;
    inset: 0;
    border: 1px solid rgba(0, 0, 0, 0.5);
    pointer-events: none;
    z-index: 2147483647;
  }
`;
