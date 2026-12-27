import type { ITheme, ILayoutData, TDesktopId } from '~/types';
import { LAYOUT_MARGIN, BORDER_WIDTH, LAYOUT_ANIMATION_DURATION } from '~/constants';
import { DRAG_IMAGE_SIZE, DRAG_TARGET_BG } from './constants';
import { updateSplitResizers } from './split.resize';

let completedFlashTimer: ReturnType<typeof setTimeout> | undefined;
let layoutAnimationTimer: ReturnType<typeof setTimeout> | undefined;

function chromeThemeOverlay(shade: string): string {
  const strong = `color-mix(in srgb, ${shade} 60%, transparent)`;
  const soft = 'rgba(0, 0, 0, 0.25)';
  return (
    `linear-gradient(to right, ${strong} 0, ${strong} var(--sidebar-width, 250px), ` +
    `${soft} calc(var(--sidebar-width, 250px) + 80px), ${soft} 100%)`
  );
}

export function applyTheme(theme: ITheme) {
  const mainContainer = document.getElementById('main-container') as HTMLDivElement;
  const chrome = theme.chrome;

  if (chrome?.backgroundImage) {
    const image = JSON.stringify(chrome.backgroundImage);
    mainContainer.style =
      `background-color: ${chrome.frameColor ?? theme.primary};` +
      `background-image: ${chromeThemeOverlay(chrome.shadeColor ?? 'rgb(0, 0, 0)')}, url(${image});` +
      `background-size: cover;` +
      `background-position: ${chrome.backgroundPosition ?? 'center center'};` +
      `background-repeat: no-repeat;`;
    return;
  }

  if (chrome?.frameColor) {
    mainContainer.style =
      `background-color: ${chrome.frameColor};` +
      `background-image: ${chromeThemeOverlay(chrome.shadeColor ?? 'rgb(0, 0, 0)')};`;
    return;
  }

  mainContainer.style =
    `background-image: linear-gradient(${theme.degrees}deg,` +
    `${theme.primary}, ${theme.secondary})`;
}

export function updateLayout(data: ILayoutData) {
  const sidebarContainer = document.getElementById('sidebar-container') as HTMLDivElement;
  const urlContainer = document.getElementById('url-container') as HTMLDivElement;
  const tabSelected = document.getElementById('tab-container-selected') as HTMLDivElement;
  const sidebarResizer = document.getElementById('sidebar-resizer');
  const instant = !data.animated && !document.documentElement.classList.contains('layout-instant');

  if (instant) {
    setInstantLayout(true);
  }

  sidebarContainer.style.width = `${data.sidebarWidth - LAYOUT_MARGIN}px`;
  document.documentElement.style.setProperty(
    '--sidebar-width',
    data.areaMaximized ? '0px' : `${data.sidebarWidth}px`,
  );

  if (data.areaMaximized) {
    sidebarContainer.classList.add('hidden');
    urlContainer.classList.add('hidden');
  } else {
    sidebarContainer.classList.remove('hidden');
    urlContainer.classList.remove('hidden');
  }

  document.getElementById('bookmarks-bar')?.classList.toggle('hidden', !data.bookmarksBarVisible);

  // The overlay is positioned from the tab bounds. The main process reports the
  // FINAL bounds (not the intermediate animation frames), so it can be placed
  // right away. While the layout animates we keep it hidden and reveal it once
  // the transition is over, so it does not appear to lag behind the view.
  if (layoutAnimationTimer) {
    clearTimeout(layoutAnimationTimer);
    layoutAnimationTimer = undefined;
  }

  if (data.animated) {
    tabSelected.style.opacity = '0';
    updateSplitResizers([]);

    layoutAnimationTimer = setTimeout(() => {
      layoutAnimationTimer = undefined;
      applySelectedTabOverlay(tabSelected, data);
    }, LAYOUT_ANIMATION_DURATION);
  } else {
    applySelectedTabOverlay(tabSelected, data);
  }

  if (data.sidebarCollapsed) {
    sidebarContainer.classList.add('collapsed');
  } else {
    sidebarContainer.classList.remove('collapsed');
  }

  sidebarContainer.classList.toggle('peekable', data.sidebarCollapsed && data.sidebarPeek.enabled);

  sidebarResizer?.classList.toggle('hidden', data.areaMaximized || data.sidebarCollapsed);

  if (instant) {
    setInstantLayout(false);
  }
}

export function setInstantLayout(instant: boolean) {
  const root = document.documentElement;
  if (instant) {
    root.classList.add('layout-instant');
    return;
  }
  void document.getElementById('sidebar-container')?.offsetWidth;
  root.classList.remove('layout-instant');
}

function applySelectedTabOverlay(tabSelected: HTMLDivElement, data: ILayoutData) {
  updateSplitResizers(data.splitDividers);
  if (data.selectedTabBounds && data.selectedTabPartitionColor) {
    tabSelected.classList.remove('hidden');
    tabSelected.style.left = `${data.selectedTabBounds.x - BORDER_WIDTH}px`;
    tabSelected.style.top = `${data.selectedTabBounds.y - BORDER_WIDTH}px`;
    tabSelected.style.width = `${data.selectedTabBounds.width + BORDER_WIDTH * 2}px`;
    tabSelected.style.height = `${data.selectedTabBounds.height + BORDER_WIDTH * 2}px`;
    tabSelected.style.borderColor = data.selectedTabPartitionColor;
    tabSelected.style.opacity = '1';
  } else {
    tabSelected.classList.add('hidden');
    tabSelected.style.opacity = '1';
  }
}

export function updateSelectedDesktopClass(desktopId: TDesktopId) {
  const sidebarTabs = document.getElementById('sidebar-tabs') as HTMLDivElement;
  const className = sidebarTabs.className
    .split(' ')
    .filter((c) => !c.startsWith('desktop'))
    .join(' ');
  sidebarTabs.className = `${className} desktop${desktopId}`;
}

export function downloadCompleted() {
  const iconEl = document.getElementById('downloads-icon');
  if (!iconEl) return;
  iconEl.classList.remove('icon-bounce');
  void iconEl.offsetWidth;
  iconEl.classList.add('icon-bounce');

  clearTimeout(completedFlashTimer);
  completedFlashTimer = setTimeout(() => {
    const iconEl = document.getElementById('downloads-icon');
    if (iconEl) {
      iconEl.classList.remove('icon-bounce');
    }
  }, 1600);
}

export function showTabContainer(visible: boolean) {
  const el = document.getElementById('tab-container') as HTMLDivElement;
  if (visible) {
    el.classList.remove('hidden');
  } else {
    el.classList.add('hidden');
  }
}

export function setSidebarDragable(value: boolean) {
  const el = document.getElementById('sidebar-container') as HTMLDivElement;
  if (value) {
    el.classList.add('dragable');
  } else {
    el.classList.remove('dragable');
  }
}

export function createDesktopDragImage(label: string): HTMLDivElement {
  const image = document.createElement('div');
  image.style.cssText = [
    `width:${DRAG_IMAGE_SIZE}px`,
    `height:${DRAG_IMAGE_SIZE}px`,
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'box-sizing:border-box',
    'border-radius:50%',
    'border:1px solid #ffffff',
    'background:#1f2937',
    'color:#ffffff',
    'font:13px system-ui, sans-serif',
    'line-height:1',
    'position:fixed',
    'top:0',
    'left:0',
    'z-index:-1',
    'pointer-events:none',
    'opacity:0.01',
  ].join(';');

  image.textContent = label;
  document.body.appendChild(image);

  return image;
}

export function disposeDesktopDragImage(image: HTMLDivElement | undefined) {
  image?.remove();
}

export function clearDragTargetBg() {
  document
    .querySelectorAll(`#sidebar-desktops .${DRAG_TARGET_BG}`)
    .forEach((el) => el.classList.remove(DRAG_TARGET_BG));
}
