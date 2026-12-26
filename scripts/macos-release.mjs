import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { notarize } from '@electron/notarize';
import { createBlockmap } from 'app-builder-lib/out/targets/differentialUpdateInfoBuilder.js';

function verifyTicket(file, assessment) {
  execFileSync('xcrun', ['stapler', 'validate', file], { stdio: 'inherit' });
  execFileSync('spctl', ['--assess', '--verbose=2', '--type', ...assessment, file], {
    stdio: 'inherit',
  });
}

export default {
  extends: './electron-builder.json',
  publish: 'github',
  forceCodeSigning: true,
  dmg: { sign: true, writeUpdateInfo: false },

  afterSign({ appOutDir, packager }) {
    const app = join(appOutDir, `${packager.appInfo.productFilename}.app`);
    execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
    verifyTicket(app, ['execute']);
  },

  async artifactBuildCompleted(event) {
    const { file, target, packager, safeArtifactName } = event;
    if (!file.endsWith('.dmg')) return;

    execFileSync('codesign', ['--verify', '--strict', file], { stdio: 'inherit' });
    await notarize({
      appPath: file,
      appleId: process.env.APPLE_ID,
      appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
      teamId: process.env.APPLE_TEAM_ID,
    });
    verifyTicket(file, ['open', '--context', 'context:primary-signature']);

    event.updateInfo = await createBlockmap(file, target, packager, safeArtifactName);
    event.isWriteUpdateInfo = true;
  },
};
