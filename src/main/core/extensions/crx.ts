import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { unzipSync } from 'fflate';
import { fetchWithSignal, readLimitedBody, withTimeout, type TFetchWithSignal } from './stream';

const CRX_MAGIC = 'Cr24';
const CRX3_SIGNED_DATA_PREFIX = Buffer.from('CRX3 SignedData\x00', 'binary');
const EXTENSION_ID_PATTERN = /^[a-p]{32}$/;
const UPDATE_URL = 'https://clients2.google.com/service/update2/crx';

const HEADER_RSA_PROOFS = 2;
const HEADER_ECDSA_PROOFS = 3;
const HEADER_SIGNED_DATA = 10000;
const PROOF_PUBLIC_KEY = 1;
const PROOF_SIGNATURE = 2;
const SIGNED_DATA_CRX_ID = 1;
const MAX_EXTRACTED_BYTES = 512 * 1024 * 1024;
export const MAX_CRX_BYTES = MAX_EXTRACTED_BYTES / 2;
export const CRX_DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;

export interface ICrxContents {
  id: string;
  publicKey: Buffer;
  zip: Buffer;
}

type TFetch = TFetchWithSignal;

export interface IDownloadCrxOptions {
  timeoutMs?: number;
  maxBytes?: number;
}

function readVarint(data: Buffer, offset: number): [number, number] {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < data.length) {
    const byte = data[pos++];
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) {
      return [result, pos];
    }
    shift += 7;
    if (shift > 49) break;
  }
  throw new Error('Malformed CRX header');
}

function readFields(data: Buffer): Map<number, Buffer[]> {
  const fields = new Map<number, Buffer[]>();
  let pos = 0;
  while (pos < data.length) {
    const [tag, afterTag] = readVarint(data, pos);
    const fieldNumber = Math.floor(tag / 8);
    const wireType = tag & 7;
    pos = afterTag;
    if (wireType === 0) {
      [, pos] = readVarint(data, pos);
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 5) {
      pos += 4;
    } else if (wireType === 2) {
      const [length, afterLength] = readVarint(data, pos);
      const end = afterLength + length;
      if (end > data.length) throw new Error('Malformed CRX header');
      const list = fields.get(fieldNumber) ?? [];
      list.push(data.subarray(afterLength, end));
      fields.set(fieldNumber, list);
      pos = end;
    } else {
      throw new Error('Malformed CRX header');
    }
    if (pos > data.length) throw new Error('Malformed CRX header');
  }
  return fields;
}

function firstField(fields: Map<number, Buffer[]>, fieldNumber: number): Buffer | undefined {
  return fields.get(fieldNumber)?.[0];
}

function idFromHashPrefix(prefix: Buffer): string {
  return [...prefix.toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

export function extensionIdFromPublicKey(publicKey: Buffer): string {
  return idFromHashPrefix(crypto.createHash('sha256').update(publicKey).digest().subarray(0, 16));
}

function verifyProof(proof: Buffer, signedPayload: Buffer, keyType: crypto.KeyType): Buffer | null {
  const fields = readFields(proof);
  const publicKey = firstField(fields, PROOF_PUBLIC_KEY);
  const signature = firstField(fields, PROOF_SIGNATURE);
  if (!publicKey || !signature) return null;
  try {
    const key = crypto.createPublicKey({ key: publicKey, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== keyType) return null;
    return crypto.verify('sha256', signedPayload, key, signature) ? publicKey : null;
  } catch {
    return null;
  }
}

export function parseCrx(data: Buffer, expectedId?: string): ICrxContents {
  if (data.length < 12 || data.toString('binary', 0, 4) !== CRX_MAGIC) {
    throw new Error('Not a CRX file');
  }
  const version = data.readUInt32LE(4);
  if (version !== 3) {
    throw new Error(`Unsupported CRX version ${version}`);
  }
  const headerLength = data.readUInt32LE(8);
  const headerEnd = 12 + headerLength;
  if (headerEnd > data.length) {
    throw new Error('Truncated CRX header');
  }

  const header = readFields(data.subarray(12, headerEnd));
  const zip = data.subarray(headerEnd);
  const signedHeaderData = firstField(header, HEADER_SIGNED_DATA);
  const crxIdBytes = signedHeaderData
    ? firstField(readFields(signedHeaderData), SIGNED_DATA_CRX_ID)
    : undefined;
  if (!signedHeaderData || !crxIdBytes || crxIdBytes.length !== 16) {
    throw new Error('CRX signature is invalid');
  }

  const lengthLE = Buffer.alloc(4);
  lengthLE.writeUInt32LE(signedHeaderData.length);
  const signedPayload = Buffer.concat([CRX3_SIGNED_DATA_PREFIX, lengthLE, signedHeaderData, zip]);

  const id = idFromHashPrefix(crxIdBytes);
  const proofs: [Buffer, crypto.KeyType][] = [
    ...(header.get(HEADER_RSA_PROOFS) ?? []).map((p): [Buffer, crypto.KeyType] => [p, 'rsa']),
    ...(header.get(HEADER_ECDSA_PROOFS) ?? []).map((p): [Buffer, crypto.KeyType] => [p, 'ec']),
  ];
  let developerKey: Buffer | null = null;
  for (const [proof, keyType] of proofs) {
    const publicKey = verifyProof(proof, signedPayload, keyType);
    if (!publicKey) {
      throw new Error('CRX signature is invalid');
    }
    if (extensionIdFromPublicKey(publicKey) === id) {
      developerKey = publicKey;
    }
  }
  if (!developerKey) {
    throw new Error('CRX signature is invalid');
  }
  if (expectedId !== undefined && expectedId !== id) {
    throw new Error('CRX id mismatch');
  }

  return { id, publicKey: developerKey, zip };
}

function safeEntryPath(name: string): string | null {
  const normalized = name.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '..')) return null;
  return segments.filter((segment) => segment !== '' && segment !== '.').join('/');
}

export function extractCrxZip(zip: Buffer, destDir: string): void {
  let declaredBytes = 0;
  const entries = unzipSync(new Uint8Array(zip.buffer, zip.byteOffset, zip.byteLength), {
    filter: (file) => {
      if (safeEntryPath(file.name) === null) {
        throw new Error(`Unsafe archive entry: ${file.name}`);
      }
      declaredBytes += file.originalSize;
      if (declaredBytes > MAX_EXTRACTED_BYTES) {
        throw new Error('Archive is too large');
      }
      return true;
    },
  });
  const files: [string, Uint8Array][] = [];
  const directories = new Set<string>();
  for (const [name, content] of Object.entries(entries)) {
    const relative = safeEntryPath(name) ?? '';
    if (relative === '' || name.endsWith('/')) continue;
    files.push([relative, content]);
    const segments = relative.split('/');
    for (let i = 1; i < segments.length; i++) {
      directories.add(segments.slice(0, i).join('/'));
    }
  }
  for (const [relative] of files) {
    if (directories.has(relative)) {
      throw new Error(`Conflicting archive entry: ${relative}`);
    }
  }

  fs.mkdirSync(destDir, { recursive: true });
  for (const [relative, content] of files) {
    const target = path.join(destDir, ...relative.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

export function buildCrxDownloadUrl(extensionId: string, chromeVersion: string): string {
  if (!EXTENSION_ID_PATTERN.test(extensionId)) {
    throw new Error(`Invalid extension id: ${extensionId}`);
  }
  const url = new URL(UPDATE_URL);
  url.searchParams.set('response', 'redirect');
  url.searchParams.set('prodversion', chromeVersion);
  url.searchParams.set('acceptformat', 'crx3');
  url.searchParams.set('x', `id=${extensionId}&uc`);
  return url.toString();
}

export async function downloadCrx(
  extensionId: string,
  chromeVersion: string,
  fetchFn: TFetch,
  { timeoutMs = CRX_DOWNLOAD_TIMEOUT_MS, maxBytes = MAX_CRX_BYTES }: IDownloadCrxOptions = {},
): Promise<Buffer> {
  const url = buildCrxDownloadUrl(extensionId, chromeVersion);
  return withTimeout(timeoutMs, 'CRX download timed out', async (signal) => {
    const response = await fetchWithSignal(fetchFn, url, signal);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`CRX download failed with status ${response.status}`);
    }
    const data = await readLimitedBody(
      response,
      maxBytes,
      () => new Error('CRX download is too large'),
      signal,
    );
    if (data.length === 0) {
      throw new Error('CRX download returned an empty body');
    }
    return data;
  });
}
