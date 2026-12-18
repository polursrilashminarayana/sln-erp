// Shrink a phone photo before upload: longest side 1600px, JPEG. The whole photo is kept — nothing is cropped.
export async function shrinkImage(file: File, maxSide = 1600, quality = 0.85): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not read the photo'))), 'image/jpeg', quality));
}

export const shopImageUrl = (path: string) => `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/shop/${path}`;

/** A storage path that never repeats: folder/yyyymmdd-random.jpg */
export function photoPath(folder: string) {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${folder}/${d}-${Math.random().toString(36).slice(2, 10)}.jpg`;
}
