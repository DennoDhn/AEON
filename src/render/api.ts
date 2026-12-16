/**
 * What the interface needs from a world view. Implemented by the WebGL 2
 * world (render/world.ts) and by the 2D map (render/flat.ts) that takes over
 * on devices without usable 3D graphics.
 */
import type { Quality } from '../ui/prefs';

export type Arrival = 'flight' | 'evolution' | 'instant';
export type Selection = { kind: 'building'; id: string; site: string } | { kind: 'node'; id: string };
export interface Pin { id: string; x: number; y: number; vis: boolean; scale: number; n?: number }
export type FlourishKind = 'breakthrough' | 'project' | 'prestige' | 'colony' | 'infinity' | 'reality';

export interface WorldView {
  readonly kind: '3d' | '2d';
  node: string;
  view: number;
  manual: boolean;
  fps: number;
  frameMs: number;
  onScene: ((era: number) => void) | null;
  onFocus: ((name: string) => void) | null;
  onSelect: ((sel: Selection) => void) | null;
  onPins: ((pins: Pin[]) => void) | null;
  onZoomOut: (() => void) | null;
  onNode: ((id: string) => void) | null;
  start(): void;
  stop(): void;
  showNode(id: string, manual?: boolean, arrival?: Arrival): void;
  showEra(era: number, manual?: boolean, arrival?: Arrival): void;
  followEra(): void;
  playEvolution(era: number): Promise<void>;
  flourish(kind: FlourishKind): Promise<void>;
  skipSequence(): void;
  pulse(): void;
  setCinematic(on: boolean): void;
  focusNext(): string;
  focusOn(id: string): void;
  presetNames(): string[];
  flyPreset(i: number): void;
  sceneTitle(): string;
  setQuality(q: Quality): void;
  info(): Record<string, string | number>;
}
