// DOM layer for cutscenes: letterbox bars, fades, dialogue box with typewriter
// text + speaker name, centred captions, title cards, hold-to-skip meter, objective line.
export class CutsceneUI {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.top = $('lb-top'); this.bottom = $('lb-bottom'); this.fadeEl = $('fade');
    this.dlg = $('dialogue'); this.speaker = $('dlg-speaker'); this.text = $('dlg-text');
    this.caption = $('caption'); this.card = $('card'); this.cardTitle = $('card-title'); this.cardSub = $('card-sub');
    this.skip = $('skip'); this.skipBar = $('skip-bar'); this.objective = $('objective');
    this.line = null; this.captionLine = null; this.cardTimer = 0;
  }
  letterbox(on) { document.body.classList.toggle('cinematic', on); }
  fade(to, seconds) {
    const f = this.fadeEl;
    f.style.transition = seconds > 0 ? `opacity ${seconds}s ease-in-out` : 'none';
    f.style.opacity = String(to);
  }
  say(speaker, text, dur) {
    const target = speaker ? 'line' : 'captionLine';
    this[target] = { speaker, text, dur, t: 0 };
    if (speaker) { this.speaker.textContent = speaker; this.speaker.dataset.who = speaker.toLowerCase(); this.text.textContent = ''; this.dlg.classList.add('show'); }
    else { this.caption.textContent = ''; this.caption.classList.add('show'); }
  }
  showCard(title, sub, dur) {
    this.cardTitle.textContent = title; this.cardSub.textContent = sub ?? '';
    this.card.classList.add('show'); this.cardTimer = dur;
  }
  setObjective(text) {
    this.objective.textContent = text ?? '';
    this.objective.classList.toggle('show', !!text);
    if (text) { this.objective.classList.remove('pulse'); void this.objective.offsetWidth; this.objective.classList.add('pulse'); }
  }
  setSkip(progress, visible) {
    this.skip.classList.toggle('show', visible);
    this.skipBar.style.width = `${Math.round(progress * 100)}%`;
  }
  clear() {
    this.line = this.captionLine = null;
    this.dlg.classList.remove('show'); this.caption.classList.remove('show'); this.card.classList.remove('show');
    this.setSkip(0, false);
  }
  update(dt) {
    for (const key of ['line', 'captionLine']) {
      const l = this[key]; if (!l) continue;
      l.t += dt;
      const n = Math.min(l.text.length, Math.floor(l.t * 42));         // typewriter, 42 chars/s
      const el = key === 'line' ? this.text : this.caption;
      const shown = l.text.slice(0, n);
      if (el.textContent !== shown) el.textContent = shown;
      if (l.t > l.dur) { this[key] = null; (key === 'line' ? this.dlg : this.caption).classList.remove('show'); }
    }
    if (this.cardTimer > 0) { this.cardTimer -= dt; if (this.cardTimer <= 0) this.card.classList.remove('show'); }
  }
}
