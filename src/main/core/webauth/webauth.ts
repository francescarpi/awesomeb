import { getCredential, createCredential } from 'electron-webauthn';
import log from 'electron-log';
import { type IpcMainInvokeEvent } from 'electron';
import type { IWinDesConTab } from '~/types';
import { parse } from 'tldts';
import fs from 'fs';
import path from 'path';

const scopeLog = log.scope('Webauth');

export type SerializedBuffer = { __b64: string };

export type WebauthResult<T> = { ok: true; data: T } | { ok: false; name: string; message: string };

function getOrigins(event: IpcMainInvokeEvent) {
  const currentOrigin = event.senderFrame?.origin || '';
  const topFrameOrigin = event.senderFrame?.top?.origin;
  return {
    currentOrigin,
    topFrameOrigin: topFrameOrigin === currentOrigin ? undefined : topFrameOrigin,
  };
}

export function isPublicSuffix(domain: string) {
  return parse(domain, { allowPrivateDomains: true }).domain === null;
}

function isSerializedBuffer(value: unknown): value is SerializedBuffer {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).length === 1 &&
    typeof (value as SerializedBuffer).__b64 === 'string'
  );
}

export function deserialize(value: unknown): unknown {
  if (isSerializedBuffer(value)) {
    const buf = Buffer.from(value.__b64, 'base64');
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  if (Array.isArray(value)) return value.map(deserialize);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deserialize(v)]));
  }
  return value;
}

function hostnameOf(origin: string) {
  try {
    return new URL(origin).hostname;
  } catch {
    return undefined;
  }
}

function failure(name: string, message: string): { ok: false; name: string; message: string } {
  return { ok: false, name, message };
}

const MESSAGES: Record<string, string> = {
  TypeError: 'The request options are invalid.',
  NotAllowedError:
    'The operation either timed out or was not allowed. See: https://www.w3.org/TR/webauthn-2/#sctn-privacy-considerations-client.',
  SecurityError: 'The relying party ID is not a registrable domain suffix of the origin.',
  AbortError: 'The operation was aborted.',
  InvalidStateError: 'The authenticator was previously registered.',
};

export function isWebauthAvailable() {
  if (process.platform !== 'darwin' || !process.resourcesPath) return false;
  return fs.existsSync(path.join(process.resourcesPath, '..', 'embedded.provisionprofile'));
}

export async function webauthGet(
  event: IpcMainInvokeEvent,
  tabData: IWinDesConTab,
  serialized: unknown,
): Promise<WebauthResult<unknown>> {
  if (process.platform !== 'darwin') {
    return failure('NotSupportedError', 'WebAuthn is only supported on macOS.');
  }

  try {
    const origins = getOrigins(event);
    const options = deserialize(serialized) as PublicKeyCredentialRequestOptions;
    if (!options.rpId) {
      const hostname = hostnameOf(origins.currentOrigin);
      if (hostname) options.rpId = hostname;
    }

    const result = await getCredential(options, {
      ...origins,
      isPublicSuffix,
      nativeWindowHandle: tabData.window.bw.getNativeWindowHandle(),
    });

    if (!result.success) {
      scopeLog.error('getCredential failed', result.error, result.errorObject);
      return failure(result.error, MESSAGES[result.error] ?? result.error);
    }

    return { ok: true, data: result.data };
  } catch (error) {
    scopeLog.error('getCredential threw', error);
    return failure('NotAllowedError', MESSAGES.NotAllowedError);
  }
}

export async function webauthCreate(
  event: IpcMainInvokeEvent,
  tabData: IWinDesConTab,
  serialized: unknown,
): Promise<WebauthResult<unknown>> {
  if (process.platform !== 'darwin') {
    return failure('NotSupportedError', 'WebAuthn is only supported on macOS.');
  }

  try {
    const result = await createCredential(
      deserialize(serialized) as PublicKeyCredentialCreationOptions,
      {
        ...getOrigins(event),
        isPublicSuffix,
        nativeWindowHandle: tabData.window.bw.getNativeWindowHandle(),
      },
    );

    if (!result.success) {
      scopeLog.error('createCredential failed', result.error, result.errorObject);
      return failure(result.error, MESSAGES[result.error] ?? result.error);
    }

    return { ok: true, data: result.data };
  } catch (error) {
    scopeLog.error('createCredential threw', error);
    return failure('NotAllowedError', MESSAGES.NotAllowedError);
  }
}

export function unknownSender(): WebauthResult<never> {
  return failure('NotAllowedError', MESSAGES.NotAllowedError);
}
