import { expect, test, describe, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildQuarantineValue, quarantineFile } from './quarantine';

const execFileAsync = promisify(execFile);

describe('buildQuarantineValue', () => {
  test('uses the download flags, the agent name and a uuid', () => {
    const value = buildQuarantineValue(0);
    expect(value).toMatch(/^0081;[0-9a-f]+;AwesomeB;[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/);
  });

  test('encodes the timestamp as hex seconds', () => {
    const value = buildQuarantineValue(1_700_000_500_000);
    const timestamp = value.split(';')[1];
    expect(timestamp).toBe(Math.floor(1_700_000_500_000 / 1000).toString(16));
  });

  test('produces a different uuid on every call', () => {
    expect(buildQuarantineValue(0)).not.toBe(buildQuarantineValue(0));
  });
});

describe.skipIf(process.platform !== 'darwin')('quarantineFile on macOS', () => {
  const created: string[] = [];

  afterEach(() => {
    for (const file of created.splice(0)) {
      fs.rmSync(file, { force: true });
    }
  });

  const makeFile = (): string => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ab-qtn-')), 'payload.command');
    fs.writeFileSync(file, '#!/bin/sh\necho hi\n');
    created.push(file);
    return file;
  };

  test('writes the com.apple.quarantine attribute', async () => {
    const file = makeFile();
    await quarantineFile(file);
    const { stdout } = await execFileAsync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', file]);
    expect(stdout.trim()).toMatch(/^0081;[0-9a-f]+;AwesomeB;/);
  });

  test('does not throw when the file is missing', async () => {
    await expect(quarantineFile('/tmp/ab-qtn-does-not-exist.command')).resolves.toBeUndefined();
  });
});
