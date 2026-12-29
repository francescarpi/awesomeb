(() => {
  const electron = process.mainModule.require('electron');
  const browser = globalThis.__browser;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const now = () => performance.timeOrigin + performance.now();
  const win = () => browser.getWindow(1);

  const monitor = () => {
    let last = performance.now();
    let blocked = 0;
    let longest = 0;
    let running = true;
    const tick = () => {
      const current = performance.now();
      const gap = current - last - 1;
      if (gap > 3) {
        blocked += gap;
        longest = Math.max(longest, gap);
      }
      last = current;
      if (running) setTimeout(tick, 1);
    };
    setTimeout(tick, 1);
    return () => {
      running = false;
      return { blocked, longest };
    };
  };

  const pageWait = (condition, action) =>
    win().webContents.executeJavaScript(`new Promise((resolve) => {
      const start = performance.now();
      const done = () => { ${condition} };
      const finish = (value) => { observer.disconnect(); clearTimeout(timer); resolve(value); };
      const observer = new MutationObserver(() => { if (done()) finish(performance.now() - start); });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true });
      const timer = setTimeout(() => finish(null), 5000);
      ${action};
    })`);

  const perform = (trigger, params) =>
    `abCommands.perform(1, ${JSON.stringify(trigger)}, ${JSON.stringify(params)})`;

  const row = (id) => `document.querySelector('#sidebar-tabs [data-tab-id="${id}"]')`;
  const selected = (id) =>
    `const row = ${row(id)}; return !!row && !!row.querySelector('.bg-white\\\\/20.opacity-100');`;

  const measure = async (condition, action, options = {}) => {
    const settle = options.settle ?? (options.loaded ? 900 : 250);
    const stop = monitor();
    const start = now();
    const loaded = options.loaded ? options.loaded(start) : null;
    const ui = await pageWait(condition, action);
    const content = loaded ? await Promise.race([loaded, sleep(5000).then(() => null)]) : undefined;
    await sleep(settle);
    return { ui, content, ...stop() };
  };

  const nextTabLoaded = (start) =>
    new Promise((resolve) => {
      const listener = (_event, wc) => {
        if (wc.session === electron.session.defaultSession && wc.getType() !== 'window') {
          electron.app.off('web-contents-created', listener);
        }
        wc.once('dom-ready', () => {
          if (wc.getURL().includes('/page/')) {
            electron.app.off('web-contents-created', listener);
            resolve(now() - start);
          }
        });
      };
      electron.app.on('web-contents-created', listener);
    });

  const openTabs = (desktopId) =>
    win()
      .getDesktop(desktopId)
      .tabs.filter(({ tab }) => !tab.isClosed)
      .map(({ tab }) => tab.id);

  const activate = async (id) => {
    await win().selectTab(id);
    await sleep(200);
  };

  const goTo = async (desktopId) => {
    win().selectDesktop(desktopId);
    await sleep(120);
  };

  const closeActive = async () => {
    for (const { tab } of win().tabs) {
      if (!tab.suspended && !tab.isClosed) await win().suspendTab(tab.id, { emit: false });
    }
    browser.eventsChannel.emit('window:tab-did-suspend', win());
    await sleep(300);
  };

  const scenarios = {
    openNewTabDialog: async () => {
      await sleep(1500);
      const stop = monitor();
      const start = now();
      win().openModal('new-tab');
      const { bw } = win().modal.modal;
      await new Promise((resolve) => bw.once('show', resolve));
      const ui = now() - start;
      await sleep(200);
      const result = { ui, ...stop() };
      win().modal.close();
      await sleep(120);
      return result;
    },
    openTab: async ({ port, round }) => {
      const url = `http://127.0.0.1:${port}/page/new-${Date.now()}`;
      const before = await win().webContents.executeJavaScript(
        `document.querySelectorAll('#sidebar-tabs [data-tab-id]').length`,
      );
      return measure(
        `const rows = document.querySelectorAll('#sidebar-tabs [data-tab-id]'); return rows.length > ${before};`,
        perform('new-tab', { query: url, partitionId: 'default' }),
        { loaded: nextTabLoaded },
      );
    },
    switchActiveTab: async ({ round }) => {
      const [a, b] = openTabs(1);
      if (round === 0) {
        await activate(a);
        await activate(b);
      }
      const target = win().selectedTab.tab.id === a ? b : a;
      return measure(selected(target), perform('select-tab', { tabId: target }));
    },
    suspendTab: async () => {
      const [a, b] = openTabs(1);
      await activate(a);
      await activate(b);
      return measure(
        `const row = ${row(b)}; return !!row && row.className.includes('opacity-50');`,
        perform('suspend-tab', { tabId: b }),
      );
    },
    resumeTab: async () => {
      const [a, b] = openTabs(1);
      await activate(a);
      if (!browser.getTab(b).tab.suspended) {
        await win().suspendTab(b);
        await sleep(200);
      }
      return measure(selected(b), perform('select-tab', { tabId: b }), { loaded: nextTabLoaded });
    },
    closeActiveTab: async () => {
      const ids = openTabs(6);
      await goTo(6);
      await activate(ids[0]);
      await activate(ids[1]);
      const result = await measure(
        `return !${row(ids[1])};`,
        perform('close-tab', { tabId: ids[1] }),
      );
      globalThis.__lastClosed = ids[1];
      return result;
    },
    reopenClosedTab: async () => {
      const id = globalThis.__lastClosed;
      const result = await measure(selected(id), perform('open-closed', { id: String(id) }), {
        loaded: nextTabLoaded,
      });
      await win().suspendTab(id);
      await sleep(120);
      return result;
    },
    closeSuspendedTab: async () => {
      const id = openTabs(6).at(-1);
      const result = await measure(`return !${row(id)};`, perform('close-tab', { tabId: id }));
      globalThis.__lastClosed = id;
      win().openClosedTab(id);
      await sleep(200);
      await win().suspendTab(id);
      await sleep(120);
      return result;
    },
    moveTabToDesktop: async ({ round }) => {
      const from = round % 2 === 0 ? 1 : 3;
      const to = from === 1 ? 3 : 1;
      const id = from === 1 ? openTabs(1)[0] : globalThis.__moved;
      globalThis.__moved = id;
      await activate(id);
      return measure(
        `return document.getElementById('sidebar-tabs').classList.contains('desktop${to}') && (() => { ${selected(id)} })();`,
        perform('move-tab', { tabId: id, targetId: `desktop-${to}` }),
      );
    },
    reorderTab: async () => {
      await goTo(2);
      const [a, b] = openTabs(2);
      return measure(
        `const rows = [...document.querySelectorAll('#sidebar-tabs [data-tab-id]')].map((r) => Number(r.dataset.tabId)); return rows.indexOf(${a}) > rows.indexOf(${b});`,
        perform('move-tab-to-position', {
          tabId: a,
          position: { kind: 'after-tab', targetTabId: b },
        }),
      );
    },
    switchDesktopActive: async ({ round }) => {
      if (round === 0) {
        await activate(openTabs(4)[0]);
        await activate(openTabs(5)[0]);
      }
      const target = win().selectedDesktop.id === 5 ? 4 : 5;
      return measure(
        `return document.getElementById('sidebar-tabs').classList.contains('desktop${target}');`,
        perform('select-desktop', { desktopId: target }),
      );
    },
    switchDesktopInactive: async ({ round }) => {
      if (round === 0) await closeActive();
      const target = win().selectedDesktop.id === 5 ? 4 : 5;
      return measure(
        `return document.getElementById('sidebar-tabs').classList.contains('desktop${target}');`,
        perform('select-desktop', { desktopId: target }),
      );
    },
    toggleSidebar: async () => measure(`return true;`, perform('toggle-sidebar', {})),
    suspendDesktop: async () => {
      const ids = openTabs(5);
      for (const id of ids) await activate(id);
      return measure(
        `const row = ${row(ids[0])}; return !!row && row.className.includes('opacity-50');`,
        perform('suspend-desktop', { desktopId: 5 }),
      );
    },
    saveSession: async () => {
      const stop = monitor();
      const start = now();
      browser.saveSession();
      const ui = now() - start;
      await sleep(200);
      return { ui, ...stop() };
    },
  };

  globalThis.__perf = {
    async prepare() {
      win().bw.showInactive();
      browser.setActiveWindowId(1);
      await sleep(1500);
    },
    async reset() {
      browser.setActiveWindowId(1);
      await goTo(1);
      await closeActive();
      browser.setActiveWindowId(1);
    },
    run: (name, args) => scenarios[name](args),
    names: Object.keys(scenarios),
  };
  return globalThis.__perf.names;
})();
