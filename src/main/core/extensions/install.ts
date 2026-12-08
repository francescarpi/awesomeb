import fs from 'fs';
import path from 'path';
import { unzipSync } from 'fflate';
import { ExtensionManifestScheme, type IExtensionManifest } from './schemes';
import { extractCrxZip } from './crx';

const MANIFEST_FILE = 'manifest.json';
const VERSION_PART = /^(0|[1-9]\d{0,4})$/;

function isChromeVersion(version: string): boolean {
  const parts = version.split('.');
  return (
    parts.length <= 4 && parts.every((part) => VERSION_PART.test(part) && Number(part) <= 65535)
  );
}
const STAGING_PREFIX = 'extension-install-';

export interface IStagedExtension {
  id: string;
  manifest: IExtensionManifest;
  stagingRoot: string;
  contentDir: string;
  retainStaging?: boolean;
}

function invalidManifest(): Error {
  return new Error('Invalid extension manifest');
}

export function readCrxManifest(zip: Buffer, publicKey: Buffer): Record<string, unknown> {
  let raw: Uint8Array | undefined;
  try {
    raw = unzipSync(new Uint8Array(zip.buffer, zip.byteOffset, zip.byteLength), {
      filter: (file) => file.name === MANIFEST_FILE,
    })[MANIFEST_FILE];
  } catch {
    throw invalidManifest();
  }
  if (!raw) throw invalidManifest();

  let data: unknown;
  try {
    data = JSON.parse(
      Buffer.from(raw)
        .toString('utf-8')
        .replace(/^\uFEFF/, ''),
    );
  } catch {
    throw invalidManifest();
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw invalidManifest();
  }

  const withKey = { ...(data as Record<string, unknown>), key: publicKey.toString('base64') };
  const result = ExtensionManifestScheme.safeParse(withKey);
  if (!result.success || !isChromeVersion(result.data.version)) {
    throw invalidManifest();
  }
  return withKey;
}

export function stageExtension(
  id: string,
  zip: Buffer,
  manifest: Record<string, unknown>,
  stagingParent: string,
): IStagedExtension {
  const stagingRoot = fs.mkdtempSync(path.join(stagingParent, STAGING_PREFIX));
  const contentDir = path.join(stagingRoot, 'content');
  try {
    extractCrxZip(zip, contentDir);
    fs.writeFileSync(path.join(contentDir, MANIFEST_FILE), JSON.stringify(manifest, null, 2));
  } catch (err) {
    discardStagedExtension(stagingRoot);
    throw err;
  }
  return { id, manifest: ExtensionManifestScheme.parse(manifest), stagingRoot, contentDir };
}

export function commitStagedExtension(staged: IStagedExtension, extensionsRoot: string): string {
  const extensionDir = path.join(extensionsRoot, staged.id);
  const finalDir = path.join(extensionDir, staged.manifest.version);
  const backupDir = path.join(staged.stagingRoot, 'previous');
  fs.mkdirSync(extensionDir, { recursive: true });

  const hadPrevious = fs.lstatSync(finalDir, { throwIfNoEntry: false }) !== undefined;
  if (hadPrevious) fs.renameSync(finalDir, backupDir);
  try {
    fs.renameSync(staged.contentDir, finalDir);
  } catch (err) {
    if (hadPrevious) {
      try {
        fs.renameSync(backupDir, finalDir);
      } catch {
        staged.retainStaging = true;
      }
    }
    throw err;
  }

  for (const entry of fs.readdirSync(extensionDir)) {
    if (entry !== staged.manifest.version) {
      fs.rmSync(path.join(extensionDir, entry), { recursive: true, force: true });
    }
  }
  return finalDir;
}

export function discardStagedExtension(stagingRoot: string): void {
  fs.rmSync(stagingRoot, { recursive: true, force: true });
}
