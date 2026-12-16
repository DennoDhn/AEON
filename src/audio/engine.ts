/**
 * Generative procedural audio. Everything is synthesized with Web Audio –
 * no audio files, fully offline.
 *
 *  master ─┬─ music   (layered: pad/bass · arpeggio · pulse · lead – faded in by
 *          │           the game's intensity; per-era scale/tempo/brightness)
 *          ├─ ambient (per-era soundscape: noise bed, drones/hum, texture events)
 *          ├─ ui      (clicks, toggles, panel sounds)
 *          └─ sfx     (purchases, research, era change, prestige …)
 *
 * The context is created lazily and resumed on the first user gesture
 * (required on iOS Safari). Music scheduling uses a look-ahead timer.
 */
import type { AudioApi, SfxId } from '../ui/app';
import { ERAS } from '../content/eras';
import { prefs } from '../ui/prefs';

const MODES: Record<string, number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10],
};
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

type Bus = 'music' | 'ambient' | 'ui' | 'sfx' | 'mPad' | 'mArp' | 'mPulse' | 'mLead';
type Texture = 'bubbles' | 'clanks' | 'chirps' | 'traffic' | 'radio' | 'shimmer' | 'choir' | 'pings' | 'pressure' | 'swells' | 'bells' | 'harmonics';

/** Per-era soundscape recipe: noise bed (colour, level, movement), drone partials, hum and a texture of sparse events. */
interface Scape { bed: number; bedGain: number; bedQ: number; lfo: number; drone: number[]; hum?: number; texture: Texture; rate: number }
const SCAPES: Scape[] = [
  { bed: 260, bedGain: 0.22, bedQ: 0.7, lfo: 0.05, drone: [1, 1.5], texture: 'bubbles', rate: 0.22 },           // 1 Genesis: primordial sea
  { bed: 420, bedGain: 0.24, bedQ: 0.9, lfo: 0.09, drone: [1, 2], hum: 50, texture: 'clanks', rate: 0.14 },       // 2 Industrial: furnaces, metal
  { bed: 900, bedGain: 0.12, bedQ: 1.2, lfo: 0.2, drone: [1, 3], hum: 120, texture: 'chirps', rate: 0.3 },         // 3 Singularity: servers, data
  { bed: 520, bedGain: 0.2, bedQ: 0.6, lfo: 0.04, drone: [1, 1.5, 2], texture: 'traffic', rate: 0.1 },             // 4 Planetary: wind, distant cities
  { bed: 1400, bedGain: 0.07, bedQ: 2, lfo: 0.15, drone: [1, 2.01], hum: 75, texture: 'radio', rate: 0.12 },       // 5 Orbital: radio static
  { bed: 2200, bedGain: 0.06, bedQ: 1.5, lfo: 0.03, drone: [1, 1.5, 2.25], texture: 'shimmer', rate: 0.1 },        // 6 Interstellar: wide shimmer
  { bed: 300, bedGain: 0.12, bedQ: 0.8, lfo: 0.02, drone: [1, 1.25, 1.5], texture: 'choir', rate: 0.05 },          // 7 Galactic: choir-like formants
  { bed: 3000, bedGain: 0.05, bedQ: 3, lfo: 0.3, drone: [1, 1.414], texture: 'pings', rate: 0.35 },                // 8 Quantum: probability pings
  { bed: 120, bedGain: 0.3, bedQ: 0.5, lfo: 0.015, drone: [0.5, 1], texture: 'pressure', rate: 0.06 },             // 9 Gravity: sub pressure, infall
  { bed: 700, bedGain: 0.1, bedQ: 4, lfo: 0.07, drone: [1, 1.059, 1.5], texture: 'swells', rate: 0.08 },           // 10 Dimensional: rifts
  { bed: 1800, bedGain: 0.06, bedQ: 1, lfo: 0.025, drone: [1, 1.5, 2, 3], texture: 'bells', rate: 0.12 },          // 11 Multiverse: bubble bells
  { bed: 1000, bedGain: 0.04, bedQ: 0.7, lfo: 0.01, drone: [1, 2, 3, 4, 5], texture: 'harmonics', rate: 0.1 },     // 12 Beyond: pure harmonic series
];
export const SCAPE_NAMES = ['Ursuppe', 'Hochöfen', 'Serverhallen', 'Wind & Städte', 'Funkrauschen', 'Sternenschimmer', 'Galaktischer Chor', 'Wahrscheinlichkeiten', 'Gravitationsdruck', 'Risse', 'Blasenglocken', 'Obertöne'];

export class AudioEngine implements AudioApi {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private era = 1;
  private nextNote = 0;
  private step = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  get running(): boolean { return this.timer !== null; }
  private chordIdx = 0;
  private ambientNodes: AudioNode[] = [];
  private noiseBuf: AudioBuffer | null = null;
  private lastPlay: Partial<Record<SfxId, number>> = {};
  private failed = false;
  private rand = 1;
  /** 0..1 – how much is going on; fades music layers in/out */
  private intensity = 0.3;
  private layerLevel = { mPad: 1, mArp: 0, mPulse: 0, mLead: 0 };
  private ducked = false;
  private texAt = 0;

  unlock(): void {
    if (this.failed) return;
    try {
      if (!this.ctx) this.init();
      if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
    } catch {
      this.failed = true;
    }
  }

  state(): string {
    if (this.failed) return 'nicht verfügbar';
    if (!this.ctx) return 'wartet auf erste Berührung';
    return this.ctx.state === 'running' ? 'aktiv' : this.ctx.state;
  }

  private init(): void {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) { this.failed = true; return; }
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(3.2);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.55;
    this.reverbSend.connect(this.reverb).connect(this.master);
    for (const b of ['music', 'ambient', 'ui', 'sfx'] as Bus[]) {
      const g = ctx.createGain();
      g.connect(this.master);
      this.buses[b] = g;
    }
    for (const b of ['mPad', 'mArp', 'mPulse', 'mLead'] as const) {
      const g = ctx.createGain();
      g.gain.value = this.layerLevel[b];
      g.connect(this.buses.music);
      this.buses[b] = g;
    }
    this.buses.music.connect(this.reverbSend);
    this.buses.ambient.connect(this.reverbSend);
    this.noiseBuf = this.noise(2);
    this.applyVolumes();
    this.startAmbient();
    this.nextNote = ctx.currentTime + 0.2;
    this.timer = setInterval(() => this.schedule(), 100);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = prefs.vol;
    this.master.gain.setTargetAtTime(prefs.muted ? 0 : v.master, t, 0.05);
    this.buses.music.gain.setTargetAtTime(v.music * 0.5, t, 0.1);
    this.buses.ambient.gain.setTargetAtTime(v.ambient * 0.4, t, 0.1);
    this.buses.ui.gain.setTargetAtTime(v.ui * 0.5, t, 0.05);
    this.buses.sfx.gain.setTargetAtTime(v.sfx * 0.6, t, 0.05);
  }

  /** game intensity 0..1 (era progress, active abilities, evolution ready) → music layers */
  setIntensity(x: number): void {
    this.intensity = Math.max(0, Math.min(1, x));
    this.applyLayers();
  }

  private applyLayers(): void {
    const i = this.intensity;
    this.layerLevel = { mPad: 1, mArp: Math.min(1, 0.25 + i * 1.2), mPulse: i > 0.55 ? Math.min(1, (i - 0.55) * 3) : 0, mLead: i > 0.85 ? (i - 0.85) * 6.6 : 0 };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const duck = this.ducked ? 0.15 : 1;
    for (const k of Object.keys(this.layerLevel) as (keyof typeof this.layerLevel)[]) this.buses[k].gain.setTargetAtTime(this.layerLevel[k] * duck, t, 1.5);
  }

  /** Cinematic cue for sequences: riser → impact chord, regular music ducked meanwhile. */
  cue(kind: string): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const m = ERAS[this.era - 1]!.music;
    const big = kind === 'evolution' || kind === 'infinity' || kind === 'reality';
    const rise = big ? 2.6 : 1.4;
    this.ducked = true; this.applyLayers();
    setTimeout(() => { this.ducked = false; this.applyLayers(); }, (rise + (big ? 6 : 3.5)) * 1000);
    // riser: band-passed noise sweeping up + rising fifth stack
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.5;
    f.frequency.setValueAtTime(300, now); f.frequency.exponentialRampToValueAtTime(5200, now + rise);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(big ? 0.22 : 0.12, now + rise); g.gain.exponentialRampToValueAtTime(0.0001, now + rise + 0.25);
    src.connect(f).connect(g).connect(this.buses.sfx); src.start(now); src.stop(now + rise + 0.4);
    for (const [i, d] of [0, 7, 12].entries()) this.voice('sfx', mtof(m.root + d), now + i * 0.15, rise, { type: 'sawtooth', gain: 0.025, attack: rise * 0.8, cutoff: 1800, release: 0.3, glide: 1.06 });
    // impact: sub drop + wide chord with long tail
    const t = now + rise;
    this.voice('sfx', mtof(m.root - 24), t, 2.5, { type: 'sine', gain: big ? 0.3 : 0.18, attack: 0.01, release: 2.5, glide: 0.5 });
    this.noiseHit('sfx', t, 1.2, 180, 0.6, big ? 0.25 : 0.12);
    const scale = MODES[m.mode]!;
    const chord = big ? [0, 4, 7, 11, 14, 16] : [0, 4, 7, 11];
    for (const [i, idx] of chord.entries()) {
      const n = scale[idx % 7]! + 12 * Math.floor(idx / 7);
      this.voice('sfx', mtof(m.root + 12 + n), t + i * 0.03, big ? 5 : 3, { type: i % 2 ? 'triangle' : 'sawtooth', gain: 0.03, attack: 0.05, cutoff: 2600, release: big ? 4 : 2.5, detune: (i - 2) * 4 });
    }
  }

  setEra(era: number): void {
    if (era === this.era) return;
    this.era = era;
    this.chordIdx = 0;
    if (this.ctx) { this.stopAmbient(); this.startAmbient(); }
  }

  // ------------------------------------------------------------ helpers

  private rnd(): number {
    this.rand = (this.rand * 16807) % 2147483647;
    return this.rand / 2147483647;
  }

  private noise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private impulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  private voice(bus: Bus, freq: number, t: number, dur: number, opts: { type?: OscillatorType; gain?: number; attack?: number; release?: number; cutoff?: number; detune?: number; glide?: number } = {}): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (opts.glide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq * opts.glide), t + dur);
    if (opts.detune) osc.detune.value = opts.detune;
    const g = ctx.createGain();
    const a = opts.attack ?? 0.01, r = opts.release ?? 0.2, peak = opts.gain ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur - r));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + r);
    let node: AudioNode = osc;
    if (opts.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.cutoff;
      osc.connect(f);
      node = f;
    }
    node.connect(g).connect(this.buses[bus]);
    osc.start(t);
    osc.stop(t + dur + r + 0.05);
  }

  private noiseHit(bus: Bus, t: number, dur: number, freq: number, q: number, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.buses[bus]);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  // ------------------------------------------------------------ music

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const m = ERAS[this.era - 1]!.music;
    const scale = MODES[m.mode]!;
    const stepDur = 60 / m.tempo / 2; // eighth notes
    const lowPower = prefs.powerSave;
    while (this.nextNote < ctx.currentTime + 0.3) {
      const t = this.nextNote;
      const bar = Math.floor(this.step / 16);
      const pos = this.step % 16;
      // chord progression: I – VI – IV – V style degrees in the mode
      const prog = [0, 5, 3, 4];
      const deg = prog[(bar + this.chordIdx) % prog.length]!;
      const chord = [0, 2, 4].map((i) => scale[(deg + i) % 7]! + 12 * Math.floor((deg + i) / 7));
      if (pos === 0) {
        // pad: three detuned saws through a low-pass, long attack
        const cutoff = 600 + m.brightness * 2400;
        for (const n of chord) {
          const f = mtof(m.root + 12 + n);
          this.voice('mPad', f, t, stepDur * 16, { type: 'sawtooth', gain: 0.035, attack: 1.6, release: 2.2, cutoff, detune: -7 });
          if (!lowPower) this.voice('mPad', f, t, stepDur * 16, { type: 'sawtooth', gain: 0.03, attack: 1.8, release: 2.2, cutoff, detune: 7 });
        }
        this.voice('mPad', mtof(m.root - 12 + chord[0]!), t, stepDur * 15, { type: 'triangle', gain: 0.12, attack: 0.3, release: 1.2 });
      }
      // lead: slow counter-melody when an evolution is near (highest layer)
      if (this.layerLevel.mLead > 0.01 && pos % 8 === 4 && this.rnd() < 0.7) {
        const n = scale[(deg + 2 + Math.floor(this.rnd() * 4)) % 7]!;
        this.voice('mLead', mtof(m.root + 24 + n), t, stepDur * 3.5, { type: 'sine', gain: 0.06, attack: 0.25, release: 1.2 });
      }
      // arpeggio: sparse, density rises with brightness
      const density = 0.25 + m.brightness * 0.45;
      if (pos % 2 === 0 && this.rnd() < density) {
        const n = chord[Math.floor(this.rnd() * 3)]! + 12 * (1 + Math.floor(this.rnd() * 2));
        this.voice('mArp', mtof(m.root + n), t, stepDur * 1.5, { type: this.era >= 8 ? 'sine' : 'triangle', gain: 0.05, attack: 0.005, release: 0.6 });
      }
      // rhythmic pulse layer (activity): soft kick + era-coloured tick
      if (this.layerLevel.mPulse > 0.01 && !lowPower) {
        if (pos % 8 === 0) this.voice('mPulse', 70, t, 0.18, { type: 'sine', gain: 0.16, attack: 0.003, release: 0.12, glide: 0.5 });
        if (pos % 4 === 2) this.noiseHit('mPulse', t, 0.05, this.era <= 5 ? 5000 : 8000, 3, 0.025);
      }
      // soundscape texture events
      if (!lowPower) this.texture(t);
      this.step++;
      this.nextNote += stepDur;
    }
  }

  private startAmbient(): void {
    const ctx = this.ctx!;
    const m = ERAS[this.era - 1]!.music;
    const sc = SCAPES[this.era - 1]!;
    const t0 = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.0001;
    out.gain.exponentialRampToValueAtTime(1, t0 + 4);
    out.connect(this.buses.ambient);
    const sources: AudioScheduledSourceNode[] = [];
    // noise bed with slow movement
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = sc.bed > 1200 ? 'bandpass' : 'lowpass';
    f.frequency.value = sc.bed;
    f.Q.value = sc.bedQ;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = sc.lfo;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = sc.bed * 0.45;
    lfo.connect(lfoGain).connect(f.frequency);
    const g = ctx.createGain();
    g.gain.value = sc.bedGain;
    src.connect(f).connect(g).connect(out);
    sources.push(src, lfo);
    // drone partials (slightly detuned → beating)
    for (const [i, r] of sc.drone.entries()) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = mtof(m.root - 24) * r;
      o.detune.value = (i % 2 ? 1 : -1) * (3 + i * 2);
      const dg = ctx.createGain();
      dg.gain.value = 0.1 / (1 + i * 0.8);
      o.connect(dg).connect(out);
      sources.push(o);
    }
    // electrical hum (with a harmonic)
    if (sc.hum) {
      for (const [h, gv] of [[1, 0.035], [3, 0.012]] as const) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = sc.hum * h;
        const hg = ctx.createGain();
        hg.gain.value = gv;
        o.connect(hg).connect(out);
        sources.push(o);
      }
    }
    for (const n of sources) n.start();
    this.ambientNodes = [out, ...sources];
  }

  private stopAmbient(): void {
    const ctx = this.ctx!;
    const [out, ...sources] = this.ambientNodes as [GainNode, ...AudioScheduledSourceNode[]];
    if (!out) return;
    const t = ctx.currentTime;
    out.gain.setTargetAtTime(0.0001, t, 0.8);
    for (const n of sources) n.stop(t + 4);
    this.ambientNodes = [];
  }

  /** sparse, era-specific events on top of the bed */
  private texture(t: number): void {
    const sc = SCAPES[this.era - 1]!;
    if (t < this.texAt || this.rnd() > sc.rate) return;
    const m = ERAS[this.era - 1]!.music;
    const r = () => this.rnd();
    switch (sc.texture) {
      case 'bubbles': this.voice('ambient', 300 + r() * 500, t, 0.05, { type: 'sine', gain: 0.05, release: 0.08, glide: 1.8 }); break;
      case 'clanks': this.noiseHit('ambient', t, 0.35, 1500 + r() * 1500, 18, 0.18); this.voice('ambient', 180 + r() * 90, t, 0.3, { type: 'triangle', gain: 0.04, release: 0.5, glide: 0.97 }); break;
      case 'chirps': for (let i = 0; i < 3; i++) this.voice('ambient', 2400 + r() * 2400, t + i * 0.05, 0.02, { type: 'square', gain: 0.012, release: 0.02, cutoff: 6000 }); break;
      case 'traffic': this.noiseHit('ambient', t, 2.5, 500 + r() * 300, 1.2, 0.08); break;
      case 'radio': this.noiseHit('ambient', t, 0.12, 2500, 1, 0.06); if (r() < 0.4) this.voice('ambient', 1000, t + 0.15, 0.08, { type: 'sine', gain: 0.03, release: 0.05 }); break;
      case 'shimmer': this.voice('ambient', mtof(m.root + 36 + [0, 7, 12, 19][Math.floor(r() * 4)]!), t, 1.5, { type: 'sine', gain: 0.02, attack: 0.8, release: 1.8 }); break;
      case 'choir': for (const d of [0, 7]) this.voice('ambient', mtof(m.root + 12 + d), t, 4, { type: 'sawtooth', gain: 0.012, attack: 1.8, release: 2.5, cutoff: 900 }); break;
      case 'pings': this.voice('ambient', mtof(m.root + 36 + Math.floor(r() * 24)), t, 0.04, { type: 'sine', gain: 0.035, release: 0.5 }); break;
      case 'pressure': this.voice('ambient', mtof(m.root - 36), t, 5, { type: 'sine', gain: 0.18, attack: 2.5, release: 2.5, glide: 0.8 }); this.noiseHit('ambient', t + 1.5, 3, 140, 0.7, 0.08); break;
      case 'swells': this.voice('ambient', mtof(m.root + 12 + Math.floor(r() * 12)), t, 2.5, { type: 'sawtooth', gain: 0.018, attack: 2.2, release: 0.15, cutoff: 1400, detune: 25 }); break;
      case 'bells': for (const h of [1, 2.76, 5.4]) this.voice('ambient', mtof(m.root + 24 + [0, 4, 7, 11][Math.floor(r() * 4)]!) * h, t, 0.05, { type: 'sine', gain: 0.025 / h, release: 2.2 }); break;
      case 'harmonics': { const h = 2 + Math.floor(r() * 8); this.voice('ambient', mtof(m.root - 12) * h, t, 3, { type: 'sine', gain: 0.03 / Math.sqrt(h), attack: 1.2, release: 2.5 }); break; }
    }
    this.texAt = t + 0.4 + r() * 1.2;
  }

  /** dev: preview the soundscape of any era without changing the game */
  previewEra(era: number): void {
    this.unlock();
    this.setEra(era);
  }
  get currentIntensity(): number { return this.intensity; }

  // ------------------------------------------------------------ sfx

  play(id: SfxId): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // rate limit identical sounds (MAX buying, autobuyers …)
    const last = this.lastPlay[id] ?? -1;
    if (now - last < (id === 'buy' || id === 'buyBig' ? 0.14 : 0.05)) return;
    this.lastPlay[id] = now;
    const root = ERAS[this.era - 1]!.music.root;
    const scale = MODES[ERAS[this.era - 1]!.music.mode]!;
    const note = (i: number) => mtof(root + 24 + scale[i % 7]! + 12 * Math.floor(i / 7));
    switch (id) {
      case 'click': this.voice('ui', 1800, now, 0.02, { type: 'square', gain: 0.03, release: 0.03, cutoff: 3000 }); break;
      case 'toggle': this.voice('ui', 900, now, 0.03, { type: 'triangle', gain: 0.06, release: 0.05 }); this.voice('ui', 1350, now + 0.04, 0.03, { type: 'triangle', gain: 0.05, release: 0.05 }); break;
      case 'open': this.voice('ui', 520, now, 0.08, { type: 'sine', gain: 0.05, glide: 1.6, release: 0.1 }); break;
      case 'close': this.voice('ui', 700, now, 0.08, { type: 'sine', gain: 0.04, glide: 0.6, release: 0.1 }); break;
      case 'pulse': {
        const f = note(Math.floor(Math.random() * 5));
        this.voice('sfx', f, now, 0.06, { type: 'triangle', gain: 0.12, release: 0.35 });
        this.voice('sfx', f * 2, now, 0.04, { type: 'sine', gain: 0.05, release: 0.25 });
        break;
      }
      case 'buy': this.voice('sfx', note(4), now, 0.04, { type: 'sine', gain: 0.035, release: 0.12 }); break; // deliberately soft: no noise burst per purchase
      case 'buyBig': [0, 2, 4].forEach((d, i) => this.voice('sfx', note(d + 7), now + i * 0.045, 0.06, { type: 'triangle', gain: 0.08, release: 0.25 })); break;
      case 'research': [0, 4, 7, 9].forEach((d, i) => this.voice('sfx', note(d + 2), now + i * 0.07, 0.12, { type: 'sine', gain: 0.09, release: 0.5 })); break;
      case 'achievement': [0, 2, 4, 7].forEach((d, i) => this.voice('sfx', note(d + 7), now + i * 0.09, 0.15, { type: 'triangle', gain: 0.08, release: 0.7 })); break;
      case 'error': this.voice('sfx', 160, now, 0.12, { type: 'square', gain: 0.05, cutoff: 700, release: 0.08 }); break;
      case 'event': this.voice('sfx', note(0), now, 0.25, { type: 'sine', gain: 0.1, release: 0.6 }); this.voice('sfx', note(3), now + 0.18, 0.3, { type: 'sine', gain: 0.09, release: 0.8 }); break;
      case 'discharge': this.noiseHit('sfx', now, 0.6, 800, 0.8, 0.2); this.voice('sfx', 90, now, 0.5, { type: 'sawtooth', gain: 0.08, glide: 3, cutoff: 1500, release: 0.4 }); break;
      case 'launch': this.noiseHit('sfx', now, 1.4, 400, 0.5, 0.18); this.voice('sfx', 60, now, 1.2, { type: 'sawtooth', gain: 0.06, glide: 4, cutoff: 900, release: 0.6 }); break;
      case 'era': {
        for (const [i, d] of [0, 4, 7, 11, 14].entries()) this.voice('sfx', mtof(root + 12 + d), now + i * 0.12, 2.4, { type: 'sawtooth', gain: 0.04, attack: 0.4, cutoff: 2200, release: 2.5 });
        this.voice('sfx', mtof(root - 12), now, 3, { type: 'sine', gain: 0.18, attack: 0.2, release: 3 });
        break;
      }
      case 'prestige': {
        this.noiseHit('sfx', now, 2.2, 1200, 0.4, 0.15);
        for (const [i, d] of [0, 7, 12, 16, 19, 24].entries()) this.voice('sfx', mtof(root + d), now + i * 0.09, 2.2, { type: 'sine', gain: 0.07, attack: 0.05, release: 2.5, glide: 1.003 });
        break;
      }
    }
  }
}

/** Silent fallback when Web Audio is unavailable (tests, old browsers). */
export class NullAudio implements AudioApi {
  unlock(): void {}
  play(): void {}
  setEra(): void {}
  applyVolumes(): void {}
  state(): string { return 'deaktiviert'; }
}
