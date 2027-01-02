// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://awesomeb.app',
  integrations: [
    starlight({
      title: 'AwesomeB',
      logo: {
        src: './src/assets/logo.png'
      },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/francescarpi/awesomeb' }],
      favicon: '/favicon.png',
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        es: { label: 'Español', lang: 'es' },
        ca: { label: 'Català', lang: 'ca' },
      },
      customCss: [
        './src/styles/custom.css',
      ],
      components: {
        Hero: './src/components/Hero.astro',
        SocialIcons: './src/components/SocialIcons.astro',
      },
      head: [
        {
          tag: 'script',
          attrs: {
            src: 'https://www.googletagmanager.com/gtag/js?id=G-NM14L4ZQSH',
            async: true,
          },
        },
        {
          tag: 'script',
          content: `
        window.dataLayer = window.dataLayer || [];
        function gtag(){ dataLayer.push(arguments); }
        gtag('js', new Date());
        gtag('config', 'G-NM14L4ZQSH');
      `,
        },
      ],
      sidebar: [
        {
          label: 'Start here',
          translations: { 'ca': 'Comença aquí', 'es': 'Empieza aquí' },
          items: [
            { label: 'Overview', translations: { 'ca': 'Visió general', 'es': 'Visión general' }, slug: 'overview' },
            { label: 'About me', translations: { 'ca': 'Sobre mi', 'es': 'Sobre mi' }, slug: 'aboutme' },
            { label: 'Install', translations: { 'ca': 'Instal·lar', 'es': 'Instalar' }, slug: 'install' },
            { label: 'First steps', translations: { 'ca': 'Primeres passes', 'es': 'Primeros pasos' }, slug: 'firststeps' },
          ]
        },
        {
          label: 'Configuration',
          translations: { 'ca': 'Configuració', 'es': 'Configuración' },
          items: [
            { label: 'General', translations: { 'ca': 'General', 'es': 'General' }, slug: 'config/general' },
            { label: 'Profiles', translations: { 'ca': 'Perfils', 'es': 'Perfils' }, slug: 'config/profiles' },
            { label: 'Themes', translations: { 'ca': 'Temes', 'es': 'Temas' }, slug: 'config/themes' },
            { label: 'Permissions', translations: { 'ca': 'Permisos', 'es': 'Permisos' }, slug: 'config/permissions' },
            { label: 'Shortcuts', translations: { 'ca': 'Dreceres', 'es': 'Atajos' }, slug: 'config/shortcuts' },
          ]
        },
        { label: 'Commands', translations: { 'ca': 'Comandes', 'es': 'Comandos' }, slug: 'commands' },
        {
          label: 'Tabs',
          translations: { 'ca': 'Pestanyes', 'es': 'Pestaña' },
          items: [
            { label: 'New', translations: { 'ca': 'Nova', 'es': 'Nueva' }, slug: 'tabs/new' },
            { label: 'Close', translations: { 'ca': 'Tancar', 'es': 'Cerrar' }, slug: 'tabs/close' },
            { label: 'Reopen', translations: { 'ca': 'Reobrir', 'es': 'Reabrir' }, slug: 'tabs/closed' },
            { label: 'Navigate', translations: { 'ca': 'Navegar', 'es': 'Navegar' }, slug: 'tabs/navigate' },
            { label: 'Rename', translations: { 'ca': 'Renombrar', 'es': 'Renombrar' }, slug: 'tabs/rename' },
            { label: 'Emoji', translations: { 'ca': 'Emoji', 'es': 'Emoji' }, slug: 'tabs/emoji' },
            { label: 'Copy URL', translations: { 'ca': 'Copiar la URL', 'es': 'Copiar la URL' }, slug: 'tabs/copy-url' },
            { label: 'Edit URL', translations: { 'ca': 'Editar la URL', 'es': 'Editar la URL' }, slug: 'tabs/edit-url' },
            { label: 'Pinned URL', translations: { 'ca': 'URL fixada', 'es': 'URL fijada' }, slug: 'tabs/pinned-url' },
            { label: 'View page source', translations: { 'ca': 'Veure el codi font de la pàgina', 'es': 'Ver el código fuente de la página' }, slug: 'tabs/view-source' },
            { label: 'Move', translations: { 'ca': 'Moure', 'es': 'Mover' }, slug: 'tabs/move' },
            { label: 'Duplicate', translations: { 'ca': 'Duplicar', 'es': 'Duplicar' }, slug: 'tabs/duplicate' },
            { label: 'Change profile', translations: { 'ca': 'Canviar perfil', 'es': 'Cambiar perfil' }, slug: 'tabs/change-profile' },
            { label: 'Preview', translations: { 'ca': 'Previsualitzar', 'es': 'Previsualizar' }, slug: 'tabs/preview' },
            { label: 'Split', translations: { 'ca': 'Dividir', 'es': 'Dividir' }, slug: 'tabs/split' },
            { label: 'Visible on all desktops', translations: { 'ca': 'Visible a tots els escriptoris', 'es': 'Visible en todos los escritorios' }, slug: 'tabs/all-desktops' },
            { label: 'Mute', translations: { 'ca': 'Mutejar', 'es': 'Mutear' }, slug: 'tabs/mute' },
            { label: 'Dividers', translations: { 'ca': 'Separadors', 'es': 'Separadores' }, slug: 'tabs/dividers' },
            { label: 'Media widget', translations: { 'ca': 'Widget de media', 'es': 'Widget de media' }, slug: 'tabs/media-widget' },
            { label: 'Children tabs widget', translations: { 'ca': 'Pestanyes filles', 'es': 'Pestañas hijas' }, slug: 'tabs/children' },
            { label: 'Find in page', translations: { 'ca': 'Cercar dins una pàgina', 'es': 'Buscar dentro una página' }, slug: 'tabs/find-in-page' },
            { label: 'Tags', translations: { 'ca': 'Etiquetes', 'es': 'Etiquetas' }, slug: 'tabs/tags' },
          ]
        },
        {
          label: 'Desktops',
          translations: { 'ca': 'Escriptoris', 'es': 'Escritorios' },
          items: [
            { label: 'General', translations: { 'ca': 'General', 'es': 'General' }, slug: 'desktops/general' },
            { label: 'Navigate', translations: { 'ca': 'Navegar', 'es': 'Navegar' }, slug: 'desktops/navigate' },
            { label: 'Theme', translations: { 'ca': 'Tema', 'es': 'Tema' }, slug: 'desktops/theme' },
            { label: 'Rename', translations: { 'ca': 'Renombrar', 'es': 'Renombrar' }, slug: 'desktops/rename' },
            { label: 'Move', translations: { 'ca': 'Moure', 'es': 'Mover' }, slug: 'desktops/move' },
            { label: 'Add', translations: { 'ca': 'Afegir', 'es': 'Añadir' }, slug: 'desktops/add' },
            { label: 'Suspend', translations: { 'ca': 'Suspendre', 'es': 'Suspender' }, slug: 'desktops/suspend' },
            { label: 'Password', translations: { 'ca': 'Contrasenya', 'es': 'Contraseña' }, slug: 'desktops/protect' },
          ],
        },
        {
          label: 'Windows',
          translations: { 'ca': 'Finestres', 'es': 'Ventanas' },
          items: [
            { label: 'General', translations: { 'ca': 'General', 'es': 'General' }, slug: 'windows/general' },
            { label: 'New', translations: { 'ca': 'Nova', 'es': 'Nueva' }, slug: 'windows/new' },
            { label: 'Downloads', translations: { 'ca': 'Descàrregues', 'es': 'Descargas' }, slug: 'windows/downloads' },
          ],
        },
        { label: 'History', translations: { 'ca': 'Historial', 'es': 'Historial' }, slug: 'history' },
        { label: 'Bookmarks', translations: { 'ca': 'Preferits', 'es': 'Favoritos' }, slug: 'bookmarks' },
        {
          label: 'Extensions',
          translations: { 'ca': 'Extensions', 'es': 'Extensiones' },
          items: [
            { label: 'General', translations: { 'ca': 'General', 'es': 'General' }, slug: 'extensions/general' },
            { label: 'Install', translations: { 'ca': 'Instal·lar', 'es': 'Instalar' }, slug: 'extensions/install' },
            { label: 'Themes', translations: { 'ca': 'Temes', 'es': 'Temas' }, slug: 'extensions/themes' },
          ],
        },
        { label: 'Auto update', translations: { 'ca': 'Actualitzacions automàtiques', 'es': 'Actualizaciones automáticas' }, slug: 'autoupdate' },
        {
          label: 'Developers',
          translations: { 'ca': 'Desenvolupadors', 'es': 'Desarrolladores' },
          items: [
            { label: 'Multiple instances', translations: { 'ca': 'Instàncies múltiples', 'es': 'Instancias múltiples' }, slug: 'instances' },
            { label: 'AI automation', translations: { 'ca': 'Automatització amb IA', 'es': 'Automatización con IA' }, slug: 'ai-automation' },
          ],
        },
        {
          label: 'Policies',
          translations: { 'ca': 'Polítiques', 'es': 'Políticas' },
          items: [
            { label: 'Privacy', translations: { 'ca': 'Privacitat', 'es': 'Privacidad' }, slug: 'privacy' },
            { label: 'Code signing', translations: { 'ca': 'Signatura de codi', 'es': 'Firma de código' }, slug: 'code-signing-policy' },
          ],
        },
      ]
    }),
  ],
});
