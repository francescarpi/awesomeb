import fs from 'fs';
import path from 'path';
import { unzipSync } from 'fflate';
import log from 'electron-log';
import { ExtensionManifestScheme, type IExtensionManifest } from './schemes';
import { extractCrxZip } from './crx';
import { parseChromeVersion } from './version';

const MANIFEST_FILE = 'manifest.json';
const STAGING_PREFIX = 'extension-install-';
const BACKUP_DIR = 'previous';

const scopeLog = log.scope('Extensions');

export interface IStagedExtension {
  id: string;
  manifest: IExtensionManifest;
  stagingRoot: string;
  contentDir: string;
  retainStaging?: boolean;
  replacedPrevious?: boolean;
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
  if (!result.success || !parseChromeVersion(result.data.version)) {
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
  const backupDir = path.join(staged.stagingRoot, BACKUP_DIR);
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
  staged.replacedPrevious = hadPrevious;
  return finalDir;
}

export function rollbackCommittedExtension(staged: IStagedExtension, extensionsRoot: string): void {
  const extensionDir = path.join(extensionsRoot, staged.id);
  const finalDir = path.join(extensionDir, staged.manifest.version);
  try {
    fs.rmSync(finalDir, { recursive: true, force: true });
    if (staged.replacedPrevious) {
      fs.renameSync(path.join(staged.stagingRoot, BACKUP_DIR), finalDir);
    }
  } catch (err) {
    if (staged.replacedPrevious) staged.retainStaging = true;
    throw err;
  }
  if (!staged.replacedPrevious && fs.readdirSync(extensionDir).length === 0) {
    fs.rmdirSync(extensionDir);
  }
}

export function pruneOtherVersions(extensionDir: string, keepVersion: string): void {
  let entries: string[];
  try {
    entries = fs.readdirSync(extensionDir);
  } catch (err) {
    scopeLog.error(`Could not list old versions in ${extensionDir}`, err);
    return;
  }
  for (const entry of entries) {
    if (entry === keepVersion) continue;
    const target = path.join(extensionDir, entry);
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch (err) {
      scopeLog.error(`Could not remove old version ${target}`, err);
    }
  }
}

export function discardStagedExtension(stagingRoot: string): void {
  fs.rmSync(stagingRoot, { recursive: true, force: true });
}
