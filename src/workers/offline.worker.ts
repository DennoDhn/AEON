/// <reference lib="webworker" />
/**
 * Offline simulation worker: keeps long catch-up simulations (days/weeks)
 * off the main thread so the UI and renderer stay responsive.
 */
import { simulateOffline } from '../engine/offline';
import { deserialize, serialize } from '../save/serialize';

export interface OfflineRequest { id: number; json: string; seconds: number; now: number }

self.onmessage = (ev: MessageEvent<OfflineRequest>) => {
  const { id, json, seconds, now } = ev.data;
  try {
    const s = deserialize(json);
    const summary = simulateOffline(s, seconds, {
      now,
      onProgress: (f) => (self as unknown as Worker).postMessage({ id, progress: f }),
    });
    const gained: Record<string, string> = {};
    for (const [k, v] of Object.entries(summary.gained)) gained[k] = v.toJSON();
    (self as unknown as Worker).postMessage({ id, done: true, json: serialize(s), summary: { ...summary, gained } });
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, error: (e as Error).message });
  }
};
