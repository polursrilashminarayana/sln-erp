// 360° spin frames: from many photos (in turning order) or from one short turning video.

/** Photos in the order they were taken (file name, then time). */
export function orderPhotos(files: File[]): File[] {
  return [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || a.lastModified - b.lastModified);
}

/** Take `n` evenly spaced frames from a video of the garment turning (one full turn). */
export async function videoToFrames(file: File, n = 24, maxSide = 1280): Promise<Blob[]> {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('Could not read this video')); });
  const dur = v.duration;
  if (!isFinite(dur) || dur <= 0) throw new Error('Could not read this video');
  const scale = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
  const ctx = c.getContext('2d')!;
  const out: Blob[] = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(dur - 0.05, (dur * i) / n);
    await new Promise<void>((res) => { v.onseeked = () => res(); v.currentTime = t; });
    ctx.drawImage(v, 0, 0, c.width, c.height);
    out.push(await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('frame'))), 'image/jpeg', 0.85)));
  }
  URL.revokeObjectURL(url);
  return out;
}

/** Which frame to show for a drag of dx pixels across a viewer of width w (one full turn per width). */
export function frameAt(start: number, dx: number, w: number, count: number): number {
  if (count <= 0) return 0;
  const step = Math.round((-dx / Math.max(1, w)) * count);
  return (((start + step) % count) + count) % count;
}
