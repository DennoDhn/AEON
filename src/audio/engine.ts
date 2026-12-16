/**
 * Generative procedural audio. Everything is synthesized with Web Audio –
 * no audio files, fully offline.
 *
 *  master ─┬─ music   (pads + arpeggio + bass, per-era scale/tempo/brightness)
 *          ├─ ambient (filtered noise bed + slow drones)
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

type Bus = 'music' | 'ambient' | 'ui' | 'sfx';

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
          this.voice('music', f, t, stepDur * 16, { type: 'sawtooth', gain: 0.035, attack: 1.6, release: 2.2, cutoff, detune: -7 });
          if (!lowPower) this.voice('music', f, t, stepDur * 16, { type: 'sawtooth', gain: 0.03, attack: 1.8, release: 2.2, cutoff, detune: 7 });
        }
        this.voice('music', mtof(m.root - 12 + chord[0]!), t, stepDur * 15, { type: 'triangle', gain: 0.12, attack: 0.3, release: 1.2 });
      }
      // arpeggio: sparse, density rises with brightness
      const density = 0.25 + m.brightness * 0.45;
      if (pos % 2 === 0 && this.rnd() < density) {
        const n = chord[Math.floor(this.rnd() * 3)]! + 12 * (1 + Math.floor(this.rnd() * 2));
        this.voice('music', mtof(m.root + n), t, stepDur * 1.5, { type: this.era >= 8 ? 'sine' : 'triangle', gain: 0.05, attack: 0.005, release: 0.6 });
      }
      // gentle pulse on later industrial eras
      if (this.era >= 2 && this.era <= 5 && pos % 4 === 0 && !lowPower) this.noiseHit('music', t, 0.08, 4000, 2, 0.03);
      this.step++;
      this.nextNote += stepDur;
    }
  }

  private startAmbient(): void {
    const ctx = this.ctx!;
    const m = ERAS[this.era - 1]!.music;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 220 + m.brightness * 500;
    f.Q.value = 0.7;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 120;
    lfo.connect(lfoGain).connect(f.frequency);
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 3);
    src.connect(f).connect(g).connect(this.buses.ambient);
    const drone = ctx.createOscillator();
    drone.type = 'sine';
    drone.frequency.value = mtof(m.root - 24);
    const dg = ctx.createGain();
    dg.gain.value = 0.0001;
    dg.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 4);
    drone.connect(dg).connect(this.buses.ambient);
    src.start();
    lfo.start();
    drone.start();
    this.ambientNodes = [src, lfo, drone, g, dg];
  }

  private stopAmbient(): void {
    const ctx = this.ctx!;
    const [src, lfo, drone, g, dg] = this.ambientNodes as [AudioBufferSourceNode, OscillatorNode, OscillatorNode, GainNode, GainNode];
    if (!src) return;
    const t = ctx.currentTime;
    g.gain.setTargetAtTime(0.0001, t, 0.6);
    dg.gain.setTargetAtTime(0.0001, t, 0.6);
    for (const n of [src, lfo, drone]) n.stop(t + 3);
    this.ambientNodes = [];
  }

  // ------------------------------------------------------------ sfx

  play(id: SfxId): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // rate limit identical sounds (MAX buying, autobuyers …)
    const last = this.lastPlay[id] ?? -1;
    if (now - last < 0.05) return;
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
      case 'buy': this.voice('sfx', note(4), now, 0.05, { type: 'triangle', gain: 0.08, release: 0.15 }); this.noiseHit('sfx', now, 0.05, 3000, 4, 0.05); break;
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
