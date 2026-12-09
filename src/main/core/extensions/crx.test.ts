import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { zipSync, strToU8 } from 'fflate';
import {
  buildCrxDownloadUrl,
  CRX_DOWNLOAD_TIMEOUT_MS,
  MAX_CRX_BYTES,
  downloadCrx,
  extensionIdFromPublicKey,
  extractCrxZip,
  parseCrx,
} from './crx';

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

function crxIdBytes(publicDer: Buffer): Buffer {
  return crypto.createHash('sha256').update(publicDer).digest().subarray(0, 16);
}

function crxPrefix(headerLength: number): Buffer {
  const prefix = Buffer.alloc(12);
  prefix.write('Cr24', 0, 'binary');
  prefix.writeUInt32LE(3, 4);
  prefix.writeUInt32LE(headerLength, 8);
  return prefix;
}

function buildCrx3(
  zip: Buffer,
  options: {
    publicDer: Buffer;
    privateKey: crypto.KeyObject;
    signedIdOf?: Buffer;
    crxId?: Buffer;
    proofField?: number;
  },
): Buffer {
  const signedHeaderData = field(
    1,
    options.crxId ?? crxIdBytes(options.signedIdOf ?? options.publicDer),
  );
  const lengthLE = Buffer.alloc(4);
  lengthLE.writeUInt32LE(signedHeaderData.length);
  const signedPayload = Buffer.concat([
    Buffer.from('CRX3 SignedData\x00', 'binary'),
    lengthLE,
    signedHeaderData,
    zip,
  ]);
  const signature = crypto.sign('sha256', signedPayload, options.privateKey);
  const proof = Buffer.concat([field(1, options.publicDer), field(2, signature)]);
  const header = Buffer.concat([
    field(options.proofField ?? 2, proof),
    field(10000, signedHeaderData),
  ]);
  return Buffer.concat([crxPrefix(header.length), header, zip]);
}

function sampleZip(entries: Record<string, string> = {}): Buffer {
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify({ name: 'Sample', version: '1.2.3' })),
    'js/background.js': strToU8('console.log(1);'),
  };
  for (const [name, content] of Object.entries(entries)) {
    files[name] = strToU8(content);
  }
  return Buffer.from(zipSync(files));
}

describe('extensionIdFromPublicKey', () => {
  test('maps the first 16 bytes of the key hash to the a-p alphabet', () => {
    const { publicDer } = rsaKeyPair();
    const id = extensionIdFromPublicKey(publicDer);
    const expected = [...crxIdBytes(publicDer).toString('hex')]
      .map((c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16)))
      .join('');
    expect(id).toBe(expected);
    expect(id).toMatch(/^[a-p]{32}$/);
  });
});

describe('parseCrx', () => {
  test('returns id, public key and zip of a valid signed CRX3', () => {
    const keys = rsaKeyPair();
    const zip = sampleZip();
    const result = parseCrx(buildCrx3(zip, keys));
    expect(result.id).toBe(extensionIdFromPublicKey(keys.publicDer));
    expect(result.publicKey.equals(keys.publicDer)).toBe(true);
    expect(result.zip.equals(zip)).toBe(true);
  });

  test('accepts a CRX whose id matches the expected id', () => {
    const keys = rsaKeyPair();
    const id = extensionIdFromPublicKey(keys.publicDer);
    expect(parseCrx(buildCrx3(sampleZip(), keys), id).id).toBe(id);
  });

  test('rejects a CRX whose id differs from the expected id', () => {
    const keys = rsaKeyPair();
    expect(() => parseCrx(buildCrx3(sampleZip(), keys), 'a'.repeat(32))).toThrow('CRX id mismatch');
  });

  test('rejects a CRX whose archive was tampered with', () => {
    const keys = rsaKeyPair();
    const crx = buildCrx3(sampleZip(), keys);
    crx[crx.length - 30] ^= 0xff;
    expect(() => parseCrx(crx)).toThrow('CRX signature is invalid');
  });

  test('rejects a CRX signed by a key that does not match the declared id', () => {
    const keys = rsaKeyPair();
    const other = rsaKeyPair();
    const crx = buildCrx3(sampleZip(), { ...keys, signedIdOf: other.publicDer });
    expect(() => parseCrx(crx)).toThrow('CRX signature is invalid');
  });

  test('rejects data without the Cr24 magic', () => {
    expect(() => parseCrx(Buffer.from('PK\x03\x04not a crx'))).toThrow('Not a CRX file');
  });

  test('rejects CRX versions other than 3', () => {
    const crx = Buffer.alloc(16);
    crx.write('Cr24', 0, 'binary');
    crx.writeUInt32LE(2, 4);
    expect(() => parseCrx(crx)).toThrow('Unsupported CRX version 2');
  });

  test('accepts a valid ECDSA proof', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const publicDer = publicKey.export({ type: 'spki', format: 'der' });
    const crx = buildCrx3(sampleZip(), { publicDer, privateKey, proofField: 3 });
    expect(parseCrx(crx).id).toBe(extensionIdFromPublicKey(publicDer));
  });

  test('rejects an RSA key placed in the ECDSA proof field', () => {
    const keys = rsaKeyPair();
    const crx = buildCrx3(sampleZip(), { ...keys, proofField: 3 });
    expect(() => parseCrx(crx)).toThrow('CRX signature is invalid');
  });

  test.each([15, 17])('rejects a crx_id of %i bytes', (length) => {
    const keys = rsaKeyPair();
    const crx = buildCrx3(sampleZip(), { ...keys, crxId: Buffer.alloc(length, 1) });
    expect(() => parseCrx(crx)).toThrow('CRX signature is invalid');
  });

  test('rejects a CRX without signed header data', () => {
    const keys = rsaKeyPair();
    const header = field(2, Buffer.concat([field(1, keys.publicDer), field(2, Buffer.alloc(256))]));
    expect(() => parseCrx(Buffer.concat([crxPrefix(header.length), header, sampleZip()]))).toThrow(
      'CRX signature is invalid',
    );
  });

  test('rejects a CRX with no proofs', () => {
    const header = field(10000, field(1, crxIdBytes(rsaKeyPair().publicDer)));
    expect(() => parseCrx(Buffer.concat([crxPrefix(header.length), header]))).toThrow(
      'CRX signature is invalid',
    );
  });

  test.each([
    ['overlong varint', Buffer.alloc(11, 0xff)],
    ['unknown wire type', Buffer.from([0x13, 0])],
    ['length overrun', Buffer.from([0x12, 0x7f])],
    ['fixed64 overrun', Buffer.from([0x11, 0])],
  ])('rejects malformed header bytes (%s)', (_label, header) => {
    expect(() => parseCrx(Buffer.concat([crxPrefix(header.length), header]))).toThrow(
      'Malformed CRX header',
    );
  });

  test('rejects a truncated header', () => {
    const crx = Buffer.alloc(12);
    crx.write('Cr24', 0, 'binary');
    crx.writeUInt32LE(3, 4);
    crx.writeUInt32LE(500, 8);
    expect(() => parseCrx(crx)).toThrow('Truncated CRX header');
  });
});

describe('extractCrxZip', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'awesomeb-crx-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  test('writes every archive entry under the destination folder', () => {
    const dest = path.join(tmpRoot, 'out');
    extractCrxZip(sampleZip(), dest);
    expect(JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8'))).toEqual({
      name: 'Sample',
      version: '1.2.3',
    });
    expect(fs.readFileSync(path.join(dest, 'js', 'background.js'), 'utf8')).toBe('console.log(1);');
  });

  test('rejects entries escaping the destination and writes nothing', () => {
    const dest = path.join(tmpRoot, 'out');
    expect(() => extractCrxZip(sampleZip({ '../evil.txt': 'x' }), dest)).toThrow(
      'Unsafe archive entry: ../evil.txt',
    );
    expect(fs.existsSync(path.join(tmpRoot, 'evil.txt'))).toBe(false);
    expect(fs.existsSync(dest)).toBe(false);
  });

  test.each(['..\\evil.txt', 'C:\\evil.txt', 'C:evil.txt', '\\\\srv\\x', 'a/../../evil.txt'])(
    'rejects unsafe entry %s and writes nothing',
    (name) => {
      const dest = path.join(tmpRoot, 'out');
      expect(() => extractCrxZip(sampleZip({ [name]: 'x' }), dest)).toThrow(
        `Unsafe archive entry: ${name}`,
      );
      expect(fs.existsSync(dest)).toBe(false);
    },
  );

  test('rejects a file that is also a directory and writes nothing', () => {
    const dest = path.join(tmpRoot, 'out');
    expect(() => extractCrxZip(sampleZip({ js: 'x' }), dest)).toThrow(
      'Conflicting archive entry: js',
    );
    expect(fs.existsSync(dest)).toBe(false);
  });

  test('rejects absolute entries', () => {
    const dest = path.join(tmpRoot, 'out');
    expect(() => extractCrxZip(sampleZip({ '/abs.txt': 'x' }), dest)).toThrow(
      'Unsafe archive entry: /abs.txt',
    );
  });
});

describe('buildCrxDownloadUrl', () => {
  test('targets the update2 endpoint with the extension id and chrome version', () => {
    const url = new URL(buildCrxDownloadUrl('abcdefghijklmnopabcdefghijklmnop', '140.0.1.2'));
    expect(url.origin + url.pathname).toBe('https://clients2.google.com/service/update2/crx');
    expect(url.searchParams.get('response')).toBe('redirect');
    expect(url.searchParams.get('prodversion')).toBe('140.0.1.2');
    expect(url.searchParams.get('acceptformat')).toBe('crx3');
    expect(url.searchParams.get('x')).toBe('id=abcdefghijklmnopabcdefghijklmnop&uc');
  });

  test('rejects malformed extension ids', () => {
    expect(() => buildCrxDownloadUrl('../etc', '140')).toThrow('Invalid extension id: ../etc');
  });
});

describe('downloadCrx', () => {
  afterEach(() => vi.restoreAllMocks());

  test('returns the response body as a buffer', async () => {
    const fetchFn = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
    const data = await downloadCrx('abcdefghijklmnopabcdefghijklmnop', '140', fetchFn);
    expect([...data]).toEqual([1, 2, 3]);
    expect(fetchFn).toHaveBeenCalledWith(
      buildCrxDownloadUrl('abcdefghijklmnopabcdefghijklmnop', '140'),
      { signal: expect.any(AbortSignal) },
    );
  });

  test('throws on a non-ok response', async () => {
    const fetchFn = vi.fn(async () => new Response('nope', { status: 404 }));
    await expect(downloadCrx('abcdefghijklmnopabcdefghijklmnop', '140', fetchFn)).rejects.toThrow(
      'CRX download failed with status 404',
    );
  });

  test('throws on an empty body', async () => {
    const fetchFn = vi.fn(async () => new Response(new Uint8Array()));
    await expect(downloadCrx('abcdefghijklmnopabcdefghijklmnop', '140', fetchFn)).rejects.toThrow(
      'CRX download returned an empty body',
    );
  });

  function endlessBody(headers?: HeadersInit) {
    const state = { pulled: 0 };
    const cancel = vi.fn();
    const chunk = new Uint8Array(64).fill(1);
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          state.pulled += chunk.length;
          controller.enqueue(chunk);
        },
        cancel,
      },
      { highWaterMark: 0 },
    );
    return { response: new Response(body, { headers }), state, cancel };
  }

  test('rejects an oversized streamed body and cancels it early', async () => {
    const { response, state, cancel } = endlessBody();
    const fetchFn = vi.fn(async () => response);

    await expect(
      downloadCrx('abcdefghijklmnopabcdefghijklmnop', '140', fetchFn, { maxBytes: 1024 }),
    ).rejects.toThrow('CRX download is too large');

    expect(state.pulled).toBeLessThan(2048);
    expect(cancel).toHaveBeenCalled();
  });

  test('rejects a Content-Length above the cap without reading the body', async () => {
    const { response, state, cancel } = endlessBody({
      'content-length': String(MAX_CRX_BYTES + 1),
    });
    const fetchFn = vi.fn(async () => response);

    await expect(downloadCrx('abcdefghijklmnopabcdefghijklmnop', '140', fetchFn)).rejects.toThrow(
      'CRX download is too large',
    );

    expect(state.pulled).toBe(0);
    expect(cancel).toHaveBeenCalled();
  });

  describe('timeout', () => {
    afterEach(() => vi.useRealTimers());

    test('a download whose response never arrives times out', async () => {
      vi.useFakeTimers();
      const fetchFn = vi.fn(() => new Promise<Response>(() => {}));
      const outcome = downloadCrx('abcdefghijklmnopabcdefghijklmnop', '140', fetchFn).catch(
        (err: Error) => err.message,
      );

      await vi.advanceTimersByTimeAsync(CRX_DOWNLOAD_TIMEOUT_MS);

      expect(await outcome).toBe('CRX download timed out');
      expect(vi.getTimerCount()).toBe(0);
    });

    test('a stalled body times out and is cancelled', async () => {
      vi.useFakeTimers();
      const cancel = vi.fn();
      const fetchFn = vi.fn(
        async () => new Response(new ReadableStream<Uint8Array>({ pull() {}, cancel })),
      );
      const outcome = downloadCrx('abcdefghijklmnopabcdefghijklmnop', '140', fetchFn, {
        timeoutMs: 500,
      }).catch((err: Error) => err.message);

      await vi.advanceTimersByTimeAsync(500);

      expect(await outcome).toBe('CRX download timed out');
      expect(cancel).toHaveBeenCalled();
    });
  });
});
