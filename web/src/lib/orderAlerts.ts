// New online order alerts (owner): which orders have not been announced yet, and the sound.

export interface NewOrder { id: string; order_no: string; name: string; total: number; created_at: string }

const KEY = 'sln.seenOrders';

export function loadSeen(): string[] | null {
  try { const v = localStorage.getItem(KEY); return v ? (JSON.parse(v) as string[]) : null; } catch { return null; }
}
export function saveSeen(ids: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(ids.slice(-300))); } catch { /* private mode */ }
}

/** Orders in `list` that were not announced before. `seen === null` means first run on this device: announce nothing. */
export function freshOrders(list: NewOrder[], seen: string[] | null): NewOrder[] {
  if (seen === null) return [];
  const s = new Set(seen);
  return list.filter((o) => !s.has(o.id));
}

/** Seen list after announcing: old ids plus the current ones, without repeats. */
export function mergeSeen(seen: string[] | null, list: NewOrder[]): string[] {
  const out = [...(seen ?? [])];
  const s = new Set(out);
  for (const o of list) if (!s.has(o.id)) { out.push(o.id); s.add(o.id); }
  return out.slice(-300);
}

let ctx: AudioContext | null = null;
/** Must be called once from a tap so phones allow sound later. */
export function unlockSound() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch { /* no sound on this device */ }
}

/** A short shop-bell "ding-ding-ding". */
export function ding() {
  try {
    unlockSound();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    [0, 0.28, 0.56].forEach((at, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain();
      o.type = 'sine'; o.frequency.value = i === 2 ? 1320 : 988;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.5, t0 + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.25);
      o.connect(g).connect(ctx!.destination); o.start(t0 + at); o.stop(t0 + at + 0.27);
    });
  } catch { /* ignore */ }
}
