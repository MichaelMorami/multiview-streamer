// The strip above a stream that shows its whole page: where it is, and the way back and elsewhere.
import type { Command, Snapshot, TileInfo } from '../shared/ipc';
import type { Stream } from '../shared/state';
import { fitStreamBar, STRIP_HEIGHT, withStrip } from '../shared/stream-bar';
import { hostOf } from '../shared/url';
import { setLabel, setPlace } from './dom';
import { span } from './picker';
import { StreamButtons } from './stream-bar';

export class Strip {
  readonly element = document.createElement('div');
  private readonly address = document.createElement('button');
  private readonly buttons: StreamButtons;

  constructor(id: string, send: (command: Command) => void) {
    this.element.className = 'stream-bar strip';
    this.address.type = 'button';
    this.address.className = 'address';
    this.address.dataset.id = 'address';
    this.address.addEventListener('click', () => {
      const { x, y, width } = this.address.getBoundingClientRect();
      // The field in the box lies right over it.
      send({ type: 'streamMenu', id, x: x - 6, y: y - 8, address: width + 12 });
    });
    this.buttons = new StreamButtons(this.element, send, { address: this.address });
  }

  update(snapshot: Snapshot, stream: Stream, { rect }: TileInfo): void {
    setPlace(this.element, { ...withStrip(rect), height: STRIP_HEIGHT });
    const { protocol, pathname, search } = new URL(stream.url);
    const host = hostOf(stream.url);
    const path = `${pathname}${search}`;
    // The site stands out, because a page chooses the rest of its address itself.
    this.address.replaceChildren(
      ...(protocol === 'http:' ? ['http://'] : []),
      span('host', host),
      path === '/' ? '' : path,
    );
    setLabel(this.address, `${host}\nClick to open another address in this place`);
    this.buttons.update(
      snapshot,
      stream,
      fitStreamBar(snapshot.state.streamButtons, rect.width, 'strip'),
    );
  }
}
