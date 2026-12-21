import { expect, test, describe, vi, beforeEach } from 'vitest';
import { type IpcMainInvokeEvent } from 'electron';
import type { IWinDesConTab } from '~/types';
import fs from 'fs';
import os from 'os';
import path from 'path';

const getCredential = vi.fn();
const createCredential = vi.fn();
vi.mock('electron-webauthn', () => ({ getCredential, createCredential }));

const { deserialize, webauthGet, webauthCreate, isWebauthAvailable, isPublicSuffix } =
  await import('./webauth');

const event = {
  senderFrame: { origin: 'https://example.com', top: { origin: 'https://example.com' } },
} as unknown as IpcMainInvokeEvent;

const tabData = {
  window: { bw: { getNativeWindowHandle: () => Buffer.from([1]) } },
} as unknown as IWinDesConTab;

const b64 = (bytes: number[]) => ({ __b64: Buffer.from(bytes).toString('base64') });

describe('deserialize', () => {
  test('turns nested base64 markers into ArrayBuffers', () => {
    const out = deserialize({
      challenge: b64([1, 2, 3]),
      allowCredentials: [{ type: 'public-key', id: b64([4]) }],
      extensions: { prf: { eval: { first: b64([5, 6]) } } },
      rpId: 'example.com',
    }) as Record<string, any>;

    expect(out.challenge).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(out.challenge)]).toEqual([1, 2, 3]);
    expect([...new Uint8Array(out.allowCredentials[0].id)]).toEqual([4]);
    expect([...new Uint8Array(out.extensions.prf.eval.first)]).toEqual([5, 6]);
    expect(out.rpId).toBe('example.com');
  });
});

describe.runIf(process.platform === 'darwin')('webauth', () => {
  beforeEach(() => {
    getCredential.mockReset();
    createCredential.mockReset();
  });

  test('defaults rpId to the caller hostname', async () => {
    getCredential.mockResolvedValue({ success: true, data: { credentialId: 'x' } });
    const result = await webauthGet(event, tabData, { challenge: b64([1]) });

    expect(getCredential.mock.calls[0][0].rpId).toBe('example.com');
    expect(getCredential.mock.calls[0][1].topFrameOrigin).toBeUndefined();
    expect(result).toEqual({ ok: true, data: { credentialId: 'x' } });
  });

  test('keeps an explicit rpId', async () => {
    getCredential.mockResolvedValue({ success: true, data: {} });
    await webauthGet(event, tabData, { challenge: b64([1]), rpId: 'login.example.com' });

    expect(getCredential.mock.calls[0][0].rpId).toBe('login.example.com');
  });

  test('returns the DOMException name on failure', async () => {
    getCredential.mockResolvedValue({ success: false, error: 'NotAllowedError' });
    const result = await webauthGet(event, tabData, { challenge: b64([1]) });

    expect(result).toMatchObject({ ok: false, name: 'NotAllowedError' });
  });

  test('maps an excluded credential to InvalidStateError', async () => {
    createCredential.mockResolvedValue({ success: false, error: 'InvalidStateError' });
    const result = await webauthCreate(event, tabData, { challenge: b64([1]) });

    expect(result).toMatchObject({ ok: false, name: 'InvalidStateError' });
  });

  test('turns a thrown native error into NotAllowedError', async () => {
    getCredential.mockRejectedValue(new Error('objc bridge failed'));
    createCredential.mockRejectedValue(new Error('objc bridge failed'));

    expect(await webauthGet(event, tabData, { challenge: b64([1]) })).toMatchObject({
      ok: false,
      name: 'NotAllowedError',
    });
    expect(await webauthCreate(event, tabData, { challenge: b64([1]) })).toMatchObject({
      ok: false,
      name: 'NotAllowedError',
    });
  });

  test('turns a non-object payload into NotAllowedError', async () => {
    expect(await webauthGet(event, tabData, null)).toMatchObject({
      ok: false,
      name: 'NotAllowedError',
    });
  });

  test('is available only with an embedded provisioning profile', () => {
    const contents = fs.mkdtempSync(path.join(os.tmpdir(), 'webauth-'));
    const resources = path.join(contents, 'Resources');
    fs.mkdirSync(resources);
    const original = process.resourcesPath;
    Object.defineProperty(process, 'resourcesPath', { value: resources, configurable: true });

    try {
      expect(isWebauthAvailable()).toBe(false);
      fs.writeFileSync(path.join(contents, 'embedded.provisionprofile'), '');
      expect(isWebauthAvailable()).toBe(true);
    } finally {
      Object.defineProperty(process, 'resourcesPath', { value: original, configurable: true });
      fs.rmSync(contents, { recursive: true, force: true });
    }
  });
});

describe('isPublicSuffix', () => {
  test.each(['com', 'co.uk', 'github.io', 'vercel.app', 'blogspot.com'])(
    'treats %s as a public suffix',
    (domain) => {
      expect(isPublicSuffix(domain)).toBe(true);
    },
  );

  test.each(['example.com', 'example.co.uk', 'user.github.io', 'app.vercel.app'])(
    'treats %s as a registrable domain',
    (domain) => {
      expect(isPublicSuffix(domain)).toBe(false);
    },
  );
});
