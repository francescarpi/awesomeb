import { c, card, cardRow, h, Renderer, type VNode } from '../vdom';
import type { IBookmarksImportResult, IBookmarksImportSource } from '~/types';

const FILE_ID = 'file';
const RESULT_KEYS = {
  'no-access': 'pages:bookmarksImport.noAccess',
  error: 'pages:bookmarksImport.error',
} as const;

interface IFeedback {
  status: IBookmarksImportResult['status'];
  text: string;
}

export async function renderBookmarksImport(containerId: string): Promise<void> {
  const t = await abI18n.t({}, [
    { key: 'pages:bookmarksImport.action' },
    { key: 'pages:bookmarksImport.importing' },
    { key: 'pages:bookmarksImport.fromFile' },
    { key: 'pages:bookmarksImport.nothingNew' },
    { key: 'pages:bookmarksImport.error' },
    { key: 'pages:bookmarksImport.noAccess' },
    { key: 'pages:bookmarksImport.openSettings' },
  ]);
  const sources = await abBookmarks.importSources();
  const feedback = new Map<string, IFeedback>();
  let importing: string | null = null;

  const renderer = new Renderer(render()).render(containerId);

  async function describe(result: IBookmarksImportResult): Promise<string> {
    if (result.status === 'canceled') return '';
    if (result.status !== 'ok') return t[RESULT_KEYS[result.status]];
    if (result.added === 0) return t['pages:bookmarksImport.nothingNew'];
    const key = 'pages:bookmarksImport.added';
    return (await abI18n.t({}, [{ key, params: { count: result.added } }]))[key];
  }

  async function run(id: string, action: () => Promise<IBookmarksImportResult>) {
    if (importing) return;
    importing = id;
    feedback.delete(id);
    renderer.update(render());

    const result = await action().catch((): IBookmarksImportResult => ({ status: 'error' }));
    const text = await describe(result);
    if (text) feedback.set(id, { status: result.status, text });
    importing = null;
    renderer.update(render());
  }

  function renderRow(
    id: string,
    label: string,
    detail: string | null,
    action: () => Promise<IBookmarksImportResult>,
  ): VNode {
    const result = feedback.get(id);

    return cardRow(
      { class: 'flex-nowrap' },
      h(
        'div',
        { class: 'flex-1 min-w-0 flex flex-col gap-0.5' },
        h(
          'span',
          { class: 'text-[13px] font-medium truncate' },
          detail ? `${label} · ${detail}` : label,
        ),
        result
          ? h(
              'span',
              {
                role: 'status',
                class: c('text-xs', result.status === 'ok' ? 'text-base-content/70' : 'text-error'),
              },
              result.text,
            )
          : null,
        result?.status === 'no-access'
          ? h(
              'button',
              {
                class: 'self-start text-xs underline cursor-pointer',
                onclick: () => abBookmarks.openDiskAccessSettings(),
              },
              t['pages:bookmarksImport.openSettings'],
            )
          : null,
      ),
      h(
        'button',
        {
          class: 'btn btn-sm shrink-0 bg-base-300 border-base-content/10 text-base-content',
          'aria-label': `${t['pages:bookmarksImport.action']}: ${label} ${detail ?? ''}`.trim(),
          disabled: importing !== null,
          onclick: () => run(id, action),
        },
        importing === id ? t['pages:bookmarksImport.importing'] : t['pages:bookmarksImport.action'],
      ),
    );
  }

  function render(): VNode {
    return card(
      null,
      ...sources.map(({ id, browser, profile }: IBookmarksImportSource) =>
        renderRow(id, browser, profile, () => abBookmarks.importFrom(id)),
      ),
      renderRow(FILE_ID, t['pages:bookmarksImport.fromFile'], null, () => abBookmarks.importFile()),
    );
  }
}

export async function dialogImportBookmarks(): Promise<void> {
  const t = await abI18n.t({}, [
    { key: 'pages:bookmarksImport.close' },
    { key: 'pages:bookmarksImport.title' },
    { key: 'pages:bookmarksImport.desc' },
  ]);

  const dialog = Object.assign(document.createElement('dialog'), { className: 'modal' });
  const modalBox = Object.assign(document.createElement('div'), {
    className: 'modal-box flex flex-col gap-4',
  });
  const title = Object.assign(document.createElement('h2'), {
    className: 'text-[15px] font-semibold',
    textContent: t['pages:bookmarksImport.title'],
  });
  const description = Object.assign(document.createElement('p'), {
    className: 'text-[13px] text-base-content/60',
    textContent: t['pages:bookmarksImport.desc'],
  });
  const sources = Object.assign(document.createElement('div'), {
    id: 'bookmarks-import-sources',
  });
  const close = Object.assign(document.createElement('button'), {
    className: 'btn btn-sm self-end',
    textContent: t['pages:bookmarksImport.close'],
    onclick: () => dialog.close(),
  });

  modalBox.append(title, description, sources, close);
  dialog.append(modalBox);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();

  await renderBookmarksImport(sources.id);
}
