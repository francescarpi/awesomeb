import { expect, test, describe, vi } from 'vitest';

vi.mock('@ghostery/adblocker-content', () => ({ DOMMonitor: class {} }));

import { wrapScriptlet } from './adblocker';

describe('wrapScriptlet', () => {
  test('lets scriptlets that declare the same identifiers run one after another', () => {
    const scriptlet = 'class JSONPath {}; function safeSelf() { return 1; }';

    expect(() => new Function(scriptlet + scriptlet)()).toThrow(SyntaxError);
    expect(() => new Function(wrapScriptlet(scriptlet) + wrapScriptlet(scriptlet))()).not.toThrow();
  });

  test('swallows errors thrown by a scriptlet', () => {
    expect(() => new Function(wrapScriptlet('throw new Error("boom")'))()).not.toThrow();
  });
});
