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
    } else if (name === 'gust') {
      this.windGain.gain.setTargetAtTime(0.7, t, 0.4); this.windGain.gain.setTargetAtTime(0.35, t + 2, 1.2);
    }
  }

  update(dt, time) {
    if (!this.ctx) return;
    // wandering wind
    this.windFilter.frequency.value = 380 + Math.sin(time * 0.13) * 160 + Math.sin(time * 0.71) * 60;
  }
}
