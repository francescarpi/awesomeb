export interface ICertificateInfo {
  subject: { commonName: string; organization: string };
  issuer: { commonName: string; organization: string; country: string };
  validFrom: string;
  validTo: string;
  fingerprint256: string;
}
