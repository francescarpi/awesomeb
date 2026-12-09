import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { strToU8, zipSync } from 'fflate';
import { net, type IpcMainInvokeEvent } from 'electron';
import { EventEmitter } from 'events';
import log from 'electron-log';
import type Store from 'electron-store';
import { Extensions } from './extensions';
import { WebStore } from '@/core/webstore/webstore';
import { extensionIdFromPublicKey } from './crx';
import { Browser, partitions } from '@/core';
import { userDataPath, extensionsPath } from '@/paths';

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

function rsaKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { publicDer: publicKey.export({ type: 'spki', format: 'der' }), privateKey };
}

function buildCrx3(
  zip: Buffer,
  keys: { publicDer: Buffer; privateKey: crypto.KeyObject },
  tamper = false,
): Buffer {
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

function extensionZip(manifest: Record<string, unknown>): Buffer {
  return Buffer.from(
    zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'background.js': strToU8('console.log(1);'),
    }),
  );
}

function manifest(version = '1.0.0', extra: Record<string, unknown> = {}) {
  return { manifest_version: 3, name: 'Store Ext', version, description: 'From store', ...extra };
}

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

function readStore() {
  return fs.existsSync(storeFile()) ? fs.readFileSync(storeFile(), 'utf-8') : null;
}

function listTree(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  return (fs.readdirSync(root, { recursive: true }) as string[]).sort();
}

function stagingEntries(): string[] {
  return fs.readdirSync(userDataPath()).filter((name) => name.startsWith('extension-install-'));
}

describe('Extensions install from CRX', () => {
  let browser: Browser;
  let sessions: ReturnType<typeof fakeSession>[];

  beforeEach(() => {
    fs.rmSync(storeFile(), { force: true });
    fs.rmSync(extensionsPath(), { recursive: true, force: true });
    browser = new Browser();
    sessions = [fakeSession(), fakeSession()];
    vi.spyOn(partitions, 'allForExtensions', 'get').mockReturnValue(
      sessions.map((ses) => ({ ses })) as never,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(storeFile(), { force: true });
    fs.rmSync(extensionsPath(), { recursive: true, force: true });
  });

  test('installs into <id>/<version>, writes manifest.key, persists and loads everywhere', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    const emit = vi.spyOn(browser.eventsChannel, 'emit');

    const installed = await extensions.installFromCrx(
      buildCrx3(extensionZip(manifest('1.2.3')), keys),
      id,
    );

    const finalDir = path.join(extensionsPath(), id, '1.2.3');
    expect(listTree(path.join(extensionsPath(), id))).toEqual([
      '1.2.3',
      path.join('1.2.3', 'background.js'),
      path.join('1.2.3', 'manifest.json'),
    ]);
    const written = JSON.parse(fs.readFileSync(path.join(finalDir, 'manifest.json'), 'utf-8'));
    expect(written.key).toBe(keys.publicDer.toString('base64'));
    expect(installed).toMatchObject({
      id,
      manifestPath: finalDir,
      enabled: true,
      source: 'webstore',
      manifest: { name: 'Store Ext', version: '1.2.3', key: keys.publicDer.toString('base64') },
    });
    expect(extensions.getExtension(id)).toEqual(installed);
    expect(extensions.active.map((ext) => ext.id)).toEqual([id]);
    for (const ses of sessions) {
      expect(ses.extensions.loadExtension).toHaveBeenCalledWith(finalDir);
      expect(ses.loaded.has(id)).toBe(true);
    }
    expect(emit).toHaveBeenCalledWith('extensions:enabled-changed');
    expect(stagingEntries()).toEqual([]);
  });

  test('installs a manifest without description', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    const noDescription: Record<string, unknown> = manifest('2.0');
    delete noDescription.description;

    const installed = await extensions.installFromCrx(
      buildCrx3(extensionZip(noDescription), keys),
      id,
    );

    expect(installed.manifest.description).toBeUndefined();
    expect(() => extensions.refresh()).not.toThrow();
    expect(extensions.getExtension(id)).toMatchObject({ enabled: true, source: 'webstore' });
  });

  describe('rejections leave disk, store and sessions untouched', () => {
    async function expectRejected(crx: Buffer, expectedId: string, message: string | RegExp) {
      const extensions = new Extensions(browser);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const storeBefore = readStore();
      const treeBefore = listTree(extensionsPath());

      await expect(extensions.installFromCrx(crx, expectedId)).rejects.toThrow(message);

      expect(readStore()).toBe(storeBefore);
      expect(listTree(extensionsPath())).toEqual(treeBefore);
      expect(extensions.all).toEqual([]);
      expect(stagingEntries()).toEqual([]);
      expect(emit).not.toHaveBeenCalled();
      for (const ses of sessions) {
        expect(ses.extensions.loadExtension).not.toHaveBeenCalled();
      }
    }

    test('id mismatch', async () => {
      const keys = rsaKeyPair();
      await expectRejected(
        buildCrx3(extensionZip(manifest()), keys),
        'a'.repeat(32),
        'CRX id mismatch',
      );
    });

    test('invalid signature', async () => {
      const keys = rsaKeyPair();
      await expectRejected(
        buildCrx3(extensionZip(manifest()), keys, true),
        extensionIdFromPublicKey(keys.publicDer),
        'CRX signature is invalid',
      );
    });

    test('invalid manifest', async () => {
      const keys = rsaKeyPair();
      const invalid: Record<string, unknown> = manifest();
      delete invalid.name;
      await expectRejected(
        buildCrx3(extensionZip(invalid), keys),
        extensionIdFromPublicKey(keys.publicDer),
        'Invalid extension manifest',
      );
    });

    test('missing manifest', async () => {
      const keys = rsaKeyPair();
      const zip = Buffer.from(zipSync({ 'background.js': strToU8('1') }));
      await expectRejected(
        buildCrx3(zip, keys),
        extensionIdFromPublicKey(keys.publicDer),
        'Invalid extension manifest',
      );
    });

    test('unsafe version', async () => {
      const keys = rsaKeyPair();
      await expectRejected(
        buildCrx3(extensionZip(manifest('../../escape')), keys),
        extensionIdFromPublicKey(keys.publicDer),
        'Invalid extension manifest',
      );
    });

    test.each(['1.0.0.0.0', '01.0', '1.65536', '1..0', 'v1'])(
      'version %s rejected by Chrome',
      async (version) => {
        const keys = rsaKeyPair();
        await expectRejected(
          buildCrx3(extensionZip(manifest(version)), keys),
          extensionIdFromPublicKey(keys.publicDer),
          'Invalid extension manifest',
        );
      },
    );

    test.each([
      ['../evil.js', 'Unsafe archive entry: ../evil.js'],
      ['/abs.js', 'Unsafe archive entry: /abs.js'],
      ['background.js/x', 'Conflicting archive entry: background.js'],
    ])('archive entry %s', async (entry, message) => {
      const keys = rsaKeyPair();
      const zip = Buffer.from(
        zipSync({
          'manifest.json': strToU8(JSON.stringify(manifest())),
          'background.js': strToU8('1'),
          [entry]: strToU8('x'),
        }),
      );
      await expectRejected(buildCrx3(zip, keys), extensionIdFromPublicKey(keys.publicDer), message);
    });
  });

  test('reinstall replaces the previous version instead of duplicating', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);

    await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
    const updated = await extensions.installFromCrx(
      buildCrx3(extensionZip(manifest('1.1.0', { name: 'Store Ext v2' })), keys),
      id,
    );

    expect(fs.readdirSync(path.join(extensionsPath(), id))).toEqual(['1.1.0']);
    expect(extensions.all).toHaveLength(1);
    expect(updated.manifest.name).toBe('Store Ext v2');
    for (const ses of sessions) {
      expect(ses.extensions.removeExtension).toHaveBeenCalledWith(id);
      expect(ses.loaded.get(id)?.path).toBe(path.join(extensionsPath(), id, '1.1.0'));
    }
  });

  test('reinstalling the same version replaces its content', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    const finalDir = path.join(extensionsPath(), id, '1.0.0');

    await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
    fs.writeFileSync(path.join(finalDir, 'stale.js'), 'stale');
    await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);

    expect(fs.readdirSync(finalDir).sort()).toEqual(['background.js', 'manifest.json']);
    expect(extensions.all).toHaveLength(1);
    expect(stagingEntries()).toEqual([]);
  });

  test('a failed move restores the previous version, store and sessions', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    const finalDir = path.join(extensionsPath(), id, '1.0.0');
    await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
    const storeBefore = readStore();
    const treeBefore = listTree(path.join(extensionsPath(), id));
    const originalRename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (String(to) === finalDir && String(from).endsWith('content')) {
        throw new Error('disk full');
      }
      originalRename(from, to);
    });

    await expect(
      extensions.installFromCrx(
        buildCrx3(extensionZip(manifest('1.0.0', { name: 'Broken' })), keys),
        id,
      ),
    ).rejects.toThrow('disk full');

    expect(readStore()).toBe(storeBefore);
    expect(listTree(path.join(extensionsPath(), id))).toEqual(treeBefore);
    expect(JSON.parse(fs.readFileSync(path.join(finalDir, 'manifest.json'), 'utf-8')).name).toBe(
      'Store Ext',
    );
    expect(stagingEntries()).toEqual([]);
    for (const ses of sessions) {
      expect(ses.loaded.get(id)?.path).toBe(finalDir);
    }
  });

  test('a failed rollback keeps the previous version recoverable in staging', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    const finalDir = path.join(extensionsPath(), id, '1.0.0');
    await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
    const originalRename = fs.renameSync;
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (String(to) === finalDir) {
        throw new Error('busy');
      }
      originalRename(from, to);
    });

    await expect(
      extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id),
    ).rejects.toThrow('busy');

    const recovered = stagingEntries().map((entry) =>
      path.join(userDataPath(), entry, 'previous', 'manifest.json'),
    );
    expect(recovered.filter((file) => fs.existsSync(file))).toHaveLength(1);
    for (const entry of stagingEntries()) {
      fs.rmSync(path.join(userDataPath(), entry), { recursive: true, force: true });
    }
  });

  describe('a failed store write', () => {
    function failStoreWrites(extensions: Extensions) {
      const store = (extensions as unknown as { _store: Store })._store;
      return vi.spyOn(store, 'set').mockImplementation(() => {
        throw new Error('store write failed');
      });
    }

    test.each([true, false])(
      'after an update keeps the previous version (enabled: %s)',
      async (enabled) => {
        const keys = rsaKeyPair();
        const id = extensionIdFromPublicKey(keys.publicDer);
        const extensions = new Extensions(browser);
        const previousDir = path.join(extensionsPath(), id, '1.0.0');
        await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
        if (!enabled) extensions.toggle(id);
        const storeBefore = readStore();
        const treeBefore = listTree(path.join(extensionsPath(), id));
        const emit = vi.spyOn(browser.eventsChannel, 'emit');
        for (const ses of sessions) ses.extensions.loadExtension.mockClear();
        failStoreWrites(extensions);

        await expect(
          extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.1.0')), keys), id),
        ).rejects.toThrow('store write failed');

        expect(readStore()).toBe(storeBefore);
        expect(listTree(path.join(extensionsPath(), id))).toEqual(treeBefore);
        expect(extensions.getExtension(id)).toMatchObject({
          enabled,
          manifestPath: previousDir,
          manifest: { version: '1.0.0' },
        });
        expect(stagingEntries()).toEqual([]);
        expect(emit).not.toHaveBeenCalledWith('extensions:installed', id);
        for (const ses of sessions) {
          if (enabled) {
            expect(ses.extensions.loadExtension).toHaveBeenCalledWith(previousDir);
            expect(ses.loaded.get(id)?.path).toBe(previousDir);
          } else {
            expect(ses.extensions.loadExtension).not.toHaveBeenCalled();
            expect(ses.loaded.has(id)).toBe(false);
          }
        }
      },
    );

    test('after a same-version reinstall restores the replaced folder', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const finalDir = path.join(extensionsPath(), id, '1.0.0');
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const storeBefore = readStore();
      const treeBefore = listTree(path.join(extensionsPath(), id));
      failStoreWrites(extensions);

      await expect(
        extensions.installFromCrx(
          buildCrx3(extensionZip(manifest('1.0.0', { name: 'Broken' })), keys),
          id,
        ),
      ).rejects.toThrow('store write failed');

      expect(readStore()).toBe(storeBefore);
      expect(listTree(path.join(extensionsPath(), id))).toEqual(treeBefore);
      expect(JSON.parse(fs.readFileSync(path.join(finalDir, 'manifest.json'), 'utf-8')).name).toBe(
        'Store Ext',
      );
      expect(stagingEntries()).toEqual([]);
      for (const ses of sessions) {
        expect(ses.loaded.get(id)?.path).toBe(finalDir);
      }
    });

    test('after a same-version reinstall keeps the backup when the new folder cannot be removed', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const finalDir = path.join(extensionsPath(), id, '1.0.0');
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      failStoreWrites(extensions);
      const originalRm = fs.rmSync;
      vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
        if (String(target) === finalDir) throw new Error('locked');
        originalRm(target, options);
      });
      const error = vi.spyOn(log.scope('Extensions'), 'error');

      await expect(
        extensions.installFromCrx(
          buildCrx3(extensionZip(manifest('1.0.0', { name: 'Broken' })), keys),
          id,
        ),
      ).rejects.toThrow('store write failed');

      const staging = stagingEntries();
      expect(staging).toHaveLength(1);
      const backup = path.join(userDataPath(), staging[0], 'previous', 'manifest.json');
      expect(JSON.parse(fs.readFileSync(backup, 'utf-8')).name).toBe('Store Ext');
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining('Could not roll back'),
        expect.any(Error),
      );
      expect(error).toHaveBeenCalledWith(expect.stringContaining(staging[0]));
      vi.mocked(fs.rmSync).mockRestore();
      fs.rmSync(path.join(userDataPath(), staging[0]), { recursive: true, force: true });
    });

    test('on a fresh install leaves nothing installed', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const storeBefore = readStore();
      failStoreWrites(extensions);

      await expect(
        extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id),
      ).rejects.toThrow('store write failed');

      expect(readStore()).toBe(storeBefore);
      expect(listTree(path.join(extensionsPath(), id))).toEqual([]);
      expect(extensions.all).toEqual([]);
      expect(stagingEntries()).toEqual([]);
      for (const ses of sessions) {
        expect(ses.extensions.loadExtension).not.toHaveBeenCalled();
      }
    });
  });

  test('a failed removal of an old version still completes the update', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    const oldDir = path.join(extensionsPath(), id, '1.0.0');
    const newDir = path.join(extensionsPath(), id, '1.1.0');
    await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
    const originalRm = fs.rmSync;
    vi.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
      if (String(target) === oldDir) throw new Error('locked');
      originalRm(target, options);
    });
    const error = vi.spyOn(log.scope('Extensions'), 'error');

    const updated = await extensions.installFromCrx(
      buildCrx3(extensionZip(manifest('1.1.0')), keys),
      id,
    );

    expect(updated).toMatchObject({ manifestPath: newDir, manifest: { version: '1.1.0' } });
    expect(JSON.parse(readStore() ?? '{}').extensions[id]).toMatchObject({
      manifestPath: newDir,
      manifest: { version: '1.1.0' },
    });
    expect(fs.readdirSync(path.join(extensionsPath(), id)).sort()).toEqual(['1.0.0', '1.1.0']);
    expect(error).toHaveBeenCalledWith(expect.stringContaining(oldDir), expect.any(Error));
    expect(stagingEntries()).toEqual([]);
    for (const ses of sessions) {
      expect(ses.loaded.get(id)?.path).toBe(newDir);
    }
  });

  test('a concurrent install of the same id is rejected', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);

    const [first, second] = await Promise.allSettled([
      extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0')), keys), id),
      extensions.installFromCrx(buildCrx3(extensionZip(manifest('2.0')), keys), id),
    ]);

    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({ status: 'rejected' });
    expect(String((second as PromiseRejectedResult).reason)).toMatch('already being installed');
    expect(fs.readdirSync(path.join(extensionsPath(), id))).toEqual(['1.0']);
  });

  test('installFromWebStore downloads with net.fetch and verifies the expected id', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const crx = buildCrx3(extensionZip(manifest('3.0.0')), keys);
    const fetchSpy = vi
      .spyOn(net, 'fetch')
      .mockResolvedValue(new Response(new Uint8Array(crx)) as never);
    const extensions = new Extensions(browser);

    const installed = await extensions.installFromWebStore(id);

    const url = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(url.searchParams.get('x')).toBe(`id=${id}&uc`);
    expect(url.searchParams.get('prodversion')).toBe(String(process.versions.chrome));
    expect(installed).toMatchObject({ id, enabled: true, source: 'webstore' });
    expect(fetchSpy.mock.calls[0][1]).toEqual({ signal: expect.any(AbortSignal) });
  });

  test('the update check passes its abort signal to net.fetch', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    await extensions.installFromCrx(buildCrx3(extensionZip(manifest('3.0.0')), keys), id);
    const fetchSpy = vi
      .spyOn(net, 'fetch')
      .mockResolvedValue(new Response('<gupdate protocol="2.0"></gupdate>') as never);
    Object.assign(net, { isOnline: () => true });
    try {
      await extensions.updater.checkNow();
    } finally {
      delete (net as { isOnline?: unknown }).isOnline;
    }

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][1]).toEqual({ signal: expect.any(AbortSignal) });
  });

  describe('confirmed manifest', () => {
    function snapshot() {
      return { store: readStore(), tree: listTree(extensionsPath()), staging: stagingEntries() };
    }

    async function expectMismatch(
      confirmed: Record<string, unknown>,
      packaged: Record<string, unknown>,
    ) {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const before = snapshot();

      await expect(
        extensions.installFromCrx(buildCrx3(extensionZip(packaged), keys), id, confirmed),
      ).rejects.toThrow('Extension manifest does not match the confirmed install');

      expect(snapshot()).toEqual(before);
      expect(extensions.all).toEqual([]);
      expect(emit).not.toHaveBeenCalled();
      for (const ses of sessions) {
        expect(ses.extensions.loadExtension).not.toHaveBeenCalled();
      }
    }

    test('a CRX granting more than what was confirmed is rejected and changes nothing', async () => {
      await expectMismatch(
        manifest('1.0.0', { permissions: ['storage'] }),
        manifest('1.0.0', {
          permissions: ['storage', 'history'],
          host_permissions: ['<all_urls>'],
        }),
      );
    });

    test.each([
      ['manifest_version', { manifest_version: 3 }, { manifest_version: 2 }],
      ['optional_permissions', {}, { optional_permissions: ['downloads'] }],
      [
        'optional_host_permissions',
        { optional_host_permissions: ['https://a.com/*'] },
        { optional_host_permissions: ['https://b.com/*'] },
      ],
      [
        'content script matches',
        { content_scripts: [{ matches: ['https://a.com/*'], js: ['a.js'] }] },
        { content_scripts: [{ matches: ['https://a.com/*', '<all_urls>'], js: ['a.js'] }] },
      ],
      ['fewer permissions', { permissions: ['tabs', 'history'] }, { permissions: ['tabs'] }],
    ])('a different %s is rejected', async (_name, confirmed, packaged) => {
      await expectMismatch(manifest('1.0.0', confirmed), manifest('1.0.0', packaged));
    });

    test('the same grants in a different order install', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const confirmed = {
        permissions: ['tabs', 'storage'],
        host_permissions: ['https://a.com/*', 'https://b.com/*'],
        content_scripts: [{ matches: ['https://a.com/*', 'https://c.com/*'], js: ['a.js'] }],
        version: '1.0.0',
        name: 'Store Ext',
        manifest_version: 3,
      };
      const packaged = manifest('1.0.0', {
        content_scripts: [{ js: ['a.js'], matches: ['https://c.com/*', 'https://a.com/*'] }],
        host_permissions: ['https://b.com/*', 'https://a.com/*'],
        permissions: ['storage', 'tabs'],
      });

      const installed = await extensions.installFromCrx(
        buildCrx3(extensionZip(packaged), keys),
        id,
        confirmed,
      );

      expect(installed).toMatchObject({ id, enabled: true, source: 'webstore' });
    });

    test('installFromWebStore checks the downloaded CRX against the confirmed manifest', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const crx = buildCrx3(extensionZip(manifest('1.0.0', { permissions: ['history'] })), keys);
      vi.spyOn(net, 'fetch').mockResolvedValue(new Response(new Uint8Array(crx)) as never);
      const extensions = new Extensions(browser);

      await expect(extensions.installFromWebStore(id, manifest('1.0.0'))).rejects.toThrow(
        'Extension manifest does not match the confirmed install',
      );
      expect(extensions.all).toEqual([]);
    });
  });

  test('install and toggle emit id-specific events', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    const emit = vi.spyOn(browser.eventsChannel, 'emit');

    await extensions.installFromCrx(buildCrx3(extensionZip(manifest()), keys), id);
    expect(emit).toHaveBeenCalledWith('extensions:installed', id);

    extensions.toggle(id);
    expect(emit).toHaveBeenCalledWith('extensions:toggled', id, false);
  });

  test('toggle during an in-flight install rejects and changes nothing', async () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    const extensions = new Extensions(browser);
    await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
    const emit = vi.spyOn(browser.eventsChannel, 'emit');

    const install = extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.1.0')), keys), id);
    expect(() => extensions.toggle(id)).toThrow(`Extension ${id} is being installed`);
    expect(() =>
      extensions.toggle(id, {
        enabled: false,
        expectSource: 'webstore',
        expectManifestPath: path.join(extensionsPath(), id, '1.0.0'),
      }),
    ).toThrow(`Extension ${id} is being installed`);
    expect(emit).not.toHaveBeenCalledWith('extensions:toggled', id, expect.anything());
    await install;

    expect(extensions.getExtension(id)).toMatchObject({
      enabled: true,
      manifest: { version: '1.1.0' },
    });
    for (const ses of sessions) {
      expect(ses.loaded.get(id)?.path).toBe(path.join(extensionsPath(), id, '1.1.0'));
    }
  });

  describe('uninstall', () => {
    function uninstallEntries(): string[] {
      return fs
        .readdirSync(userDataPath())
        .filter((name) => name.startsWith('extension-uninstall-'));
    }

    function removeUninstallEntries() {
      for (const entry of uninstallEntries()) {
        fs.rmSync(path.join(userDataPath(), entry), { recursive: true, force: true });
      }
    }

    beforeEach(removeUninstallEntries);
    afterEach(removeUninstallEntries);

    test('removes the folder and store entry, unloads everywhere and emits events', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest()), keys), id);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');

      await extensions.uninstall(id);

      expect(fs.existsSync(path.join(extensionsPath(), id))).toBe(false);
      expect(extensions.getExtension(id)).toBeNull();
      expect(JSON.parse(readStore() ?? '{}').extensions).toEqual({});
      for (const ses of sessions) {
        expect(ses.extensions.removeExtension).toHaveBeenCalledWith(id);
        expect(ses.loaded.has(id)).toBe(false);
      }
      expect(emit).toHaveBeenCalledWith('extensions:uninstalled', id, 'webstore');
      expect(emit).toHaveBeenCalledWith('extensions:enabled-changed');
      expect(uninstallEntries()).toEqual([]);
    });

    test('removes an unpacked extension', async () => {
      const dir = path.join(extensionsPath(), 'local-ext', '1.0');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest('1.0')));
      const extensions = new Extensions(browser);
      extensions.refresh();
      expect(extensions.getExtension('local-ext')).toMatchObject({ source: 'unpacked' });
      const emit = vi.spyOn(browser.eventsChannel, 'emit');

      await extensions.uninstall('local-ext');

      expect(emit).toHaveBeenCalledWith('extensions:uninstalled', 'local-ext', 'unpacked');
      expect(fs.existsSync(path.join(extensionsPath(), 'local-ext'))).toBe(false);
      expect(extensions.all).toEqual([]);
      extensions.refresh();
      expect(extensions.all).toEqual([]);
    });

    test('an unknown id changes nothing', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest()), keys), id);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const storeBefore = readStore();
      const treeBefore = listTree(extensionsPath());
      for (const ses of sessions) ses.extensions.removeExtension.mockClear();

      await expect(extensions.uninstall('b'.repeat(32))).rejects.toThrow(
        `Extension ${'b'.repeat(32)} not found`,
      );

      expect(readStore()).toBe(storeBefore);
      expect(listTree(extensionsPath())).toEqual(treeBefore);
      expect(emit).not.toHaveBeenCalled();
      for (const ses of sessions) {
        expect(ses.extensions.removeExtension).not.toHaveBeenCalled();
        expect(ses.loaded.has(id)).toBe(true);
      }
    });

    test('a dotted id is not resolved as a path into another entry', async () => {
      const dir = path.join(extensionsPath(), 'abc', '1.0');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest('1.0')));
      const extensions = new Extensions(browser);
      extensions.refresh();
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const storeBefore = readStore();
      const treeBefore = listTree(extensionsPath());

      expect(extensions.getExtension('abc.manifest')).toBeNull();
      expect(extensions.getExtension('abc.manifest.name')).toBeNull();
      expect(extensions.toggle('abc.manifest')).toBeNull();
      await expect(extensions.uninstall('abc.manifest')).rejects.toThrow(
        'Extension abc.manifest not found',
      );

      expect(readStore()).toBe(storeBefore);
      expect(listTree(extensionsPath())).toEqual(treeBefore);
      expect(emit).not.toHaveBeenCalled();
    });

    test.each(['constructor', '__proto__', 'toString'])(
      'an inherited key %s is not an extension',
      (id) => {
        const extensions = new Extensions(browser);
        expect(extensions.getExtension(id)).toBeNull();
      },
    );

    test('an extension in a dotted folder can be toggled and uninstalled', async () => {
      const dir = path.join(extensionsPath(), 'my.ext', '1.0');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest('1.0')));
      const extensions = new Extensions(browser);
      extensions.refresh();

      expect(extensions.getExtension('my.ext')).toMatchObject({ id: 'my.ext', enabled: false });
      expect(extensions.toggle('my.ext')).toMatchObject({ id: 'my.ext', enabled: true });
      expect(extensions.getExtension('my.ext')?.enabled).toBe(true);

      await extensions.uninstall('my.ext');

      expect(fs.existsSync(path.join(extensionsPath(), 'my.ext'))).toBe(false);
      expect(extensions.getExtension('my.ext')).toBeNull();
      expect(JSON.parse(readStore() ?? '{}').extensions).toEqual({});
    });

    test('a failed temporary folder creation unloads nothing and keeps the entry', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest()), keys), id);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const storeBefore = readStore();
      const treeBefore = listTree(extensionsPath());
      for (const ses of sessions) ses.extensions.removeExtension.mockClear();
      vi.spyOn(fs, 'mkdtempSync').mockImplementation(() => {
        throw new Error('no space');
      });

      await expect(extensions.uninstall(id)).rejects.toThrow('no space');

      expect(readStore()).toBe(storeBefore);
      expect(listTree(extensionsPath())).toEqual(treeBefore);
      expect(emit).not.toHaveBeenCalled();
      expect(extensions.isInstalling(id)).toBe(false);
      for (const ses of sessions) {
        expect(ses.extensions.removeExtension).not.toHaveBeenCalled();
        expect(ses.loaded.has(id)).toBe(true);
      }
    });

    test('a failed folder removal keeps the store entry and reloads the extension', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest()), keys), id);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const storeBefore = readStore();
      const treeBefore = listTree(extensionsPath());
      vi.spyOn(fs, 'renameSync').mockImplementation(() => {
        throw new Error('busy');
      });

      await expect(extensions.uninstall(id)).rejects.toThrow('busy');

      expect(readStore()).toBe(storeBefore);
      expect(listTree(extensionsPath())).toEqual(treeBefore);
      expect(emit.mock.calls.map(([name]) => name)).not.toContain('extensions:uninstalled');
      expect(uninstallEntries()).toEqual([]);
      for (const ses of sessions) {
        expect(ses.loaded.has(id)).toBe(true);
      }
    });

    test.each([true, false])(
      'a failed store write restores the folder and keeps the entry (enabled: %s)',
      async (enabled) => {
        const keys = rsaKeyPair();
        const id = extensionIdFromPublicKey(keys.publicDer);
        const extensions = new Extensions(browser);
        const finalDir = path.join(extensionsPath(), id, '1.0.0');
        await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
        if (!enabled) extensions.toggle(id);
        const storeBefore = readStore();
        const treeBefore = listTree(extensionsPath());
        const emit = vi.spyOn(browser.eventsChannel, 'emit');
        for (const ses of sessions) ses.extensions.loadExtension.mockClear();
        const store = (extensions as unknown as { _store: Store })._store;
        vi.spyOn(store, 'set').mockImplementation(() => {
          throw new Error('store write failed');
        });

        await expect(extensions.uninstall(id)).rejects.toThrow('store write failed');

        expect(readStore()).toBe(storeBefore);
        expect(listTree(extensionsPath())).toEqual(treeBefore);
        expect(extensions.getExtension(id)).toMatchObject({ enabled, manifestPath: finalDir });
        expect(uninstallEntries()).toEqual([]);
        expect(extensions.isInstalling(id)).toBe(false);
        expect(emit.mock.calls.map(([name]) => name)).not.toContain('extensions:uninstalled');
        for (const ses of sessions) {
          if (enabled) {
            expect(ses.extensions.loadExtension).toHaveBeenCalledWith(finalDir);
            expect(ses.loaded.get(id)?.path).toBe(finalDir);
          } else {
            expect(ses.extensions.loadExtension).not.toHaveBeenCalled();
            expect(ses.loaded.has(id)).toBe(false);
          }
        }
      },
    );

    test('a failed store write keeps the trash folder when the folder cannot be moved back', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const extensionDir = path.join(extensionsPath(), id);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const storeBefore = readStore();
      const store = (extensions as unknown as { _store: Store })._store;
      vi.spyOn(store, 'set').mockImplementation(() => {
        throw new Error('store write failed');
      });
      const originalRename = fs.renameSync;
      vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        if (String(to) === extensionDir) throw new Error('busy');
        originalRename(from, to);
      });
      const error = vi.spyOn(log.scope('Extensions'), 'error');

      await expect(extensions.uninstall(id)).rejects.toThrow('store write failed');

      expect(readStore()).toBe(storeBefore);
      const trash = uninstallEntries();
      expect(trash).toHaveLength(1);
      expect(
        fs.existsSync(path.join(userDataPath(), trash[0], 'content', '1.0.0', 'manifest.json')),
      ).toBe(true);
      expect(error).toHaveBeenCalledWith(expect.stringContaining(trash[0]), expect.any(Error));
    });

    test.each([
      ['source', (dir: string) => ({ expectSource: 'unpacked' as const, expectManifestPath: dir })],
      [
        'manifestPath',
        (dir: string) => ({
          expectSource: 'webstore' as const,
          expectManifestPath: path.join(path.dirname(dir), '2.0.0'),
        }),
      ],
    ])('an unexpected %s changes nothing', async (_name, expected) => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const finalDir = path.join(extensionsPath(), id, '1.0.0');
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const storeBefore = readStore();
      const treeBefore = listTree(extensionsPath());
      for (const ses of sessions) ses.extensions.removeExtension.mockClear();

      await expect(extensions.uninstall(id, expected(finalDir))).rejects.toThrow(
        `Extension ${id} changed before it could be uninstalled`,
      );

      expect(readStore()).toBe(storeBefore);
      expect(listTree(extensionsPath())).toEqual(treeBefore);
      expect(uninstallEntries()).toEqual([]);
      expect(extensions.isInstalling(id)).toBe(false);
      expect(emit).not.toHaveBeenCalled();
      for (const ses of sessions) {
        expect(ses.extensions.removeExtension).not.toHaveBeenCalled();
        expect(ses.loaded.has(id)).toBe(true);
      }
    });

    test('the expected source and manifestPath uninstall when they match', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const finalDir = path.join(extensionsPath(), id, '1.0.0');
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);

      await extensions.uninstall(id, { expectSource: 'webstore', expectManifestPath: finalDir });

      expect(fs.existsSync(path.join(extensionsPath(), id))).toBe(false);
      expect(extensions.getExtension(id)).toBeNull();
    });
  });

  describe('toggle expectations', () => {
    test.each([
      ['source', (dir: string) => ({ expectSource: 'unpacked' as const, expectManifestPath: dir })],
      [
        'manifestPath',
        (dir: string) => ({
          expectSource: 'webstore' as const,
          expectManifestPath: path.join(path.dirname(dir), '2.0.0'),
        }),
      ],
    ])('an unexpected %s changes nothing', async (_name, expected) => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const finalDir = path.join(extensionsPath(), id, '1.0.0');
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const storeBefore = readStore();
      for (const ses of sessions) ses.extensions.removeExtension.mockClear();

      expect(() => extensions.toggle(id, { enabled: false, ...expected(finalDir) })).toThrow(
        `Extension ${id} changed before it could be enabled or disabled`,
      );

      expect(readStore()).toBe(storeBefore);
      expect(extensions.isInstalling(id)).toBe(false);
      expect(emit).not.toHaveBeenCalled();
      for (const ses of sessions) {
        expect(ses.extensions.removeExtension).not.toHaveBeenCalled();
        expect(ses.loaded.has(id)).toBe(true);
      }
    });

    test('matching expectations toggle', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      const finalDir = path.join(extensionsPath(), id, '1.0.0');
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');

      expect(
        extensions.toggle(id, {
          enabled: false,
          expectSource: 'webstore',
          expectManifestPath: finalDir,
        }),
      ).toMatchObject({ id, enabled: false });

      expect(extensions.getExtension(id)?.enabled).toBe(false);
      expect(emit).toHaveBeenCalledWith('extensions:toggled', id, false);
      for (const ses of sessions) expect(ses.loaded.has(id)).toBe(false);
    });

    test('a desired state already reached changes nothing', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      const storeBefore = readStore();

      expect(extensions.toggle(id, { enabled: true })).toMatchObject({ id, enabled: true });

      expect(readStore()).toBe(storeBefore);
      expect(emit).not.toHaveBeenCalled();
      for (const ses of sessions) expect(ses.loaded.has(id)).toBe(true);
    });

    test('without expectations a store install is still toggled', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);

      expect(extensions.toggle(id)).toMatchObject({ id, enabled: false });
      expect(extensions.toggle(id)).toMatchObject({ id, enabled: true });
    });
  });

  describe('Web Store completeInstall', () => {
    const STORE_URL = 'https://chromewebstore.google.com/detail/sample';
    const storeSession = { name: 'default' };

    function storeEvent(senderId: number) {
      const sender = Object.assign(new EventEmitter(), { id: senderId, session: storeSession });
      return { sender, senderFrame: { url: STORE_URL } } as unknown as IpcMainInvokeEvent;
    }

    test('does not replace an extension installed by another approval meanwhile', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const crx = buildCrx3(extensionZip(manifest('1.0.0')), keys);
      vi.spyOn(net, 'fetch').mockImplementation(
        async () => new Response(new Uint8Array(crx)) as never,
      );
      const extensions = new Extensions(browser);
      const webstore = new WebStore(
        extensions,
        { isPrivateSession: () => false, isExtensionSession: () => true },
        {
          confirmUninstall: async () => true,
          confirmSetEnabled: async () => true,
          confirmInstall: async () => true,
          installPrompt: () => null,
          respondInstallPrompt: () => false,
          targets: () => [],
        },
      );
      const details = { id, manifest: JSON.stringify(manifest('1.0.0')) };
      expect(await webstore.beginInstall(storeEvent(1), details)).toEqual({ value: '' });
      expect(await webstore.beginInstall(storeEvent(2), details)).toEqual({ value: '' });
      expect(await webstore.completeInstall(storeEvent(1), id)).toEqual({});
      extensions.toggle(id);
      const storeBefore = readStore();
      const treeBefore = listTree(extensionsPath());
      const emit = vi.spyOn(browser.eventsChannel, 'emit');
      for (const ses of sessions) {
        ses.extensions.loadExtension.mockClear();
        ses.extensions.removeExtension.mockClear();
      }

      expect(await webstore.completeInstall(storeEvent(2), id)).toEqual({
        value: 'already_installed',
        error: `Extension ${id} is already installed`,
      });

      expect(readStore()).toBe(storeBefore);
      expect(listTree(extensionsPath())).toEqual(treeBefore);
      expect(extensions.getExtension(id)?.enabled).toBe(false);
      expect(emit).not.toHaveBeenCalled();
      expect(stagingEntries()).toEqual([]);
      for (const ses of sessions) {
        expect(ses.extensions.loadExtension).not.toHaveBeenCalled();
        expect(ses.extensions.removeExtension).not.toHaveBeenCalled();
      }
    });

    test('management.uninstall leaves a folder selected by Refresh during confirmation', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const manualDir = path.join(extensionsPath(), id, '2.0.0');
      const webstore = new WebStore(
        extensions,
        { isPrivateSession: () => false, isExtensionSession: () => true },
        {
          confirmUninstall: async () => {
            fs.mkdirSync(manualDir, { recursive: true });
            fs.writeFileSync(
              path.join(manualDir, 'manifest.json'),
              JSON.stringify({ ...manifest('2.0.0'), key: keys.publicDer.toString('base64') }),
            );
            extensions.refresh();
            return true;
          },
          confirmSetEnabled: async () => true,
          confirmInstall: async () => true,
          installPrompt: () => null,
          respondInstallPrompt: () => false,
          targets: () => [],
        },
      );
      for (const ses of sessions) ses.extensions.removeExtension.mockClear();

      expect(await webstore.uninstall(storeEvent(1), id, {})).toEqual({
        error: `Failed to find extension with id ${id}.`,
      });

      expect(extensions.getExtension(id)).toMatchObject({
        source: 'unpacked',
        manifestPath: manualDir,
      });
      expect(fs.readdirSync(path.join(extensionsPath(), id)).sort()).toEqual(['1.0.0', '2.0.0']);
      for (const ses of sessions) {
        expect(ses.extensions.removeExtension).not.toHaveBeenCalled();
        expect(ses.loaded.has(id)).toBe(true);
      }
    });

    function setEnabledStore(extensions: Extensions, onConfirm: () => Promise<void>) {
      return new WebStore(
        extensions,
        { isPrivateSession: () => false, isExtensionSession: () => true },
        {
          confirmUninstall: async () => true,
          confirmSetEnabled: async () => {
            await onConfirm();
            return true;
          },
          confirmInstall: async () => true,
          installPrompt: () => null,
          respondInstallPrompt: () => false,
          targets: () => [],
        },
      );
    }

    test('management.setEnabled leaves a version installed by an update during confirmation', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const updatedDir = path.join(extensionsPath(), id, '1.1.0');
      const webstore = setEnabledStore(extensions, async () => {
        await extensions.installFromCrx(
          buildCrx3(extensionZip(manifest('1.1.0')), keys),
          id,
          undefined,
          { update: { fromVersion: '1.0.0' } },
        );
      });
      const emit = vi.spyOn(browser.eventsChannel, 'emit');

      expect(await webstore.setEnabled(storeEvent(1), id, false)).toEqual({
        error: `Failed to find extension with id ${id}.`,
      });

      expect(extensions.getExtension(id)).toMatchObject({
        enabled: true,
        source: 'webstore',
        manifestPath: updatedDir,
      });
      expect(emit).not.toHaveBeenCalledWith('extensions:toggled', id, expect.anything());
      for (const ses of sessions) expect(ses.loaded.get(id)?.path).toBe(updatedDir);
    });

    test('management.setEnabled leaves a folder selected by Refresh during confirmation', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      extensions.toggle(id);
      const manualDir = path.join(extensionsPath(), id, '2.0.0');
      const webstore = setEnabledStore(extensions, async () => {
        fs.mkdirSync(manualDir, { recursive: true });
        fs.writeFileSync(
          path.join(manualDir, 'manifest.json'),
          JSON.stringify({ ...manifest('2.0.0'), key: keys.publicDer.toString('base64') }),
        );
        extensions.refresh();
      });
      const emit = vi.spyOn(browser.eventsChannel, 'emit');

      expect(await webstore.setEnabled(storeEvent(1), id, true)).toEqual({
        error: `Failed to find extension with id ${id}.`,
      });

      expect(extensions.getExtension(id)).toMatchObject({
        enabled: false,
        source: 'unpacked',
        manifestPath: manualDir,
      });
      expect(emit).not.toHaveBeenCalledWith('extensions:toggled', id, expect.anything());
      for (const ses of sessions) expect(ses.loaded.has(id)).toBe(false);
    });

    test('management.setEnabled toggles the confirmed install when it is unchanged', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);
      const webstore = setEnabledStore(extensions, async () => {});

      expect(await webstore.setEnabled(storeEvent(1), id, false)).toEqual({});

      expect(extensions.getExtension(id)?.enabled).toBe(false);
      for (const ses of sessions) expect(ses.loaded.has(id)).toBe(false);
    });

    test('an internal reinstall without requireAbsent still replaces the extension', async () => {
      const keys = rsaKeyPair();
      const id = extensionIdFromPublicKey(keys.publicDer);
      const extensions = new Extensions(browser);
      await extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id);

      await expect(
        extensions.installFromCrx(buildCrx3(extensionZip(manifest('1.0.0')), keys), id, undefined, {
          requireAbsent: true,
        }),
      ).rejects.toThrow(`Extension ${id} is already installed`);
      const reinstalled = await extensions.installFromCrx(
        buildCrx3(extensionZip(manifest('1.1.0')), keys),
        id,
      );

      expect(reinstalled.manifest.version).toBe('1.1.0');
    });
  });
});
