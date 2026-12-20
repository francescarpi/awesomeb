import { describe, it, expect } from 'vitest';
import { withUiTheme } from './protocols.helpers';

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
