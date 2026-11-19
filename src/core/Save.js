// localStorage save + settings.
const SAVE_KEY = 'inkwanderer.save.v1';
const SETTINGS_KEY = 'inkwanderer.settings.v1';

export const DEFAULT_SETTINGS = { volume: 0.8, sensitivity: 1.0, invertY: false, outlines: true, hatching: true, difficulty: 'normal', minimap: true, northUp: false, compass: true, guideFx: true, autoHint: true };

export const Save = {
  has() { try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; } },
  load() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; } },
  write(data) { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ...data, v: 1, savedAt: Date.now() })); return true; } catch { return false; } },
  clear() { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } },
  settings() {
    try { return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY)) ?? {}) }; } catch { return { ...DEFAULT_SETTINGS }; }
  },
  writeSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ } },
};
