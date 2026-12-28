import type { OnBeforeRequestListenerDetails, Session } from 'electron';
import { isLocalAddress, literalAddress } from '../shared/address';
import { hostname } from '../shared/url';

/** Names are looked up again after this long, about as often as the engine does it itself. */
const KEEP_MS = 60_000;
const MAX_NAMES = 2_000;

/** Keeps pages from the internet away from this computer's own servers and the home network. */
export class HomeGuard {
  private readonly known = new Map<string, { local: Promise<boolean>; at: number }>();

  constructor(private readonly session: Pick<Session, 'resolveHost'>) {}

  /** `page` is the address of the page that the tile shows. */
  async blocks(
    { url, resourceType, initiatorOrigin }: OnBeforeRequestListenerDetails,
    page: string | undefined,
  ): Promise<boolean> {
    // Where the tile itself goes is decided by the user, who may well watch a server at home.
    if (resourceType === 'mainFrame') return false;
    const target = hostname(url);
    if (!target || !(await this.isLocal(target))) return false;
    const from = hostname(initiatorOrigin ?? '') ?? hostname(page ?? '');
    return !from || !(await this.isLocal(from));
  }

  private isLocal(host: string): Promise<boolean> {
    const address = literalAddress(host);
    if (address) return Promise.resolve(isLocalAddress(address));
    if (/(^|\.)localhost\.?$/.test(host)) return Promise.resolve(true);
    const known = this.known.get(host);
    if (known && Date.now() - known.at < KEEP_MS) return known.local;
    if (this.known.size >= MAX_NAMES) this.known.clear();
    const local = this.session.resolveHost(host).then(
      ({ endpoints }) => endpoints.some(({ address }) => isLocalAddress(address)),
      // Without an address, the request itself fails as well.
      () => false,
    );
    this.known.set(host, { local, at: Date.now() });
    return local;
  }
}
