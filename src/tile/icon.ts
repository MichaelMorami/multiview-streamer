// Turns the icon of the site into plain pixels. That happens in here, in the sandbox of the page that the
// icon came from, so that the app itself never has to read a picture that a stranger made.
import { ipcRenderer } from 'electron';
import { ICON_SIZE } from '../shared/icon';

async function pictureOf(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (file.type !== 'image/svg+xml') return createImageBitmap(file);
  const image = new Image(ICON_SIZE, ICON_SIZE);
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(image.src);
  }
  return image;
}

async function pixelsOf(file: Blob): Promise<Uint8Array> {
  const picture = await pictureOf(file);
  const context = new OffscreenCanvas(ICON_SIZE, ICON_SIZE).getContext('2d');
  if (!context) throw new Error('No canvas');
  const scale = ICON_SIZE / Math.max(picture.width, picture.height);
  const [width, height] = [picture.width * scale, picture.height * scale];
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, (ICON_SIZE - width) / 2, (ICON_SIZE - height) / 2, width, height);
  return new Uint8Array(context.getImageData(0, 0, ICON_SIZE, ICON_SIZE).data.buffer);
}

export function readIcons(): void {
  ipcRenderer.on('tile:read-icon', (_event, id: number, bytes: Uint8Array<ArrayBuffer>, type) => {
    const answer = (pixels: Uint8Array | null) => ipcRenderer.send('tile:icon', id, pixels);
    pixelsOf(new Blob([bytes], { type })).then(answer, () => answer(null));
  });
}
