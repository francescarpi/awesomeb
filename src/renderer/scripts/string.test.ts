import { describe, it, expect } from 'vitest';
import { renderHighlighted } from './string';

function render(str: string, ranges?: Array<[number, number]>): string {
  const el = document.createElement('p');
  renderHighlighted(el, str, ranges);
  return el.innerHTML;
}

describe('renderHighlighted', () => {
  it('should add mark to single range', () => {
    expect(render('hola mundo', [[0, 2]])).toBe('<mark>ho</mark>la mundo');
  });

  it('should add marks to multiple ranges', () => {
    expect(
      render('hola mundo', [
        [0, 2],
        [5, 10],
      ]),
    ).toBe('<mark>ho</mark>la <mark>mundo</mark>');
  });

  it('should handle adjacent ranges', () => {
    expect(
      render('hello', [
        [0, 2],
        [2, 5],
      ]),
    ).toBe('<mark>he</mark><mark>llo</mark>');
  });

  it('should handle empty or missing ranges', () => {
    expect(render('hello', [])).toBe('hello');
    expect(render('hello')).toBe('hello');
  });

  it('should handle ranges out of order', () => {
    expect(
      render('hello world', [
        [6, 11],
        [0, 5],
      ]),
    ).toBe('<mark>hello</mark> <mark>world</mark>');
  });

  it('should clamp overlapping and out of bounds ranges', () => {
    expect(
      render('hello', [
        [0, 3],
        [2, 9],
      ]),
    ).toBe('<mark>hel</mark><mark>lo</mark>');
  });

  it('should render markup in the text as plain text', () => {
    const el = document.createElement('p');
    renderHighlighted(el, '<img src=x onerror="alert(1)">', [[0, 4]]);
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent).toBe('<img src=x onerror="alert(1)">');
    expect(el.querySelectorAll('mark')).toHaveLength(1);
  });
});
