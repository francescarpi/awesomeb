import { Renderer, h } from '#/scripts';
import type { TWindowId } from '~/types';
import {
  renderActions,
  renderDesktops,
  renderDownloadsButton,
  renderVersionAvailable,
  renderWindowId,
} from './sidebar';
import { openEmojiPicker, renderTabContainers, updateTabInContainers } from './sidebar.tabs';
import { renderMediaSession } from './sidebar.media';
import { renderCall } from './sidebar.call';
import {
  clearDragTargetBg,
  downloadCompleted,
  setSidebarDragable,
  updateSelectedDesktopClass,
} from './helpers';
import { Tooltip } from './tooltip';

export async function startSidebar(winId: TWindowId) {
  const actionsRenderer = new Renderer(h('div', {})).render('sidebar-actions');
  const desktopsRenderer = new Renderer(h('div', {})).render('sidebar-desktops');
  const tabContainersRenderer = new Renderer(h('div', {})).render('sidebar-tabs');
  const callRenderer = new Renderer(h('div', {})).render('sidebar-call');
  const mediaSessionRenderer = new Renderer(h('div', {})).render('sidebar-media');
  const downloadsRenderer = new Renderer(h('div', {})).render('sidebar-downloads');
  const winIdRenderer = new Renderer(h('div', {})).render('sidebar-win-id');
  const updaterRenderer = new Renderer(h('div', {})).render('sidebar-updater');

  const t = await abI18n.t({ winId }, [
    { key: 'pages:window.updateAvailable' },
    { key: 'pages:window.updateProgress' },
    { key: 'pages:window.updateInstall' },
  ]);

  renderActions(winId, actionsRenderer);

  const desktops = await abDesktops.all(winId);
  renderDesktops(desktopsRenderer, desktops);
  abDesktops.onRefresh((_event, desktops) => renderDesktops(desktopsRenderer, desktops));

  window.addEventListener('dragend', clearDragTargetBg);
  window.addEventListener('dragleave', clearDragTargetBg);

  const selectedDesktopId = desktops.find((d) => d.selected)!.id;
  updateSelectedDesktopClass(selectedDesktopId);
  abDesktops.onRefreshSelected((_event, selectedDesktopId) => {
    updateSelectedDesktopClass(selectedDesktopId);
  });

  let currentTabContainers = await abTabs.getTabContainers(winId);
  await renderTabContainers(winId, tabContainersRenderer, currentTabContainers);

  abTabs.onRefreshOne((_event, tab) => {
    const updated = updateTabInContainers(currentTabContainers, tab);
    if (!updated) {
      return;
    }
    currentTabContainers = updated;
    renderTabContainers(winId, tabContainersRenderer, currentTabContainers);
  });

  abTabs.onRefreshTabContainers((_event, tabContainers) => {
    currentTabContainers = tabContainers;
    renderTabContainers(winId, tabContainersRenderer, currentTabContainers);
  });

  abTabs.onOpenEmojiPicker((_event, tabId) => {
    openEmojiPicker(winId, tabId);
  });

  renderCall(winId, callRenderer, await abMedia.getCall(winId));
  abMedia.onRefreshCall((_event, call) => renderCall(winId, callRenderer, call));

  const mediaData = await abMedia.get(winId);
  renderMediaSession(winId, mediaSessionRenderer, mediaData);
  abMedia.onRefresh((_event, data) => renderMediaSession(winId, mediaSessionRenderer, data));

  renderDownloadsButton(winId, downloadsRenderer);
  abDownloads.onRefresh((_event, data) => renderDownloadsButton(winId, downloadsRenderer, data));
  abDownloads.onCompleted(() => downloadCompleted());

  renderWindowId(winId, winIdRenderer);

  const versionData = await abAppUpdater.versionAvailable(winId);
  renderVersionAvailable(winId, updaterRenderer, versionData, t);
  abAppUpdater.onRefreshVersionAvailable((_event, versionData) =>
    renderVersionAvailable(winId, updaterRenderer, versionData, t),
  );

  abSidebar.onChangeDrag((_event, isDragable) => {
    setSidebarDragable(isDragable);
  });

  new Tooltip(winId).start();
}
