// Shrinks product photos in the browser before they are uploaded, so big phone
// photos (often 5–25 MB) fit the server's 10 MB limit and load fast in the shop.

/** Longest side of a stored product photo, in pixels. */
export const MAX_PHOTO_SIDE = 1600;
/** Quality used when re-encoding (0–1). */
export const PHOTO_QUALITY = 0.82;
/** Photos already this small (and within MAX_PHOTO_SIDE) are kept untouched. */
export const KEEP_ORIGINAL_BYTES = 1024 * 1024;
/** Largest original we try to open; bigger files are refused before decoding. */
export const MAX_SOURCE_BYTES = 60 * 1024 * 1024;
/** Server upload limit (backend/src/catalog.ts). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Size that fits inside MAX_PHOTO_SIDE while keeping the shape. Never enlarges. */
export function fitSize(width: number, height: number, max = MAX_PHOTO_SIDE) {
  if (!(width > 0) || !(height > 0)) throw new Error('Invalid image size');
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

/** True when the original can be uploaded as it is. */
export function canKeepOriginal(type: string, bytes: number, width: number, height: number) {
  return UPLOAD_TYPES.includes(type) && bytes > 0 && bytes <= KEEP_ORIGINAL_BYTES && Math.max(width, height) <= MAX_PHOTO_SIDE;
}

/** File name for the shrunk copy, e.g. "IMG_2041.HEIC" -> "IMG_2041.webp". */
export function resizedName(name: string, type: string) {
  const ext = type === 'image/webp' ? 'webp' : 'jpg';
  const base = (name || 'photo').replace(/\.[^./\\]+$/, '') || 'photo';
  return `${base}.${ext}`;
}

export class PhotoError extends Error {
  constructor(public reason: 'empty' | 'tooLarge' | 'unreadable', message: string) { super(message); }
}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  // createImageBitmap applies the phone's EXIF rotation, so photos are not stored sideways.
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch { /* fall back to <img> below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new PhotoError('unreadable', 'This photo format cannot be opened');
  }
}

function encode(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, type, PHOTO_QUALITY));
}

/** Returns a photo ready for upload: resized to MAX_PHOTO_SIDE and compressed. */
export async function preparePhoto(file: File): Promise<File> {
  if (!file.size) throw new PhotoError('empty', 'Empty file');
  if (file.size > MAX_SOURCE_BYTES) throw new PhotoError('tooLarge', 'Photo is too large to open');
  const image = await decode(file);
  try {
    if (canKeepOriginal(file.type, file.size, image.width, image.height)) return file;
    const size = fitSize(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new PhotoError('unreadable', 'Canvas unavailable');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // White under transparent PNGs in case the browser can only make JPEG.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(image.source, 0, 0, size.width, size.height);
    let blob = await encode(canvas, 'image/webp');
    if (!blob || blob.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg');
    if (!blob || !UPLOAD_TYPES.includes(blob.type)) throw new PhotoError('unreadable', 'Could not compress photo');
    if (blob.size > MAX_UPLOAD_BYTES) throw new PhotoError('tooLarge', 'Compressed photo is still too large');
    return new File([blob], resizedName(file.name, blob.type), { type: blob.type, lastModified: Date.now() });
  } finally {
    image.close();
  }
}
