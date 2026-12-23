import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { strToU8, zipSync } from 'fflate';
import { Extensions } from './extensions';
import { extensionIdFromPublicKey } from './crx';
import {
  buildUpdateCheckUrl,
  ExtensionUpdater,
  parseUpdateCheckResponse,
  UPDATE_CHECK_TIMEOUT_MS,
  type IExtensionUpdaterDeps,
} from './updates';
import { Browser, partitions } from '@/core';
import { userDataPath, extensionsPath } from '@/paths';

const ID_A = 'a'.repeat(32);
const ID_B = 'b'.repeat(32);
const FIVE_HOURS = 5 * 60 * 60 * 1000;

function varint(value: number): Buffer {
  const bytes: number[] = [];
  let v = value;
  while (v > 0x7f) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function field(fieldNumber: number, payload: Buffer): Buffer {
  return Buffer.concat([varint((fieldNumber << 3) | 2), varint(payload.length), payload]);
}

type TKeys = { publicDer: Buffer; privateKey: crypto.KeyObject };

function rsaKeyPair(): TKeys {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { publicDer: publicKey.export({ type: 'spki', format: 'der' }), privateKey };
}

function buildCrx3(zip: Buffer, keys: TKeys, tamper = false): Buffer {
  const crxId = crypto.createHash('sha256').update(keys.publicDer).digest().subarray(0, 16);
  const signedHeaderData = field(1, crxId);
  const lengthLE = Buffer.alloc(4);
  lengthLE.writeUInt32LE(signedHeaderData.length);
  const signedPayload = Buffer.concat([
    Buffer.from('CRX3 SignedData\x00', 'binary'),
    lengthLE,
    signedHeaderData,
    zip,
  ]);
  const signature = crypto.sign('sha256', signedPayload, keys.privateKey);
  if (tamper) signature[0] ^= 0xff;
  const proof = Buffer.concat([field(1, keys.publicDer), field(2, signature)]);
  const header = Buffer.concat([field(2, proof), field(10000, signedHeaderData)]);
  const prefix = Buffer.alloc(12);
  prefix.write('Cr24', 0, 'binary');
  prefix.writeUInt32LE(3, 4);
  prefix.writeUInt32LE(header.length, 8);
  return Buffer.concat([prefix, header, zip]);
}

function manifest(version: string, extra: Record<string, unknown> = {}) {
  return {
    manifest_version: 3,
    name: 'Store Ext',
    version,
    permissions: ['storage', 'tabs'],
    ...extra,
  };
}

function crxFor(keys: TKeys, data: Record<string, unknown>, tamper = false): Buffer {
  const zip = Buffer.from(
    zipSync({
      'manifest.json': strToU8(JSON.stringify(data)),
      'background.js': strToU8('console.log(1);'),
    }),
  );
  return buildCrx3(zip, keys, tamper);
}

function app(id: string, check: string): string {
  return `<app appid="${id}" cohort="1::" status="ok">${check}</app>`;
}

function gupdate(...apps: string[]): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0" server="prod">' +
    '<daystart elapsed_days="6000" elapsed_seconds="100"/>' +
    apps.join('') +
    '</gupdate>'
  );
}

function okCheck(version: string): string {
  return `<updatecheck codebase="https://clients2.googleusercontent.com/crx/blobs/x.crx" fp="1.abc" hash_sha256="abc" protocol="2.0" size="10" status="ok" version="${version}"/>`;
}

const NO_UPDATE = '<updatecheck status="noupdate"/>';

describe('buildUpdateCheckUrl', () => {
  test('requests an update check for every extension with its installed version', () => {
    const url = new URL(
      buildUpdateCheckUrl(
        [
          { id: ID_A, version: '1.0' },
          { id: ID_B, version: '2.3.4' },
        ],
        '130.0.6723.0',
      ),
    );

    expect(url.origin + url.pathname).toBe('https://clients2.google.com/service/update2/crx');
    expect(url.searchParams.get('response')).toBe('updatecheck');
    expect(url.searchParams.get('prodversion')).toBe('130.0.6723.0');
    expect(url.searchParams.get('acceptformat')).toBe('crx3');
    expect(url.searchParams.getAll('x')).toEqual([`id=${ID_A}&v=1.0&uc`, `id=${ID_B}&v=2.3.4&uc`]);
  });

  test.each([
    [{ id: 'not-an-id', version: '1.0' }, 'Invalid extension id: not-an-id'],
    [{ id: ID_A, version: '1.0&x=1' }, 'Invalid extension version: 1.0&x=1'],
  ])('rejects %o', (entry, message) => {
    expect(() => buildUpdateCheckUrl([entry], '130')).toThrow(message);
  });
});

describe('parseUpdateCheckResponse', () => {
  test('reads ok, noupdate and error results for multiple apps', () => {
    const result = parseUpdateCheckResponse(
      gupdate(
        app(ID_A, okCheck('1.2.3')),
        app(ID_B, NO_UPDATE),
        `<app appid="${'c'.repeat(32)}" status="error-unknownApplication"/>`,
        app('d'.repeat(32), '<updatecheck status="error-internal"/>'),
      ),
    );

    expect([...result.entries()]).toEqual([
      [ID_A, { status: 'ok', version: '1.2.3' }],
      [ID_B, { status: 'noupdate' }],
      ['c'.repeat(32), { status: 'error', reason: 'error-unknownApplication' }],
      ['d'.repeat(32), { status: 'error', reason: 'error-internal' }],
    ]);
  });

  test('accepts whitespace, single quotes and escaped attribute values', () => {
    const xml = `\n<gupdate protocol='2.0'>\n  <app appid='${ID_A}' status="ok">\n    <updatecheck status="ok" codebase="https://x/?a=1&amp;b=2" version='4.0'></updatecheck>\n  </app>\n</gupdate>\n`;
    expect([...parseUpdateCheckResponse(xml).entries()]).toEqual([
      [ID_A, { status: 'ok', version: '4.0' }],
    ]);
  });

  test.each([
    ['empty', ''],
    ['html', '<!doctype html><html><body>Sign in to Wi-Fi</body></html>'],
    ['plain text', 'not xml'],
    ['wrong root', `<response>${app(ID_A, NO_UPDATE)}</response>`],
    ['unclosed root', `<gupdate>${app(ID_A, NO_UPDATE)}`],
    ['mismatched tag', `<gupdate><app appid="${ID_A}" status="ok"></gupdate></app>`],
    ['trailing content', `${gupdate(app(ID_A, NO_UPDATE))}<gupdate/>`],
    ['text content', `<gupdate>hello${app(ID_A, NO_UPDATE)}</gupdate>`],
    ['doctype with entities', `<!DOCTYPE gupdate [<!ENTITY x "y">]>${gupdate()}`],
    ['comment', `<gupdate><!-- x -->${app(ID_A, NO_UPDATE)}</gupdate>`],
    ['cdata', `<gupdate><![CDATA[x]]></gupdate>`],
    ['unknown entity', `<gupdate><app appid="${ID_A}" status="&x;"/></gupdate>`],
    ['duplicate attribute', `<gupdate><app appid="${ID_A}" appid="${ID_B}"/></gupdate>`],
    ['invalid app id', gupdate(app('../../etc', NO_UPDATE))],
    ['duplicate app', gupdate(app(ID_A, NO_UPDATE), app(ID_A, okCheck('2.0')))],
    ['two update checks', gupdate(app(ID_A, NO_UPDATE + NO_UPDATE))],
    ['invalid version', gupdate(app(ID_A, okCheck('1.0-beta')))],
    ['missing version', gupdate(app(ID_A, '<updatecheck status="ok"/>'))],
    ['unquoted attribute', `<gupdate><app appid=${ID_A} status=ok/></gupdate>`],
  ])('rejects %s', (_name, xml) => {
    expect(() => parseUpdateCheckResponse(xml)).toThrow('Unexpected update response');
  });

  test.each([
    ['an unclosed attribute', () => `<gupdate a="${'x'.repeat(1_000_000)}`],
    ['a whitespace run in a tag', () => `<gupdate${' '.repeat(1_000_000)}`],
    ['many attributes without a closing bracket', () => `<gupdate ${'a="b" '.repeat(160_000)}`],
    ['open quotes', () => `<gupdate a='${'"'.repeat(1_000_000)}`],
    ['dangling equals', () => `<gupdate ${'a='.repeat(500_000)}`],
    ['an entity flood', () => `<gupdate a="${'&amp;'.repeat(200_000)}"/>`],
    ['bare ampersands', () => `<gupdate a="${'&'.repeat(1_000_000)}"/>`],
    ['an unterminated entity', () => `<gupdate a="&${'x'.repeat(1_000_000)}"/>`],
    ['deep nesting', () => '<a>'.repeat(330_000)],
    ['balanced deep nesting', () => '<a>'.repeat(150_000) + '</a>'.repeat(150_000)],
    ['a < flood', () => '<'.repeat(1_000_000)],
    ['an unclosed declaration', () => `<?xml${' a="b"'.repeat(160_000)}`],
    ['a whitespace run', () => ' '.repeat(1_000_000)],
  ])('handles %s in linear time', (_name, build) => {
    const xml = build();
    const start = performance.now();
    try {
      parseUpdateCheckResponse(xml);
    } catch (err) {
      expect(String(err)).toContain('Unexpected update response');
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('an app without an update check is an error result', () => {
    expect(parseUpdateCheckResponse(gupdate(app(ID_A, ''))).get(ID_A)).toEqual({
      status: 'error',
      reason: 'missing updatecheck',
    });
  });
});

function fakeSession() {
  const loaded = new Map<string, { id: string; path: string }>();
  const extensions = {
    getExtension: vi.fn((id: string) => loaded.get(id) ?? null),
    loadExtension: vi.fn(async (extPath: string) => {
      const data = JSON.parse(fs.readFileSync(path.join(extPath, 'manifest.json'), 'utf-8'));
      const id = extensionIdFromPublicKey(Buffer.from(data.key, 'base64'));
      const ext = { id, path: extPath };
      loaded.set(id, ext);
      return ext;
    }),
    removeExtension: vi.fn((id: string) => {
      loaded.delete(id);
    }),
    on: vi.fn(),
  };
  return { extensions, getStoragePath: () => '/tmp/fake-session', loaded };
}

function storeFile() {
  return path.join(userDataPath(), 'extensions.json');
}

function listTree(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  return (fs.readdirSync(root, { recursive: true }) as string[]).sort();
}

function stagingEntries(): string[] {
  return fs.readdirSync(userDataPath()).filter((name) => name.startsWith('extension-install-'));
}

function snapshot() {
  return {
    store: fs.existsSync(storeFile()) ? fs.readFileSync(storeFile(), 'utf-8') : null,
    tree: listTree(extensionsPath()),
    staging: stagingEntries(),
  };
}

function response(body: string | Buffer, status = 200): Response {
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), { status });
}

describe('ExtensionUpdater', () => {
  let browser: Browser;
  let sessions: ReturnType<typeof fakeSession>[];
  let extensions: Extensions;
  let keys: TKeys;
  let id: string;
  let checkXml: () => string | Promise<Response>;
  let crx: () => Buffer | Promise<Response>;
  let fetchFn: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;
  let online: boolean;

  function deps(): IExtensionUpdaterDeps {
    return { fetch: fetchFn, chromeVersion: '130.0.6723.0', isOnline: () => online };
  }

  function crxDownloads(): string[] {
    return fetchFn.mock.calls
      .map(([url]) => new URL(url))
      .filter((url) => url.searchParams.get('response') === 'redirect')
      .map((url) => url.searchParams.get('x') ?? '');
  }

  function resetSessionCalls() {
    for (const ses of sessions) {
      ses.extensions.loadExtension.mockClear();
      ses.extensions.removeExtension.mockClear();
    }
  }

  async function installStore(data: Record<string, unknown>) {
    await extensions.installFromCrx(crxFor(keys, data), id);
  }

  beforeEach(() => {
    fs.rmSync(storeFile(), { force: true });
    fs.rmSync(extensionsPath(), { recursive: true, force: true });
    browser = new Browser();
    sessions = [fakeSession(), fakeSession()];
    vi.spyOn(partitions, 'allForExtensions', 'get').mockReturnValue(
      sessions.map((ses) => ({ ses })) as never,
    );
    extensions = new Extensions(browser);
    keys = rsaKeyPair();
    id = extensionIdFromPublicKey(keys.publicDer);
    online = true;
    checkXml = () => gupdate(app(id, okCheck('1.1.0')));
    crx = () => crxFor(keys, manifest('1.1.0', { name: 'Store Ext v2' }));
    fetchFn = vi.fn(async (url: string) => {
      const kind = new URL(url).searchParams.get('response');
      const body = kind === 'updatecheck' ? checkXml() : crx();
      return body instanceof Promise ? body : response(body);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fs.rmSync(storeFile(), { force: true });
    fs.rmSync(extensionsPath(), { recursive: true, force: true });
  });

  test('installs a newer version with the same grants and keeps it enabled', async () => {
    await installStore(manifest('1.0.0'));
    resetSessionCalls();
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result).toEqual({ checked: [id], updated: [id], pending: [], failed: [] });
    expect(fs.readdirSync(path.join(extensionsPath(), id))).toEqual(['1.1.0']);
    expect(extensions.getExtension(id)).toMatchObject({
      enabled: true,
      source: 'webstore',
      manifest: { version: '1.1.0', name: 'Store Ext v2' },
    });
    for (const ses of sessions) {
      expect(ses.extensions.removeExtension).toHaveBeenCalledWith(id);
      expect(ses.loaded.get(id)?.path).toBe(path.join(extensionsPath(), id, '1.1.0'));
    }
    expect(crxDownloads()).toEqual([`id=${id}&uc`]);
    expect(stagingEntries()).toEqual([]);
    expect(updater.pending).toEqual([]);
  });

  test('a disabled extension is updated but stays disabled and unloaded', async () => {
    await installStore(manifest('1.0.0'));
    extensions.toggle(id);
    resetSessionCalls();
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result?.updated).toEqual([id]);
    expect(fs.readdirSync(path.join(extensionsPath(), id))).toEqual(['1.1.0']);
    expect(extensions.getExtension(id)).toMatchObject({
      enabled: false,
      manifest: { version: '1.1.0' },
    });
    for (const ses of sessions) {
      expect(ses.extensions.loadExtension).not.toHaveBeenCalled();
      expect(ses.loaded.has(id)).toBe(false);
    }
  });

  test('a newer version with fewer grants installs', async () => {
    await installStore(manifest('1.0.0', { host_permissions: ['https://a.com/*'] }));
    crx = () => crxFor(keys, manifest('1.1.0', { permissions: ['storage'] }));
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result?.updated).toEqual([id]);
    expect(extensions.getExtension(id)?.manifest).toMatchObject({
      version: '1.1.0',
      permissions: ['storage'],
    });
  });

  test('a newer version requesting more grants is kept pending and nothing changes', async () => {
    await installStore(manifest('1.0.0'));
    crx = () => crxFor(keys, manifest('1.1.0', { permissions: ['storage', 'tabs', 'history'] }));
    const before = snapshot();
    resetSessionCalls();
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result).toEqual({ checked: [id], updated: [], pending: [id], failed: [] });
    expect(updater.pending).toEqual([{ id, currentVersion: '1.0.0', version: '1.1.0' }]);
    expect(snapshot()).toEqual(before);
    for (const ses of sessions) {
      expect(ses.extensions.removeExtension).not.toHaveBeenCalled();
      expect(ses.loaded.get(id)?.path).toBe(path.join(extensionsPath(), id, '1.0.0'));
    }
  });

  test('a pending update is cleared once the server stops offering it', async () => {
    await installStore(manifest('1.0.0'));
    crx = () => crxFor(keys, manifest('1.1.0', { permissions: ['history'] }));
    const updater = new ExtensionUpdater(extensions, deps());
    await updater.checkNow();
    expect(updater.pending).toHaveLength(1);

    checkXml = () => gupdate(app(id, NO_UPDATE));
    await updater.checkNow();

    expect(updater.pending).toEqual([]);
  });

  test.each([
    ['noupdate', () => gupdate(app(ID_A, NO_UPDATE))],
    ['the same version', () => gupdate(app(ID_A, okCheck('1.0.0')))],
    ['an equal version with fewer parts', () => gupdate(app(ID_A, okCheck('1.0')))],
    ['an older version', () => gupdate(app(ID_A, okCheck('0.9.9')))],
    ['an error status', () => gupdate(app(ID_A, '<updatecheck status="error-internal"/>'))],
    ['no entry for the extension', () => gupdate()],
  ])('%s downloads and changes nothing', async (_name, xml) => {
    await installStore(manifest('1.0.0'));
    checkXml = () => xml().replaceAll(ID_A, id);
    const before = snapshot();
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result?.updated).toEqual([]);
    expect(crxDownloads()).toEqual([]);
    expect(snapshot()).toEqual(before);
  });

  test('a downloaded CRX that is not newer than the installed one is not installed', async () => {
    await installStore(manifest('1.0.0'));
    crx = () => crxFor(keys, manifest('1.0.0', { name: 'Same' }));
    const before = snapshot();
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result?.updated).toEqual([]);
    expect(snapshot()).toEqual(before);
    expect(extensions.getExtension(id)?.manifest.name).toBe('Store Ext');
  });

  test('unpacked extensions are never checked', async () => {
    const dir = path.join(extensionsPath(), 'local-ext', '1.0');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest('1.0')));
    extensions.refresh();
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result).toEqual({ checked: [], updated: [], pending: [], failed: [] });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  test('only store extensions are sent in the update check', async () => {
    await installStore(manifest('1.0.0'));
    extensions.toggle(id);
    const dir = path.join(extensionsPath(), 'local-ext', '1.0');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest('1.0')));
    extensions.refresh();
    checkXml = () => gupdate(app(id, NO_UPDATE));
    const updater = new ExtensionUpdater(extensions, deps());

    await updater.checkNow();

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const url = new URL(fetchFn.mock.calls[0][0]);
    expect(url.searchParams.getAll('x')).toEqual([`id=${id}&v=1.0.0&uc`]);
    expect(url.searchParams.get('prodversion')).toBe('130.0.6723.0');
  });

  test.each([
    ['the update check request fails', { check: () => Promise.reject(new Error('offline')) }],
    [
      'the update check returns an error status',
      { check: () => Promise.resolve(response('', 500)) },
    ],
    ['the update check is malformed', { check: () => '<html>portal</html>' }],
    ['the CRX download fails', { download: () => Promise.reject(new Error('reset')) }],
    ['the CRX download returns an error', { download: () => Promise.resolve(response('', 404)) }],
    ['the CRX signature is invalid', { download: 'tampered' }],
    ['the CRX belongs to another extension', { download: 'other-key' }],
    ['the CRX manifest is invalid', { download: 'bad-manifest' }],
  ])('nothing changes when %s', async (_name, scenario) => {
    await installStore(manifest('1.0.0'));
    const s = scenario as {
      check?: () => string | Promise<Response>;
      download?: (() => Promise<Response>) | string;
    };
    if (s.check) checkXml = s.check;
    if (s.download === 'tampered') {
      crx = () => crxFor(keys, manifest('1.1.0'), true);
    } else if (s.download === 'other-key') {
      const other = rsaKeyPair();
      crx = () => crxFor(other, manifest('1.1.0'));
    } else if (s.download === 'bad-manifest') {
      crx = () => crxFor(keys, { version: '1.1.0' });
    } else if (typeof s.download === 'function') {
      crx = s.download;
    }
    const before = snapshot();
    resetSessionCalls();
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result).toEqual({ checked: [id], updated: [], pending: [], failed: [id] });
    expect(snapshot()).toEqual(before);
    expect(updater.pending).toEqual([]);
    for (const ses of sessions) {
      expect(ses.extensions.removeExtension).not.toHaveBeenCalled();
      expect(ses.loaded.get(id)?.path).toBe(path.join(extensionsPath(), id, '1.0.0'));
    }
  });

  test('one failing extension does not stop the others', async () => {
    await installStore(manifest('1.0.0'));
    const otherKeys = rsaKeyPair();
    const otherId = extensionIdFromPublicKey(otherKeys.publicDer);
    await extensions.installFromCrx(crxFor(otherKeys, manifest('1.0.0')), otherId);
    checkXml = () => gupdate(app(id, okCheck('1.1.0')), app(otherId, okCheck('2.0')));
    fetchFn.mockImplementation(async (url: string) => {
      const parsed = new URL(url);
      if (parsed.searchParams.get('response') === 'updatecheck') {
        return response(checkXml() as string);
      }
      if (parsed.searchParams.get('x') === `id=${id}&uc`) throw new Error('reset');
      return response(crxFor(otherKeys, manifest('2.0')));
    });
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result?.failed).toEqual([id]);
    expect(result?.updated).toEqual([otherId]);
    expect(extensions.getExtension(id)?.manifest.version).toBe('1.0.0');
    expect(extensions.getExtension(otherId)?.manifest.version).toBe('2.0');
  });

  test('an extension that is being installed or uninstalled is skipped', async () => {
    await installStore(manifest('1.0.0'));
    vi.spyOn(extensions, 'isInstalling').mockReturnValue(true);
    const before = snapshot();
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result?.updated).toEqual([]);
    expect(crxDownloads()).toEqual([]);
    expect(snapshot()).toEqual(before);
  });

  test('offline skips the check without any request', async () => {
    await installStore(manifest('1.0.0'));
    online = false;
    const updater = new ExtensionUpdater(extensions, deps());

    expect(await updater.checkNow()).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  test('an extension with an invalid stored version does not block the others', async () => {
    await installStore(manifest('1.0.0'));
    const otherKeys = rsaKeyPair();
    const otherId = extensionIdFromPublicKey(otherKeys.publicDer);
    await extensions.installFromCrx(crxFor(otherKeys, manifest('1.0.0')), otherId);
    const stored = JSON.parse(fs.readFileSync(storeFile(), 'utf-8'));
    stored.extensions[otherId].manifest.version = '1.0-beta';
    fs.writeFileSync(storeFile(), JSON.stringify(stored));
    extensions = new Extensions(browser);
    checkXml = () => gupdate(app(id, okCheck('1.1.0')));
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result?.updated).toEqual([id]);
    expect(result?.failed).toEqual([]);
    expect(new URL(fetchFn.mock.calls[0][0]).searchParams.getAll('x')).toEqual([
      `id=${id}&v=1.0.0&uc`,
    ]);
    expect(extensions.getExtension(otherId)?.manifest.version).toBe('1.0-beta');
  });

  test('unrequested ids and the codebase are ignored', async () => {
    await installStore(manifest('1.0.0'));
    checkXml = () => gupdate(app(id, NO_UPDATE), app(ID_A, okCheck('9.0')));
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result).toEqual({ checked: [id], updated: [], pending: [], failed: [] });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(crxDownloads()).toEqual([]);

    checkXml = () => gupdate(app(id, okCheck('1.1.0')));
    await updater.checkNow();
    const hosts = fetchFn.mock.calls.map(([url]) => new URL(url).host);
    expect(hosts).not.toContain('clients2.googleusercontent.com');
    expect(crxDownloads()).toEqual([`id=${id}&uc`]);
  });

  describe('while the CRX is downloading', () => {
    let release: () => void;

    beforeEach(async () => {
      await installStore(manifest('1.0.0'));
      const next = crxFor(keys, manifest('1.1.0'));
      crx = () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(response(next));
        });
    });

    async function downloadStarted() {
      await vi.waitFor(() => expect(crxDownloads()).toHaveLength(1));
    }

    test('stop() prevents the install', async () => {
      const updater = new ExtensionUpdater(extensions, deps());
      const before = snapshot();

      const run = updater.checkNow();
      await downloadStarted();
      updater.stop();
      release();
      const result = await run;

      expect(result?.updated).toEqual([]);
      expect(extensions.getExtension(id)?.manifest.version).toBe('1.0.0');
      expect(snapshot()).toEqual(before);
      expect(stagingEntries()).toEqual([]);
    });

    test('toggling off keeps the update disabled and unloaded', async () => {
      const updater = new ExtensionUpdater(extensions, deps());

      const run = updater.checkNow();
      await downloadStarted();
      extensions.toggle(id);
      resetSessionCalls();
      release();
      const result = await run;

      expect(result?.updated).toEqual([id]);
      expect(extensions.getExtension(id)).toMatchObject({
        enabled: false,
        manifest: { version: '1.1.0' },
      });
      for (const ses of sessions) {
        expect(ses.extensions.loadExtension).not.toHaveBeenCalled();
        expect(ses.loaded.has(id)).toBe(false);
      }
    });

    test('uninstalling prevents a reinstall', async () => {
      const updater = new ExtensionUpdater(extensions, deps());

      const run = updater.checkNow();
      await downloadStarted();
      await extensions.uninstall(id);
      const before = snapshot();
      release();
      const result = await run;

      expect(result?.failed).toEqual([id]);
      expect(extensions.all).toEqual([]);
      expect(snapshot()).toEqual(before);
      expect(fs.existsSync(path.join(extensionsPath(), id))).toBe(false);
      expect(stagingEntries()).toEqual([]);
    });
  });

  test('an oversized streamed update response is cancelled early', async () => {
    await installStore(manifest('1.0.0'));
    let pulled = 0;
    const cancel = vi.fn();
    const chunk = new Uint8Array(64 * 1024).fill(32);
    checkXml = () =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              if (pulled >= 100 * 1024 * 1024) {
                controller.close();
                return;
              }
              pulled += chunk.length;
              controller.enqueue(chunk);
            },
            cancel,
          }),
        ),
      );
    const updater = new ExtensionUpdater(extensions, deps());

    const result = await updater.checkNow();

    expect(result).toEqual({ checked: [id], updated: [], pending: [], failed: [id] });
    expect(pulled).toBeLessThan(2 * 1024 * 1024);
    expect(cancel).toHaveBeenCalled();
  });

  test('a check while another one runs is skipped', async () => {
    await installStore(manifest('1.0.0'));
    let release!: (value: Response) => void;
    checkXml = () => new Promise<Response>((resolve) => (release = resolve));
    const updater = new ExtensionUpdater(extensions, deps());

    const first = updater.checkNow();
    expect(await updater.checkNow()).toBeNull();
    release(response(gupdate(app(id, NO_UPDATE))));

    expect(await first).toEqual({ checked: [id], updated: [], pending: [], failed: [] });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  describe('deadlines', () => {
    beforeEach(async () => {
      await installStore(manifest('1.0.0'));
      vi.useFakeTimers();
    });

    test('a stalled update check times out, releases the run and the next check proceeds', async () => {
      checkXml = () => new Promise<Response>(() => {});
      const before = snapshot();
      const updater = new ExtensionUpdater(extensions, deps());

      const first = updater.checkNow();
      await vi.advanceTimersByTimeAsync(UPDATE_CHECK_TIMEOUT_MS - 1);
      expect(await updater.checkNow()).toBeNull();
      await vi.advanceTimersByTimeAsync(1);

      expect(await first).toEqual({ checked: [id], updated: [], pending: [], failed: [id] });
      expect(snapshot()).toEqual(before);
      checkXml = () => gupdate(app(id, NO_UPDATE));
      expect(await updater.checkNow()).toEqual({
        checked: [id],
        updated: [],
        pending: [],
        failed: [],
      });
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    test('a stalled update check body is cancelled at the injected deadline', async () => {
      const cancel = vi.fn();
      checkXml = () =>
        Promise.resolve(new Response(new ReadableStream<Uint8Array>({ pull() {}, cancel })));
      const updater = new ExtensionUpdater(extensions, { ...deps(), checkTimeoutMs: 500 });

      const run = updater.checkNow();
      await vi.advanceTimersByTimeAsync(500);

      expect(await run).toEqual({ checked: [id], updated: [], pending: [], failed: [id] });
      expect(cancel).toHaveBeenCalled();
    });

    test('a stalled CRX download times out at the injected deadline and nothing changes', async () => {
      crx = () => new Promise<Response>(() => {});
      const before = snapshot();
      const updater = new ExtensionUpdater(extensions, { ...deps(), downloadTimeoutMs: 500 });

      const run = updater.checkNow();
      await vi.advanceTimersByTimeAsync(500);

      expect(await run).toEqual({ checked: [id], updated: [], pending: [], failed: [id] });
      expect(snapshot()).toEqual(before);
    });
  });

  describe('installFromCrx update option', () => {
    test('refuses to reinstall an extension uninstalled before the update is applied', async () => {
      await installStore(manifest('1.0.0'));
      await extensions.uninstall(id);
      const before = snapshot();

      await expect(
        extensions.installFromCrx(crxFor(keys, manifest('1.1.0')), id, undefined, {
          update: { fromVersion: '1.0.0' },
        }),
      ).rejects.toThrow(`Extension ${id} changed before the update could be applied`);

      expect(snapshot()).toEqual(before);
      expect(extensions.all).toEqual([]);
    });

    test('refuses when the installed version changed before the update is applied', async () => {
      await installStore(manifest('1.0.5'));
      const before = snapshot();

      await expect(
        extensions.installFromCrx(crxFor(keys, manifest('1.1.0')), id, undefined, {
          update: { fromVersion: '1.0.0' },
        }),
      ).rejects.toThrow(`Extension ${id} changed before the update could be applied`);

      expect(snapshot()).toEqual(before);
    });

    test('a new install without the option still starts enabled', async () => {
      const installed = await extensions.installFromCrx(crxFor(keys, manifest('1.0.0')), id);
      expect(installed).toMatchObject({ enabled: true, source: 'webstore' });
    });
  });

  describe('scheduler', () => {
    beforeEach(async () => {
      await installStore(manifest('1.0.0'));
      checkXml = () => gupdate(app(id, NO_UPDATE));
      vi.useFakeTimers();
    });

    function checks(): number {
      return fetchFn.mock.calls.filter(
        ([url]) => new URL(url).searchParams.get('response') === 'updatecheck',
      ).length;
    }

    test('first check after the initial delay, then every interval', async () => {
      const updater = new ExtensionUpdater(extensions, deps());
      updater.start();

      await vi.advanceTimersByTimeAsync(60_000 - 1);
      expect(checks()).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(checks()).toBe(1);
      await vi.advanceTimersByTimeAsync(FIVE_HOURS);
      expect(checks()).toBe(2);
      await vi.advanceTimersByTimeAsync(FIVE_HOURS);
      expect(checks()).toBe(3);

      updater.stop();
    });

    test('a tick while a check is still running is skipped', async () => {
      checkXml = () => new Promise<Response>(() => {});
      const updater = new ExtensionUpdater(extensions, deps());
      updater.start(1000, 2000);

      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(2000 * 3);

      expect(checks()).toBe(1);
      updater.stop();
    });

    test('stop clears every timer and later ticks do nothing', async () => {
      const updater = new ExtensionUpdater(extensions, deps());
      updater.start(1000, 2000);
      await vi.advanceTimersByTimeAsync(1000);
      expect(checks()).toBe(1);
      await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));

      updater.stop();

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(checks()).toBe(1);
    });

    test('stop before the first check prevents it', async () => {
      const updater = new ExtensionUpdater(extensions, deps());
      updater.start();
      updater.stop();

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(FIVE_HOURS * 2);
      expect(checks()).toBe(0);
    });

    test('a scheduled check that fails does not throw and the next tick still runs', async () => {
      checkXml = () => Promise.reject(new Error('offline'));
      const updater = new ExtensionUpdater(extensions, deps());
      updater.start(1000, 2000);

      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(2000);

      expect(checks()).toBe(2);
      updater.stop();
    });
  });
});
