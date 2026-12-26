import { afterEach, expect, test, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { notarize } from '@electron/notarize';
import config from './macos-release.mjs';

vi.mock('node:child_process', { spy: true });
vi.mock('@electron/notarize', () => ({ notarize: vi.fn() }));

afterEach(() => {
  vi.resetAllMocks();
});

test('verifies the signed app and its ticket before packaging', () => {
  execFileSync.mockImplementation(() => {});
  config.afterSign({ appOutDir: 'out', packager: { appInfo: { productFilename: 'AwesomeB' } } });
  const app = join('out', 'AwesomeB.app');
  expect(execFileSync.mock.calls.map(([command, args]) => [command, ...args])).toEqual([
    ['codesign', '--verify', '--deep', '--strict', app],
    ['xcrun', 'stapler', 'validate', app],
    ['spctl', '--assess', '--verbose=2', '--type', 'execute', app],
  ]);
});

test('builds the blockmap and update metadata from the verified, stapled DMG', async (ctx) => {
  const dir = await mkdtemp(join(tmpdir(), 'awesomeb-dmg-'));
  ctx.onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'AwesomeB.dmg');
  await writeFile(file, 'signed');
  const steps = [];
  execFileSync.mockImplementation((command) => steps.push(command));
  notarize.mockImplementation(async ({ appPath }) => {
    steps.push('notarize');
    await appendFile(appPath, '-stapled');
  });
  const emitArtifactBuildCompleted = vi.fn(config.artifactBuildCompleted);
  const event = { file, packager: { info: { emitArtifactBuildCompleted } } };

  expect(config.dmg).toEqual({ sign: true, writeUpdateInfo: false });
  await config.artifactBuildCompleted(event);

  expect(steps).toEqual(['codesign', 'notarize', 'xcrun', 'spctl']);
  expect(event.isWriteUpdateInfo).toBe(true);
  expect(event.updateInfo.sha512).toBe(
    createHash('sha512').update('signed-stapled').digest('base64'),
  );
  expect(event.updateInfo.size).toBe('signed-stapled'.length);
  const map = JSON.parse(gunzipSync(await readFile(file + '.blockmap')).toString());
  expect(map.files[0].sizes).toEqual(['signed-stapled'.length]);
  expect(emitArtifactBuildCompleted).toHaveBeenCalledOnce();
});

test.each(['codesign', 'notarize', 'xcrun', 'spctl'])('stops on %s failure', async (step) => {
  const check = (name) => {
    if (name === step) throw new Error('verification failed');
  };
  execFileSync.mockImplementation(check);
  notarize.mockImplementation(() => check('notarize'));
  const event = { file: 'AwesomeB.dmg' };
  await expect(config.artifactBuildCompleted(event)).rejects.toThrow('verification failed');
  expect(event.isWriteUpdateInfo).toBeUndefined();
});

test('leaves ZIP metadata to electron-builder', async () => {
  const event = { file: 'AwesomeB.zip', updateInfo: { size: 12 } };
  await config.artifactBuildCompleted(event);
  expect(notarize).not.toHaveBeenCalled();
  expect(event.updateInfo).toEqual({ size: 12 });
});
