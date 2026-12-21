import { connect, type PeerCertificate } from 'tls';
import type { ICertificateInfo } from '~/types';

const CONNECT_TIMEOUT_MS = 10_000;

export function getPeerCertificate(url: string): Promise<PeerCertificate> {
  const { protocol, hostname, port } = new URL(url);
  if (protocol !== 'https:') {
    return Promise.reject(new Error('URL must start with https://'));
  }

  return new Promise((resolve, reject) => {
    const socket = connect({
      host: hostname,
      port: port ? parseInt(port, 10) : 443,
      servername: hostname,
      ALPNProtocols: ['http/1.1'],
    });

    socket.setTimeout(CONNECT_TIMEOUT_MS, () => {
      socket.destroy();
      reject(new Error('Timed out fetching the certificate'));
    });

    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      if (!cert || Object.keys(cert).length === 0) {
        reject(new Error('Empty peer certificate'));
        return;
      }
      resolve(cert);
    });

    socket.once('error', (error) => {
      socket.destroy();
      reject(error);
    });
  });
}

function field(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

function toIso(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

export function toCertificateInfo(cert: PeerCertificate): ICertificateInfo {
  return {
    subject: { commonName: field(cert.subject?.CN), organization: field(cert.subject?.O) },
    issuer: {
      commonName: field(cert.issuer?.CN),
      organization: field(cert.issuer?.O),
      country: field(cert.issuer?.C),
    },
    validFrom: toIso(cert.valid_from),
    validTo: toIso(cert.valid_to),
    fingerprint256: cert.fingerprint256 ?? '',
  };
}
