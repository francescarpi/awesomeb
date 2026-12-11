import { Browser, Window, Desktop } from '@/core';
import { Menu } from 'electron';
import { EIcon, getIcon } from './utils';
import { t } from '~/i18n';

export function desktopMenu(browser: Browser, window: Window, desktop: Desktop): Menu {
  const { desktops, selectedDesktop } = window;

  const menu = Menu.buildFromTemplate([
    {
      label: t('menu:contextDesktop.suspendAllTabs'),
      enabled: desktop.hasActiveTabs,
      icon: getIcon(EIcon.Suspend),
      click: () => {
        browser.performCommand(window, 'suspend-desktop', { desktopId: desktop.id });
      },
    },
    { type: 'separator' },
    {
      label: t('menu:contextDesktop.addTabsToBookmarks'),
      enabled: desktop.hasTabs && !window.isDesktopLocked(desktop),
      icon: getIcon(EIcon.Bookmarks),
      click: () => {
        window.modal.open('bookmarks-desktop-save', {
          query: { desktopId: desktop.id.toString(), desktopLabel: desktop.label },
        });
      },
    },
    { type: 'separator' },
    {
      label: t('menu:contextDesktop.rename'),
      icon: getIcon(EIcon.Edit),
      click: () => {
        window.modal.open('rename-desktop', {
          query: { desktopId: desktop.id.toString() },
        });
      },
    },
    {
      label: t('menu:contextDesktop.changeTheme'),
      icon: getIcon(EIcon.Theme),
      click: () => {
        window.modal.open('desktop-theme', {
          query: { desktopId: desktop.id.toString() },
        });
      },
    },
    {
      label: desktop.isProtected
        ? t('menu:contextDesktop.unprotect')
        : t('menu:contextDesktop.protect'),
      icon: getIcon(EIcon.Lock),
      click: () => {
        window.modal.open('desktop-password', {
          query: {
            desktopId: desktop.id.toString(),
            mode: desktop.isProtected ? 'unprotect' : 'protect',
          },
        });
      },
    },
    { type: 'separator' },
    {
      label: t('menu:contextDesktop.moveLeft'),
      icon: getIcon(EIcon.Previous),
      click: () => {
        browser.performCommand(window, 'move-desktop-left');
      },
    },
    {
      label: t('menu:contextDesktop.moveRight'),
      icon: getIcon(EIcon.Next),
      click: () => {
        browser.performCommand(window, 'move-desktop-right');
      },
    },
    { type: 'separator' },
    ...desktops.map((d) => ({
      label: d.label,
      enabled: d.id !== selectedDesktop.id,
      click: () => {
        browser.performCommand(window, 'select-desktop', { desktopId: d.id });
      },
    })),
  ]);

  return menu;
}
