import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import log from 'electron-log';

const execFileAsync = promisify(execFile);
const scopeLog = log.scope('Quarantine');

const QUARANTINE_ATTRIBUTE = 'com.apple.quarantine';
const QUARANTINE_FLAGS = '0081';
const AGENT_NAME = 'AwesomeB';

export function buildQuarantineValue(now: number = Date.now()): string {
  const timestamp = Math.floor(now / 1000).toString(16);
  return `${QUARANTINE_FLAGS};${timestamp};${AGENT_NAME};${randomUUID().toUpperCase()}`;
}

export async function quarantineFile(filePath: string): Promise<void> {
  if (process.platform !== 'darwin') {
    return;
  }

  try {
    await execFileAsync('/usr/bin/xattr', [
      '-w',
      QUARANTINE_ATTRIBUTE,
      buildQuarantineValue(),
      filePath,
    ]);
  } catch (error) {
    scopeLog.warn(`Could not set quarantine attribute on ${filePath}: ${error}`);
  }
}
