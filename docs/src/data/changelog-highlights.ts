import type { ImageMetadata } from 'astro';
import bookmarksBar from '../assets/bookmarks-8.png';
import history from '../assets/history.png';
import floatingTab from '../assets/tab-all-desktops-1.png';
import splitTabs from '../assets/tab-split-1.png';
import forestTheme from '../assets/desktop-theme-4.png';
import emojiPicker from '../assets/tab-emoji-1.png';
import tags from '../assets/tag-1.png';

type TTranslations = Record<'root' | 'es' | 'ca', string>;

export interface IHighlight {
  image: ImageMetadata;
  crop?: [left: number, top: number, right: number, bottom: number];
  alt: TTranslations;
  page: string;
}

export const highlights: Record<string, IHighlight> = {
  '0.33.0': {
    image: bookmarksBar,
    page: 'bookmarks',
    alt: {
      root: 'Bookmarks bar below the address bar, with a folder open',
      es: 'Barra de favoritos bajo la barra de direcciones, con una carpeta abierta',
      ca: 'Barra de preferits sota la barra d’adreces, amb una carpeta oberta',
    },
  },
  '0.30.0': {
    image: history,
    crop: [116, 80, 2508, 1672],
    page: 'history',
    alt: {
      root: 'History page with the pages visited today and a search box',
      es: 'Página del historial con las páginas visitadas hoy y un buscador',
      ca: 'Pàgina de l’historial amb les pàgines visitades avui i un cercador',
    },
  },
  '0.25.0': {
    image: floatingTab,
    page: 'tabs/all-desktops',
    alt: {
      root: 'Wikipedia tab in a floating window on top of the Electron website',
      es: 'Pestaña de Wikipedia en una ventana flotante sobre la web de Electron',
      ca: 'Pestanya de la Viquipèdia en una finestra flotant sobre el web d’Electron',
    },
  },
  '0.24.3': {
    image: splitTabs,
    crop: [58, 40, 1254, 836],
    page: 'tabs/split',
    alt: {
      root: 'Two Wikipedia articles side by side in the same window',
      es: 'Dos artículos de Wikipedia uno al lado del otro en la misma ventana',
      ca: 'Dos articles de la Viquipèdia l’un al costat de l’altre a la mateixa finestra',
    },
  },
  '0.21.0': {
    image: forestTheme,
    crop: [32, 23, 1568, 1045],
    page: 'extensions/themes',
    alt: {
      root: 'Desktop with a forest theme from the Chrome Web Store',
      es: 'Escritorio con un tema de un bosque de la Chrome Web Store',
      ca: 'Escriptori amb un tema d’un bosc de la Chrome Web Store',
    },
  },
  '0.19.0': {
    image: emojiPicker,
    page: 'tabs/emoji',
    alt: {
      root: 'Emoji picker next to a tab in the sidebar',
      es: 'Selector de emojis junto a una pestaña de la barra lateral',
      ca: 'Selector d’emojis al costat d’una pestanya de la barra lateral',
    },
  },
  '0.17.0': {
    image: tags,
    crop: [116, 80, 2148, 1672],
    page: 'tabs/tags',
    alt: {
      root: 'Tab in the sidebar with the read-later and urgent tags',
      es: 'Pestaña de la barra lateral con las etiquetas read-later y urgent',
      ca: 'Pestanya de la barra lateral amb les etiquetes read-later i urgent',
    },
  },
};
