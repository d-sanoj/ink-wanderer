// Minimal DOM HUD: title card, controls hint, FPS counter, toast messages, fade.
export class Hud {
  constructor() {
    this.el = {
      title: document.getElementById('title'),
      hint: document.getElementById('hint'),
      fps: document.getElementById('fps'),
      toast: document.getElementById('toast'),
      fade: document.getElementById('fade'),
    };
    this.frames = 0; this.acc = 0;
    this.fpsVisible = false;
    this.toastTimer = 0;
  }
  hideTitle() { this.el.title.classList.add('hidden'); this.el.hint.classList.remove('hidden'); }
  get titleVisible() { return !this.el.title.classList.contains('hidden'); }
  toggleHint() { this.el.hint.classList.toggle('hidden'); }
  toggleFps() { this.fpsVisible = !this.fpsVisible; this.el.fps.classList.toggle('hidden', !this.fpsVisible); }
  toast(text, seconds = 2.5) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    this.toastTimer = seconds;
  }
  hideToast() { this.toastTimer = 0; this.el.toast.classList.remove('show'); }
  flashFade(seconds = 0.9) {
    const f = this.el.fade;
    f.style.transition = 'none'; f.style.opacity = '1';
    requestAnimationFrame(() => { f.style.transition = `opacity ${seconds}s ease-in`; f.style.opacity = '0'; });
  }
  update(dt) {
    this.frames++; this.acc += dt;
    if (this.acc >= 0.5) {
      if (this.fpsVisible) this.el.fps.textContent = `${Math.round(this.frames / this.acc)} fps`;
      this.frames = 0; this.acc = 0;
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('show');
    }
  }
}
