import { Save } from '../core/Save.js';

/** Pause menu with settings. Calls back into the game through the handlers object. */
export class PauseMenu {
  constructor(handlers) {
    this.h = handlers;
    this.el = document.getElementById('pause');
    this.settings = Save.settings();
    const $ = (id) => document.getElementById(id);
    $('p-resume').onclick = () => this.h.resume();
    $('p-save').onclick = () => { this.h.save(); this.flash('Saved.'); };
    $('p-quit').onclick = () => this.h.quit();
    const bind = (id, key, parse = (v) => v) => {
      const input = $(id);
      if (input.type === 'checkbox') input.checked = !!this.settings[key]; else input.value = this.settings[key];
      input.oninput = input.onchange = () => {
        this.settings[key] = input.type === 'checkbox' ? input.checked : parse(input.value);
        Save.writeSettings(this.settings); this.h.apply(this.settings);
      };
    };
    bind('s-volume', 'volume', Number);
    bind('s-sens', 'sensitivity', Number);
    bind('s-invert', 'invertY');
    bind('s-outlines', 'outlines');
    bind('s-hatching', 'hatching');
    bind('s-difficulty', 'difficulty');
    bind('s-minimap', 'minimap'); bind('s-northup', 'northUp'); bind('s-compass', 'compass');
    bind('s-guidefx', 'guideFx'); bind('s-autohint', 'autoHint');
  }
  get open() { return !this.el.classList.contains('hidden'); }
  show() { this.el.classList.remove('hidden'); document.getElementById('p-resume').focus(); }
  hide() { this.el.classList.add('hidden'); }
  flash(t) { const m = document.getElementById('p-msg'); m.textContent = t; setTimeout(() => (m.textContent = ''), 1500); }
}
