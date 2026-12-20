export const imageInputError = 'Pilih gambar raster yang valid, maksimal 10 MB dan 24 megapiksel.';

export async function ensureWebPForUpload(file: File): Promise<File> {
  if (file.type === 'image/webp' && file.size >= 12 && file.size <= 10 * 1024 * 1024) {
    const header = new TextDecoder().decode(await file.slice(0, 12).arrayBuffer());
    if (header.startsWith('RIFF') && header.slice(-4) === 'WEBP') return file;
  }
  return convertToWebP(file);
}

export async function convertToWebP(file: File): Promise<File> {
  if (!file.size || file.size > 10 * 1024 * 1024 || !file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    throw new Error(imageInputError);
  }

  const image = await createImageBitmap(file);
  try {
    if (!image.width || !image.height || image.width * image.height > 24_000_000) throw new Error(imageInputError);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(imageInputError);
    context.drawImage(image, 0, 0);
    const webp = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.85));
    if (webp?.type !== 'image/webp') throw new Error(imageInputError);
    return new File([webp], file.name.replace(/\.[^/.]+$/, '') + '.webp', { type: 'image/webp' });
  } finally {
    image.close();
  }
}
