/// <reference lib="webworker" />
/** Builds test profiles (some run hours/days of bot simulation) off the main thread. */
import { buildProfile, type ProfileId } from '../dev/tools';

self.onmessage = (ev: MessageEvent<{ id: ProfileId; seed: number }>) => {
  try {
    const json = buildProfile(ev.data.id, ev.data.seed, (f) => (self as unknown as Worker).postMessage({ progress: f }));
    (self as unknown as Worker).postMessage({ done: true, json });
  } catch (e) {
    (self as unknown as Worker).postMessage({ error: (e as Error).message });
  }
};
