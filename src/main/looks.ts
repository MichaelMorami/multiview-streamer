import { readFileSync } from 'node:fs';
import { siteName } from '../shared/site';
import type { SiteLook, SiteLooks } from '../shared/sites';
import { save } from './store';

type Saved = Omit<SiteLook, 'site'> & { icon: string };

/** Only what the app writes itself: a small PNG as a data address. */
const ICON = /^data:image\/png;base64,[A-Za-z\d+/]{1,40000}={0,2}$/;

/** The icons of the user's sites, for when none of their pages is open. They have a file of their own. */
export class SavedLooks {
  private readonly icons = new Map<string, Saved>();

  constructor(private readonly file: string) {
    try {
      const saved: unknown = JSON.parse(readFileSync(file, 'utf8'));
      for (const [site, look] of Object.entries(saved ?? {})) {
        const { icon, hue } = (look ?? {}) as Record<string, unknown>;
        if (typeof icon !== 'string' || !ICON.test(icon)) continue;
        this.icons.set(site, { icon, hue: typeof hue === 'number' ? hue : null });
      }
    } catch {
      // There is none before the first icon, and they all come again with the next visits.
    }
  }

  /** Keeps the icon of a site, and says whether that changed anything. */
  set(site: string, look: Saved): boolean {
    if (this.icons.get(site)?.icon === look.icon) return false;
    this.icons.set(site, look);
    this.write();
    return true;
  }

  /** How these sites look. The icons of all others are forgotten, because they say where the user was. */
  of(fronts: string[]): SiteLooks {
    const names = new Map(fronts.map((front) => [front, siteName(front)]));
    const wanted = new Set(names.values());
    const old = [...this.icons.keys()].filter((site) => !wanted.has(site));
    for (const site of old) this.icons.delete(site);
    if (old.length > 0) this.write();
    return Object.fromEntries(
      [...names].map(([front, site]) => [
        front,
        { site, icon: null, hue: null, ...this.icons.get(site) },
      ]),
    );
  }

  private write(): void {
    save(this.file, Object.fromEntries(this.icons));
  }
}
