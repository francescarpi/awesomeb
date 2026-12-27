export type TPlistValue =
  | null
  | boolean
  | number
  | string
  | TPlistValue[]
  | { [key: string]: TPlistValue };

const HEADER = 'bplist00';
const TRAILER_SIZE = 32;
const MAX_DEPTH = 128;

export function parseBinaryPlist(buffer: Buffer): TPlistValue {
  if (
    buffer.length < HEADER.length + TRAILER_SIZE ||
    buffer.toString('latin1', 0, HEADER.length) !== HEADER
  ) {
    throw new Error('Not a binary property list');
  }

  const trailer = buffer.subarray(buffer.length - TRAILER_SIZE);
  const offsetSize = trailer[6];
  const refSize = trailer[7];
  const topObject = Number(trailer.readBigUInt64BE(16));
  const offsetTable = Number(trailer.readBigUInt64BE(24));

  const readObject = (ref: number, depth: number): TPlistValue => {
    if (depth > MAX_DEPTH) throw new Error('Property list is nested too deeply');

    const offset = buffer.readUIntBE(offsetTable + ref * offsetSize, offsetSize);
    const marker = buffer[offset];
    const type = marker >> 4;
    const info = marker & 0x0f;

    if (type === 0x0) return info === 0x8 ? false : info === 0x9 ? true : null;
    if (type === 0x1) {
      const size = 2 ** info;
      return size > 6
        ? Number(buffer.readBigInt64BE(offset + 1 + size - 8))
        : buffer.readUIntBE(offset + 1, size);
    }
    if (type === 0x2) {
      return info === 2 ? buffer.readFloatBE(offset + 1) : buffer.readDoubleBE(offset + 1);
    }

    let count = info;
    let start = offset + 1;
    if (info === 0x0f && type >= 0x4) {
      const size = 2 ** (buffer[start] & 0x0f);
      count = buffer.readUIntBE(start + 1, size);
      start += 1 + size;
    }
    const readRef = (index: number) =>
      readObject(buffer.readUIntBE(start + index * refSize, refSize), depth + 1);

    if (type === 0x5) return buffer.toString('latin1', start, start + count);
    if (type === 0x6) {
      return Buffer.from(buffer.subarray(start, start + count * 2))
        .swap16()
        .toString('utf16le');
    }
    if (type === 0xa) return Array.from({ length: count }, (_, index) => readRef(index));
    if (type === 0xd) {
      return Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          String(readRef(index)),
          readRef(count + index),
        ]),
      );
    }
    return null;
  };

  return readObject(topObject, 0);
}
