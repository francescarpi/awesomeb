import { contextBridge, ipcRenderer } from 'electron';

type WebauthResult = { ok: true; data: unknown } | { ok: false; name: string; message: string };

export function iniWebAuth() {
  if (process.platform !== 'darwin') return;

  contextBridge.executeInMainWorld({
    func: (
      webauthGet: (options: unknown) => Promise<WebauthResult>,
      webauthCreate: (options: unknown) => Promise<WebauthResult>,
      webauthAvailable: () => Promise<boolean>,
    ) => {
      if (!navigator.credentials || typeof PublicKeyCredential === 'undefined') return;

      type B64 = string;
      type Extensions = {
        credProps?: { rk: boolean };
        prf?: { enabled?: boolean; results?: { first?: B64; second?: B64 } };
        largeBlob?: { supported?: boolean; blob?: B64; written?: boolean };
      };
      type GetData = {
        credentialId: B64;
        clientDataJSON: B64;
        authenticatorData: B64;
        signature: B64;
        userHandle: B64 | null;
        authenticatorAttachment: AuthenticatorAttachment;
        extensions?: Extensions;
      };
      type CreateData = {
        credentialId: B64;
        clientDataJSON: B64;
        attestationObject: B64;
        authData: B64;
        publicKey: B64;
        publicKeyAlgorithm: number;
        transports: string[];
        authenticatorAttachment: AuthenticatorAttachment;
        extensions?: Extensions;
      };

      const nativeGet = navigator.credentials.get.bind(navigator.credentials);
      const nativeCreate = navigator.credentials.create.bind(navigator.credentials);

      function bytesToBase64(bytes: Uint8Array): string {
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
        return btoa(binary);
      }

      function serialize(value: unknown): unknown {
        if (value instanceof ArrayBuffer) return { __b64: bytesToBase64(new Uint8Array(value)) };
        if (ArrayBuffer.isView(value)) {
          return {
            __b64: bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)),
          };
        }
        if (Array.isArray(value)) return value.map(serialize);
        if (typeof value === 'object' && value !== null) {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(value)) {
            if (v !== undefined && typeof v !== 'function') out[k] = serialize(v);
          }
          return out;
        }
        return value;
      }

      function toBuffer(b64url: B64): ArrayBuffer {
        const binary = atob(b64url.replace(/-/g, '+').replace(/_/g, '/'));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes.buffer;
      }

      function abortReason(signal: AbortSignal) {
        return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
      }

      function withSignal<T>(start: () => Promise<T>, signal?: AbortSignal | null): Promise<T> {
        if (!signal) return start();
        if (signal.aborted) return Promise.reject(abortReason(signal));
        return new Promise<T>((resolve, reject) => {
          const onAbort = () => reject(abortReason(signal));
          signal.addEventListener('abort', onAbort, { once: true });
          start()
            .then(resolve, reject)
            .finally(() => signal.removeEventListener('abort', onAbort));
        });
      }

      function untilAborted(signal?: AbortSignal | null): Promise<never> {
        return withSignal(() => new Promise<never>(() => {}), signal);
      }

      let availability: Promise<boolean> | undefined;
      function isAvailable() {
        availability ??= webauthAvailable().catch(() => false);
        return availability;
      }

      function unwrap<T>(result: WebauthResult): T {
        if (!result.ok) throw new DOMException(result.message, result.name);
        return result.data as T;
      }

      function extensionResults(ext: Extensions = {}): AuthenticationExtensionsClientOutputs {
        const out: Record<string, unknown> = {};
        if (ext.credProps) out.credProps = { rk: ext.credProps.rk };
        if (ext.prf) {
          const prf: Record<string, unknown> = {};
          if (ext.prf.enabled !== undefined) prf.enabled = ext.prf.enabled;
          if (ext.prf.results?.first) {
            prf.results = {
              first: toBuffer(ext.prf.results.first),
              ...(ext.prf.results.second && { second: toBuffer(ext.prf.results.second) }),
            };
          }
          out.prf = prf;
        }
        if (ext.largeBlob) {
          const largeBlob: Record<string, unknown> = {};
          if (ext.largeBlob.supported !== undefined) largeBlob.supported = ext.largeBlob.supported;
          if (ext.largeBlob.blob) largeBlob.blob = toBuffer(ext.largeBlob.blob);
          if (ext.largeBlob.written !== undefined) largeBlob.written = ext.largeBlob.written;
          out.largeBlob = largeBlob;
        }
        return out as AuthenticationExtensionsClientOutputs;
      }

      function extensionResultsJSON(ext: Extensions = {}) {
        return JSON.parse(JSON.stringify(ext));
      }

      function values(props: Record<string, unknown>): PropertyDescriptorMap {
        const map: PropertyDescriptorMap = {};
        for (const [k, v] of Object.entries(props)) map[k] = { value: v, enumerable: true };
        return map;
      }

      function credential(
        id: B64,
        attachment: AuthenticatorAttachment,
        response: object,
        ext: Extensions | undefined,
        responseJSON: Record<string, unknown>,
      ): PublicKeyCredential {
        return Object.create(
          PublicKeyCredential.prototype,
          values({
            id,
            rawId: toBuffer(id),
            type: 'public-key',
            authenticatorAttachment: attachment,
            response,
            getClientExtensionResults: () => extensionResults(ext),
            toJSON: () => ({
              id,
              rawId: id,
              type: 'public-key',
              authenticatorAttachment: attachment,
              clientExtensionResults: extensionResultsJSON(ext),
              response: responseJSON,
            }),
          }),
        );
      }

      function assertion(data: GetData): PublicKeyCredential {
        const response = Object.create(
          AuthenticatorAssertionResponse.prototype,
          values({
            clientDataJSON: toBuffer(data.clientDataJSON),
            authenticatorData: toBuffer(data.authenticatorData),
            signature: toBuffer(data.signature),
            userHandle: data.userHandle ? toBuffer(data.userHandle) : null,
          }),
        );
        return credential(
          data.credentialId,
          data.authenticatorAttachment,
          response,
          data.extensions,
          {
            clientDataJSON: data.clientDataJSON,
            authenticatorData: data.authenticatorData,
            signature: data.signature,
            ...(data.userHandle && { userHandle: data.userHandle }),
          },
        );
      }

      function attestation(data: CreateData): PublicKeyCredential {
        const response = Object.create(
          AuthenticatorAttestationResponse.prototype,
          values({
            clientDataJSON: toBuffer(data.clientDataJSON),
            attestationObject: toBuffer(data.attestationObject),
            getAuthenticatorData: () => toBuffer(data.authData),
            getPublicKey: () => toBuffer(data.publicKey),
            getPublicKeyAlgorithm: () => data.publicKeyAlgorithm,
            getTransports: () => [...data.transports],
          }),
        );
        return credential(
          data.credentialId,
          data.authenticatorAttachment,
          response,
          data.extensions,
          {
            clientDataJSON: data.clientDataJSON,
            attestationObject: data.attestationObject,
            authenticatorData: data.authData,
            publicKey: data.publicKey,
            publicKeyAlgorithm: data.publicKeyAlgorithm,
            transports: [...data.transports],
          },
        );
      }

      navigator.credentials.get = (options?: CredentialRequestOptions) => {
        if (!options?.publicKey) return nativeGet(options);
        if (options.mediation === 'conditional') return untilAborted(options.signal);
        const publicKey = options.publicKey;
        return withSignal(
          () => webauthGet(serialize(publicKey)).then((r) => assertion(unwrap<GetData>(r))),
          options.signal,
        );
      };

      navigator.credentials.create = (options?: CredentialCreationOptions) => {
        if (!options?.publicKey) return nativeCreate(options);
        const publicKey = options.publicKey;
        return withSignal(
          () => webauthCreate(serialize(publicKey)).then((r) => attestation(unwrap<CreateData>(r))),
          options.signal,
        );
      };

      const PKC = PublicKeyCredential as unknown as Record<string, unknown>;
      PKC.isUserVerifyingPlatformAuthenticatorAvailable = isAvailable;
      PKC.isConditionalMediationAvailable = () => Promise.resolve(false);
      if (typeof PKC.getClientCapabilities === 'function') {
        PKC.getClientCapabilities = () =>
          isAvailable().then((available) => ({
            conditionalCreate: false,
            conditionalGet: false,
            hybridTransport: available,
            passkeyPlatformAuthenticator: available,
            userVerifyingPlatformAuthenticator: available,
            relatedOrigins: false,
            signalAllAcceptedCredentials: false,
            signalCurrentUserDetails: false,
            signalUnknownCredential: false,
            'extension:credProps': available,
            'extension:largeBlob': available,
            'extension:prf': available,
          }));
      }
    },
    args: [
      (options: unknown) => ipcRenderer.invoke('webauth:get', { publicKey: options }),
      (options: unknown) => ipcRenderer.invoke('webauth:create', { publicKey: options }),
      () => ipcRenderer.invoke('webauth:available'),
    ],
  });
}
