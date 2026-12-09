import { beforeEach, describe, expect, test } from 'vitest';
import type { JSDOM } from 'jsdom';
import { rewriteChromeLabels, toAwesomeBLabel, watchChromeLabels } from './labels';

let dom: JSDOM;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  const { JSDOM } = await import('jsdom');
  dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
});

describe('toAwesomeBLabel', () => {
  test.each([
    ['Add to Chrome', 'Add to AwesomeB'],
    ['Remove from Chrome', 'Remove from AwesomeB'],
    ['Añadir a Chrome', 'Añadir a AwesomeB'],
    ['Quitar de Chrome', 'Quitar de AwesomeB'],
    ['Afegeix a Chrome', 'Afegeix a AwesomeB'],
    ['Suprimeix de Chrome', 'Suprimeix de AwesomeB'],
    ['  Add to Chrome\n', '  Add to AwesomeB\n'],
  ])('rewrites %j', (label, expected) => {
    expect(toAwesomeBLabel(label)).toBe(expected);
  });

  test.each(['Chrome', 'Get Chrome', 'Add to Chrome now', 'Works with Chrome', 'Add to AwesomeB'])(
    'leaves %j untouched',
    (label) => {
      expect(toAwesomeBLabel(label)).toBeUndefined();
    },
  );
});

describe('rewriteChromeLabels', () => {
  test('rewrites button text and accessible labels', () => {
    const { document } = dom.window;
    document.body.innerHTML =
      '<button aria-label="Add to Chrome" title="Add to Chrome"><span>Add to Chrome</span></button>' +
      '<p>Works with Chrome</p>';

    rewriteChromeLabels(document);

    const button = document.querySelector('button')!;
    expect(button.textContent).toBe('Add to AwesomeB');
    expect(button.getAttribute('aria-label')).toBe('Add to AwesomeB');
    expect(button.getAttribute('title')).toBe('Add to AwesomeB');
    expect(document.querySelector('p')!.textContent).toBe('Works with Chrome');
  });
});

describe('watchChromeLabels', () => {
  test('rewrites labels already in the page', () => {
    const { document } = dom.window;
    document.body.innerHTML = '<button>Añadir a Chrome</button>';

    watchChromeLabels(document);

    expect(document.querySelector('button')!.textContent).toBe('Añadir a AwesomeB');
  });

  test('rewrites buttons rendered later', async () => {
    const { document } = dom.window;
    watchChromeLabels(document);

    const button = document.createElement('button');
    button.innerHTML = '<span>Add to Chrome</span>';
    document.body.append(button);
    await flush();

    expect(button.textContent).toBe('Add to AwesomeB');
  });

  test('rewrites labels changed after install and uninstall', async () => {
    const { document } = dom.window;
    document.body.innerHTML =
      '<button aria-label="Add to Chrome"><span>Add to Chrome</span></button>';
    watchChromeLabels(document);
    const button = document.querySelector('button')!;

    button.querySelector('span')!.firstChild!.textContent = 'Remove from Chrome';
    button.setAttribute('aria-label', 'Remove from Chrome');
    await flush();

    expect(button.textContent).toBe('Remove from AwesomeB');
    expect(button.getAttribute('aria-label')).toBe('Remove from AwesomeB');
  });
});
