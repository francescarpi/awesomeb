import type { Session } from 'electron';
import {
  addressSpaceOfHostname,
  addressSpaceOfIp,
  EAddressSpace,
  isBlackholed,
} from './address-space';

const LOOKUP_TTL_MS = 1000;

export type TLocalNetworkDecision = 'allow' | 'ask' | 'block';

export class LocalNetworkGuard {
  private readonly _lookups = new Map<string, Promise<string[]>>();
  private readonly _documentSpaces = new Map<string, Promise<EAddressSpace>>();

  constructor(private readonly _session: Session) {}

  trackDocument(url: URL): void {
    const { hostname } = url;
    if (addressSpaceOfHostname(hostname) !== null) return;
    const previous = this._documentSpaces.get(hostname);
    const current = this.lookup(hostname).then(widestSpace);
    this._documentSpaces.set(
      hostname,
      previous
        ? Promise.all([previous, current]).then((spaces) => Math.min(...spaces) as EAddressSpace)
        : current,
    );
  }

  async decide(initiator: string, target: URL): Promise<TLocalNetworkDecision> {
    let targetSpace = addressSpaceOfHostname(target.hostname);
    if (targetSpace === null) {
      const addresses = await this.lookup(target.hostname);
      if (isBlackholed(addresses)) return 'block';
      targetSpace = widestSpace(addresses);
    }
    if (targetSpace === EAddressSpace.Public) return 'allow';
    return targetSpace > (await this.initiatorSpace(initiator)) ? 'ask' : 'allow';
  }

  private async initiatorSpace(initiator: string): Promise<EAddressSpace> {
    const { hostname } = new URL(initiator);
    return (
      addressSpaceOfHostname(hostname) ??
      (await this._documentSpaces.get(hostname)) ??
      EAddressSpace.Public
    );
  }

  private lookup(hostname: string): Promise<string[]> {
    const pending = this._lookups.get(hostname);
    if (pending) return pending;

    const lookup = this.resolve(hostname);
    this._lookups.set(hostname, lookup);
    void lookup.then(() => setTimeout(() => this._lookups.delete(hostname), LOOKUP_TTL_MS).unref());
    return lookup;
  }

  private async resolve(hostname: string): Promise<string[]> {
    try {
      const proxy = await this._session.resolveProxy(`https://${hostname}/`);
      if (!/^\s*DIRECT/i.test(proxy)) return [];
      const { endpoints } = await this._session.resolveHost(hostname);
      return endpoints.map(({ address }) => address);
    } catch {
      return [];
    }
  }
}

function widestSpace(addresses: string[]): EAddressSpace {
  return Math.max(EAddressSpace.Public, ...addresses.map(addressSpaceOfIp)) as EAddressSpace;
}
