import { describe, it, expect } from 'vitest';
import { isInternalPagePath, resolveUiFile, withUiTheme } from './protocols.helpers';

describe('withUiTheme', () => {
  it('replaces the theme of the html element', () => {
    const html = '<!doctype html><html lang="en" data-theme="cupcake"><head></head></html>';
    expect(withUiTheme(html, 'dark')).toBe(
      '<!doctype html><html lang="en" data-theme="dark"><head></head></html>',
    );
  });

  it('only touches the html element', () => {
    const html = '<html data-theme="cupcake"><body><div data-theme="cupcake"></div></body></html>';
    expect(withUiTheme(html, 'night')).toBe(
      '<html data-theme="night"><body><div data-theme="cupcake"></div></body></html>',
    );
  });

  it('leaves documents without a theme attribute unchanged', () => {
    const html = '<html lang="en"><body data-theme="cupcake"></body></html>';
    expect(withUiTheme(html, 'dark')).toBe(html);
  });
});

describe('isInternalPagePath', () => {
  it.each([
    '/',
    '',
    '/_astro/settings.abc123.js',
    '/_astro/fonts/inter.woff2',
    '/settings/index.html',
  ])('serves %s to the settings page', (pathname) => {
    expect(isInternalPagePath('settings', pathname)).toBe(true);
  });

  it.each([
    '/request-permission/index.html',
    '/bookmarks/index.html',
    '/welcome/index.html',
    '/settings/../debug/index.html',
    '/_astro/..\\secret',
    '/index.html',
  ])('does not serve %s to the settings page', (pathname) => {
    expect(isInternalPagePath('settings', pathname)).toBe(false);
  });
});

describe('resolveUiFile', () => {
  it.each([
    ['/window/', 'window/index.html'],
    ['/window/index.html', 'window/index.html'],
    ['/request-permission/', 'request-permission/index.html'],
    ['/_astro/window.BxY-z_1.js', '_astro/window.BxY-z_1.js'],
    ['/_astro/fonts/inter-latin.woff2', '_astro/fonts/inter-latin.woff2'],
  ])('serves %s from %s', (pathname, file) => {
    expect(resolveUiFile(pathname)).toBe(file);
  });

  it.each([
    '/',
    '/window',
    '/window/other.html',
    '/../main/index.js',
    '/_astro/../../main/index.js',
    '/_astro/%2e%2e/main/index.js',
    '/_astro/..\\main',
    '/Window/',
  ])('refuses %s', (pathname) => {
    expect(resolveUiFile(pathname)).toBeNull();
  });

  it('serves only the listed pages when a list is given', () => {
    expect(resolveUiFile('/extension-popup-failed/', ['extension-popup-failed'])).toBe(
      'extension-popup-failed/index.html',
    );
    expect(resolveUiFile('/window/', ['extension-popup-failed'])).toBeNull();
    expect(resolveUiFile('/_astro/a.js', ['extension-popup-failed'])).toBe('_astro/a.js');
  });
});
