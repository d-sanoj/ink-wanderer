// Procedural ambient audio (WebAudio, no assets). Replace cue() handlers with
// recorded music / SFX later; the rest of the game only calls start(), setMood(), cue().
export class AudioManager {
  constructor() { this.ctx = null; this.mood = 'explore'; this.muted = false; }

  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.volume ?? 0.8; this.master.connect(ctx.destination);

    // wind: looping noise through a wandering band-pass
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { b = 0.985 * b + 0.15 * (Math.random() * 2 - 1); d[i] = b; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 500; this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.0;
    src.connect(this.windFilter).connect(this.windGain).connect(this.master); src.start();
    this.windGain.gain.linearRampToValueAtTime(0.35, ctx.currentTime + 3);

    // pad: soft minor drone (A2, E3, C4, G4), slowly detuned
    this.padGain = ctx.createGain(); this.padGain.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    this.padGain.connect(lp).connect(this.master);
    for (const [f, type, g] of [[110, 'sine', 0.5], [164.8, 'triangle', 0.25], [261.6, 'sine', 0.22], [392, 'sine', 0.12]]) {
      for (const det of [-4, 4]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det;
        const og = ctx.createGain(); og.gain.value = g * 0.5; o.connect(og).connect(this.padGain); o.start();
      }
    }
    this.setMood(this.mood, 0.1);
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  setMood(mood, fade = 2.5) {
    this.mood = mood;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const pad = { explore: 0.035, cutscene: 0.1, ending: 0.14, title: 0.06 }[mood] ?? 0.04;
    this.padGain.gain.cancelScheduledValues(t);
    this.padGain.gain.setValueAtTime(this.padGain.gain.value, t);
    this.padGain.gain.linearRampToValueAtTime(this.muted ? 0 : pad, t + fade);
  }

  /** One-shot cues used by cutscenes and gameplay. */
  cue(name) {
    const ctx = this.ctx; if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    if (name === 'chime' || name === 'bell') {
      const base = name === 'bell' ? 220 : 659;
      for (const [m, g] of [[1, 0.25], [2.76, 0.08], [5.4, 0.04]]) {
        const o = ctx.createOscillator(); o.frequency.value = base * m;
        const e = ctx.createGain(); e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.0001, t + (name === 'bell' ? 6 : 2.5));
        o.connect(e).connect(this.master); o.start(t); o.stop(t + 6.5);
      }
    } else if (name === 'thud' || name === 'land') {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(name === 'thud' ? 140 : 90, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.5);
      const e = ctx.createGain(); e.gain.setValueAtTime(name === 'thud' ? 0.9 : 0.25, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
      o.connect(e).connect(this.master); o.start(t); o.stop(t + 0.9);
    } else if (name === 'flutter') {
      for (let i = 0; i < 6; i++) {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 1800 + Math.random() * 600;
        const e = ctx.createGain(); const s = t + i * 0.05;
        e.gain.setValueAtTime(0.0001, s); e.gain.exponentialRampToValueAtTime(0.03, s + 0.01); e.gain.exponentialRampToValueAtTime(0.0001, s + 0.04);
        o.connect(e).connect(this.master); o.start(s); o.stop(s + 0.05);
      }
    } else if (name === 'guide' || name === 'guideSoft') {
      // whoosh of wind + a rising three-note chime (softer for the automatic hint)
      const k = name === 'guide' ? 1 : 0.5;
      this._burst(t, { dur: 1.3, f0: 300, f1: 2600, q: 0.7, g: 0.22 * k });
      this._burst(t + 0.25, { dur: 1.0, f0: 1800, f1: 500, q: 0.9, g: 0.12 * k });
      [784, 988, 1319].forEach((f, i) => this._tone(t + 0.15 + i * 0.12, { dur: 1.1, f0: f, f1: f, g: 0.05 * k, type: 'sine' }));
      if (this.windGain) { this.windGain.gain.setTargetAtTime(0.65, t, 0.3); this.windGain.gain.setTargetAtTime(0.35, t + 1.6, 1.0); }
    } else if (name === 'gust') {
      this.windGain.gain.setTargetAtTime(0.7, t, 0.4); this.windGain.gain.setTargetAtTime(0.35, t + 2, 1.2);
    }
  }

  _noise() {
    if (this._nb) return this._nb;
    const ctx = this.ctx, len = ctx.sampleRate, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return (this._nb = b);
  }
  _burst(t, { dur = 0.2, f0 = 800, f1 = 300, q = 1, g = 0.4, type = 'bandpass' }) {
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this._noise();
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.Q.value = q;
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const e = ctx.createGain(); e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl).connect(e).connect(this.master); src.start(t); src.stop(t + dur + 0.05);
  }
  _tone(t, { dur = 0.3, f0 = 200, f1 = 60, g = 0.4, type = 'sine' }) {
    const ctx = this.ctx, o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const e = ctx.createGain(); e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(e).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  /** Procedural combat SFX. */
  combat(name) {
    const ctx = this.ctx; if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    switch (name) {
      case 'swish': this._burst(t, { dur: 0.16, f0: 2400, f1: 600, q: 2, g: 0.25 }); break;
      case 'swish_heavy': this._burst(t, { dur: 0.3, f0: 1400, f1: 200, q: 1.5, g: 0.35 }); break;
      case 'swish_small': this._burst(t, { dur: 0.12, f0: 3000, f1: 1200, q: 3, g: 0.12 }); break;
      case 'swish_big': this._burst(t, { dur: 0.4, f0: 900, f1: 120, q: 1, g: 0.4 }); break;
      case 'hit': this._tone(t, { dur: 0.12, f0: 180, f1: 50, g: 0.6 }); this._burst(t, { dur: 0.08, f0: 3000, f1: 1500, q: 1, g: 0.3 }); break;
      case 'hit_heavy': this._tone(t, { dur: 0.25, f0: 120, f1: 35, g: 0.8 }); this._burst(t, { dur: 0.15, f0: 1800, f1: 400, q: 0.8, g: 0.4 }); break;
      case 'clang': for (const f of [1250, 1870, 2640]) this._tone(t, { dur: 0.35, f0: f, f1: f * 0.98, g: 0.08, type: 'triangle' }); break;
      case 'parry': for (const f of [880, 1320, 1760, 2637]) this._tone(t, { dur: 0.7, f0: f, f1: f, g: 0.09, type: 'triangle' }); this._burst(t, { dur: 0.1, f0: 5000, f1: 3000, q: 2, g: 0.2 }); break;
      case 'block': this._tone(t, { dur: 0.12, f0: 400, f1: 200, g: 0.3, type: 'square' }); break;
      case 'hurt': this._tone(t, { dur: 0.3, f0: 300, f1: 90, g: 0.35, type: 'sawtooth' }); this._burst(t, { dur: 0.15, f0: 900, f1: 300, g: 0.3 }); break;
      case 'dodge': this._burst(t, { dur: 0.25, f0: 600, f1: 2000, q: 0.8, g: 0.15 }); break;
      case 'empty': this._tone(t, { dur: 0.15, f0: 160, f1: 140, g: 0.15, type: 'square' }); break;
      case 'kill': this._burst(t, { dur: 0.5, f0: 1200, f1: 150, q: 0.7, g: 0.3 }); this._tone(t, { dur: 0.4, f0: 220, f1: 55, g: 0.4 }); break;
      case 'tele_small': this._tone(t, { dur: 0.15, f0: 900, f1: 1300, g: 0.08, type: 'square' }); break;
      case 'tele_big': this._tone(t, { dur: 0.5, f0: 140, f1: 220, g: 0.25, type: 'sawtooth' }); break;
      case 'tele_cast': for (let i = 0; i < 4; i++) this._tone(t + i * 0.12, { dur: 0.1, f0: 600 + i * 200, f1: 700 + i * 200, g: 0.06, type: 'triangle' }); break;
      case 'cast': this._burst(t, { dur: 0.3, f0: 400, f1: 2400, q: 2, g: 0.2 }); break;
      case 'blink': this._burst(t, { dur: 0.2, f0: 3000, f1: 300, q: 4, g: 0.15 }); break;
      case 'slam_small': this._tone(t, { dur: 0.4, f0: 100, f1: 30, g: 0.7 }); this._burst(t, { dur: 0.3, f0: 600, f1: 100, type: 'lowpass', g: 0.5 }); break;
      case 'slam_big': this._tone(t, { dur: 0.9, f0: 70, f1: 22, g: 1.0 }); this._burst(t, { dur: 0.7, f0: 500, f1: 60, type: 'lowpass', g: 0.7 }); break;
      case 'dash': this._burst(t, { dur: 0.45, f0: 300, f1: 1800, q: 1, g: 0.25 }); break;
      case 'burrow': this._burst(t, { dur: 1.4, f0: 200, f1: 60, type: 'lowpass', g: 0.5 }); break;
      case 'erupt': this._burst(t, { dur: 1.2, f0: 900, f1: 80, type: 'lowpass', g: 0.8 }); this._tone(t, { dur: 1.0, f0: 60, f1: 25, g: 0.9 }); break;
      case 'roar': {
        for (const [f, g] of [[70, 0.35], [105, 0.25], [143, 0.18]]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * 0.8, t); o.frequency.linearRampToValueAtTime(f * 1.2, t + 0.6); o.frequency.linearRampToValueAtTime(f * 0.7, t + 2.2);
          const fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.setValueAtTime(400, t); fl.frequency.linearRampToValueAtTime(900, t + 0.6); fl.frequency.linearRampToValueAtTime(300, t + 2.2); fl.Q.value = 2;
          const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(g, t + 0.2); e.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
          o.connect(fl).connect(e).connect(this.master); o.start(t); o.stop(t + 2.5);
        }
        this._burst(t, { dur: 2.2, f0: 700, f1: 200, q: 0.6, g: 0.3 });
        break;
      }
      case 'charge_ready': this._tone(t, { dur: 0.3, f0: 1200, f1: 2400, g: 0.1, type: 'triangle' }); break;
      case 'lantern': for (const f of [523, 659, 784, 1047]) this._tone(t, { dur: 1.4, f0: f, f1: f, g: 0.07, type: 'sine' }); this._burst(t, { dur: 0.4, f0: 4000, f1: 500, g: 0.3 }); break;
      case 'reward': for (let i = 0; i < 5; i++) this._tone(t + i * 0.09, { dur: 0.8, f0: [523, 659, 784, 988, 1175][i], f1: [523, 659, 784, 988, 1175][i], g: 0.08, type: 'triangle' }); break;
      case 'death': this._tone(t, { dur: 2.0, f0: 220, f1: 55, g: 0.4, type: 'triangle' }); break;
    }
  }

  setCombatMusic(on) {
    if (!this.ctx) return;
    if (on && !this._drum) {
      // simple taiko-ish pulse while fighting
      this._drum = setInterval(() => {
        const t = this.ctx.currentTime;
        this._tone(t, { dur: 0.25, f0: 90, f1: 40, g: 0.35 });
        this._tone(t + 0.3, { dur: 0.2, f0: 90, f1: 45, g: 0.18 });
        if (this._boss) this._tone(t + 0.45, { dur: 0.2, f0: 70, f1: 35, g: 0.3 });
      }, 600);
    } else if (!on && this._drum) { clearInterval(this._drum); this._drum = null; }
  }

  update(dt, time) {
    if (!this.ctx) return;
    // wandering wind
    this.windFilter.frequency.value = 380 + Math.sin(time * 0.13) * 160 + Math.sin(time * 0.71) * 60;
  }
}
