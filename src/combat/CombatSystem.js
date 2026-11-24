import * as THREE from 'three';
import { CombatFX } from './vfx.js';
import { PlayerCombat } from './PlayerCombat.js';
import { ENEMY_TYPES, Projectiles } from './enemies.js';
import { Leviathan } from './Boss.js';
import { ENCOUNTERS, DIFFICULTY, BASE } from './encounters.js';
import { heightAt } from '../world/terrain.js';
import { inkMaterial } from '../render/inkMaterial.js';
import { bossIntroScene, bossPhaseScene, finisherScene } from '../story/combatScenes.js';

const $ = (id) => document.getElementById(id);
const v3 = () => new THREE.Vector3();

/**
 * Orchestrates everything about fighting: player combat, enemies, the boss,
 * encounter progression + checkpoints, lock-on, hit-stop, camera shake, HUD.
 */
export class CombatSystem {
  constructor(ctx) {
    Object.assign(this, ctx); // scene, game, player, controller, camera, tpc, input, audio, hud, ui, env, story, physics
    this.fx = new CombatFX(this.scene);
    this.pc = new PlayerCombat(this.player, this.controller, this);
    this.projectiles = new Projectiles(this);
    this.enemies = []; this.boss = null; this.active = null;
    this.tokens = 0; this.maxTokens = 2;
    this.progress = { cleared: [], hearts: BASE.hearts, stamina: BASE.stamina, charged: false, checkpoint: null };
    this.shockwaves = []; this.slowZones = []; this.pillars = [];
    this.hitstopT = 0; this.slowmo = 1; this.shakeAmt = 0; this.time = 0;
    this.lock = null; this.enabled = true; this.qte = null; this.deathT = 0;
    this.playerPos = this.controller.pos; this.playerCenter = v3();
    this.encCenter = v3();
    this.setDifficulty('normal');
    this._hud();
  }

  // ------------------------------------------------------------ setup / state
  setDifficulty(name) {
    this.diffName = DIFFICULTY[name] ? name : 'normal'; this.diff = DIFFICULTY[this.diffName];
    this.maxTokens = this.diffName === 'easy' ? 1 : this.diffName === 'hard' ? 3 : 2;
  }
  applyProgress(p) {
    if (p) Object.assign(this.progress, p);
    this.pc.maxHearts = this.progress.hearts; this.pc.staminaMax = this.progress.stamina; this.pc.hasCharged = this.progress.charged;
    this.pc.reset(true);
    for (const id of this.progress.cleared) this.story.flags.add('enc:' + id);
    if (this.progress.cleared.includes('leviathan')) this._arenaAfterBoss();
  }
  get timeScale() { return (this.hitstopT > 0 ? 0.04 : 1) * this.slowmo; }
  get inCombat() { return !!this.active; }

  _hud() {
    this.el = { hud: $('combat-hud'), hearts: $('hearts'), stam: $('stamina-fill'), boss: $('boss-bar'), bossName: $('boss-name'), bossFill: $('boss-fill'), bossLag: $('boss-lag'), bossPhase: $('boss-phase'), lock: $('lock'), qte: $('qte'), qteFill: $('qte-fill'), hurt: $('hurt'), banner: $('banner') };
    this._heartsKey = '';
  }
  banner(text, sub = '', dur = 2.2) {
    const b = this.el.banner; b.innerHTML = `<b>${text}</b>${sub ? `<span>${sub}</span>` : ''}`;
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    clearTimeout(this._bt); this._bt = setTimeout(() => b.classList.remove('show'), dur * 1000);
  }
  _updateHud(dt, mode) {
    const show = mode === 'play' || mode === 'paused';
    this.el.hud.classList.toggle('show', show && (this.inCombat || this.pc.hp < this.pc.maxHearts * 2 || this.pc.stamina < this.pc.staminaMax - 1 || this.alwaysHud));
    const key = this.pc.hp + '/' + this.pc.maxHearts;
    if (key !== this._heartsKey) {
      this._heartsKey = key;
      let h = '';
      for (let i = 0; i < this.pc.maxHearts; i++) { const v = this.pc.hp - i * 2; h += `<i class="heart ${v >= 2 ? 'full' : v === 1 ? 'half' : 'empty'}"></i>`; }
      this.el.hearts.innerHTML = h;
    }
    this.el.stam.style.width = (this.pc.stamina / this.pc.staminaMax * 100).toFixed(1) + '%';
    this.el.stam.parentElement.style.width = (this.pc.staminaMax * 1.6) + 'px';
    this.el.stam.classList.toggle('low', this.pc.stamina < 20);
    // boss / elite bar
    const big = this.boss && !this.boss.dead && this.bossBarOn ? this.boss : this.enemies.find((e) => e.isElite && !e.dead);
    this.el.boss.classList.toggle('show', !!big && show);
    if (big) {
      this.el.bossName.textContent = big.name;
      const f = Math.max(0, big.hp / big.maxHp);
      this.el.bossFill.style.width = (f * 100) + '%';
      this._lag = Math.max(f, (this._lag ?? 1) - dt * 0.25); this.el.bossLag.style.width = (this._lag * 100) + '%';
      this.el.bossPhase.textContent = big.isBoss ? ['', 'I', 'II', 'III'][big.phase] : (big.phase === 2 ? 'ENRAGED' : '');
    }
    // lock reticle
    if (this.lock && show) {
      const p = this.lockPoint(v3()).project(this.camera);
      this.el.lock.style.display = p.z < 1 ? 'block' : 'none';
      this.el.lock.style.transform = `translate(${(p.x * 0.5 + 0.5) * innerWidth}px, ${(-p.y * 0.5 + 0.5) * innerHeight}px)`;
    } else this.el.lock.style.display = 'none';
    this.el.hurt.style.opacity = Math.max(0, this._hurtFlash ?? 0); this._hurtFlash = (this._hurtFlash ?? 0) - dt * 2;
  }

  // ------------------------------------------------------------ helpers used by enemies
  shake(k, at) {
    const d = at ? at.distanceTo(this.controller.pos) : 0;
    this.shakeAmt = Math.max(this.shakeAmt, k * Math.max(0.15, 1 - d / 40));
  }
  hitstop(t) { this.hitstopT = Math.max(this.hitstopT, t); }
  addShockwave(s) { this.shockwaves.push({ ...s, hit: false }); }
  spawnExtra(type, at, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      const e = new ENEMY_TYPES[type](this, { type, at: [at.x + Math.sin(a) * 4, at.z + Math.cos(a) * 4], burrow: true }, this.mods);
      e.emerge(); this.enemies.push(e);
    }
  }
  hittables() {
    const out = [];
    for (const e of this.enemies) if (e.targetable) out.push(...e.hurtSpheres());
    if (this.boss && !this.boss.dead) out.push(...this.boss.hurtSpheres());
    return out;
  }
  lockYaw() {
    const t = this.lock ? this.lockPoint(v3()) : this._autoTarget();
    if (!t) return null;
    return Math.atan2(t.x - this.controller.pos.x, t.z - this.controller.pos.z);
  }
  _autoTarget() {
    // soft aim: nearest enemy in a forward cone within 4m
    let best = null, bd = 4.5; const p = this.controller.pos;
    for (const e of this.enemies) { if (!e.targetable) continue; const d = e.pos.distanceTo(p); if (d < bd) { bd = d; best = e.center; } }
    return best;
  }
  lockPoint(out) {
    const L = this.lock; if (!L) return null;
    return L.isBoss ? L.lockPoint(out) : out.copy(L.center);
  }

  // ------------------------------------------------------------ player <-> world
  hitPlayer(a, src) {
    if (this.game.mode !== 'play' || this.pc.dead) return 'dodged';
    const r = this.pc.receive(a);
    const c = this.playerCenter;
    if (r === 'parry') {
      this.fx.spark(c.clone().add(new THREE.Vector3(Math.sin(this.controller.facing) * 0.6, 0.2, Math.cos(this.controller.facing) * 0.6)), 9, 1.1);
      this.audio.combat('parry'); this.hitstop(0.14); this.shake(0.3); this.banner('PARRY', '', 0.8);
    } else if (r === 'block' || r === 'guardbreak') {
      this.fx.spark(c.clone(), 4, 0.6); this.audio.combat(r === 'block' ? 'block' : 'clang'); this.hitstop(0.05); this.shake(0.15);
      if (r === 'guardbreak') this.banner('GUARD BROKEN', '', 0.8);
    } else if (r === 'hit') {
      this.fx.ink(c.clone(), 7, 0.45); this.fx.spark(c.clone(), 3, 0.6);
      this.audio.combat('hurt'); this.hitstop(0.08); this.shake(0.45); this._hurtFlash = 0.8;
    }
    return r;
  }
  onPerfectDodge() { if (!this._pdT || this.time - this._pdT > 1) { this._pdT = this.time; this.audio.combat('blink'); } }
  onGuarded(enemy, hit) {
    this.fx.spark(enemy.center.clone().add(new THREE.Vector3(Math.sin(enemy.yaw) * 0.8, 0.2, Math.cos(enemy.yaw) * 0.8)), 5, 0.7);
    this.audio.combat('clang');
    if (!hit.guardBreak) this.pc.knock.set(this.controller.pos.x - enemy.pos.x, this.controller.pos.z - enemy.pos.z).normalize().multiplyScalar(4);
  }
  onPlayerSwing(pc, m) { pc._hitRefs = new Set(); }
  onPlayerSwoosh(pc, m) {
    const f = this.controller.facing, c = this.playerCenter.clone();
    c.y += m.overhead ? 0.1 : -0.15;
    const tilt = m.overhead ? Math.PI / 2 : m === pc.constructor.MOVES?.light2 ? -0.3 : 0.3;
    if (!this.player.katana) this.fx.slash(c, f, THREE.MathUtils.degToRad(Math.min(m.arc, 340)), m.reach * 0.95, m.overhead ? 1.4 : (m.swing[1] > m.swing[0] ? 0.25 : -0.25), m.dmg > 40 ? 0xffd36a : 0xfff6e8);
    this.audio.combat(m.dmg >= 25 ? 'swish_heavy' : 'swish');
    if (m.dmg > 40) { this.fx.shock(this.controller.pos.x, this.controller.pos.z, m.reach, 0.35, 0xffd36a); this.shake(0.3); }
  }
  onChargeReady() { this.audio.combat('charge_ready'); this.fx.spark(this.pc.bladeTip.getWorldPosition(v3()), 4, 0.5); }

  resolvePlayerHits(pc, m) {
    const p = this.controller.pos, f = this.controller.facing;
    const half = THREE.MathUtils.degToRad(m.arc) / 2;
    const refs = pc._hitRefs;
    for (const h of this.hittables()) {
      const key = h.lantern ?? h.ref;
      if (refs.has(key)) continue;
      if (h.ref.isBoss && refs.has(h.ref) && h.part !== 'lantern') continue;
      const dx = h.pos.x - p.x, dz = h.pos.z - p.z;
      const d = Math.hypot(dx, dz) - h.r;
      if (d > m.reach) continue;
      const dy = h.pos.y - p.y;
      if (dy - h.r > 2.4 || dy + h.r < -1.6) continue;
      let a = Math.atan2(dx, dz) - f; a = Math.atan2(Math.sin(a), Math.cos(a));
      if (Math.abs(a) > half && d > 0.3) continue;
      refs.add(key); if (h.ref.isBoss) refs.add(h.ref);
      this.damageTarget(h, m, null);
    }
  }
  damageTarget(h, hit, at) {
    const dealt = h.ref.isBoss ? h.ref.takeHit({ ...hit, mul: h.mul }, h) : h.ref.takeHit(hit);
    const point = at ? at.clone() : h.pos.clone().lerp(this.playerCenter, Math.min(0.5, h.r / Math.max(1, h.pos.distanceTo(this.playerCenter))));
    if (dealt > 0) {
      const big = hit.dmg >= 25 || h.part === 'lantern';
      this.fx.spark(point, big ? 7 : 4, big ? 1 : 0.7); this.fx.ink(point, big ? 8 : 4, big ? 0.6 : 0.4);
      this.audio.combat(big ? 'hit_heavy' : 'hit'); this.hitstop(big ? 0.1 : 0.055); this.shake(big ? 0.3 : 0.12);
    }
    return dealt;
  }

  // ------------------------------------------------------------ input
  handleInput(moveWorld) {
    const i = this.input;
    const inp = {
      light: i.consumeToggle('Mouse0') || i.consumeToggle('KeyJ') || i.consumeToggle('PadX') || i.consumeToggle('TouchAtk'),
      heavyDown: i.consumeToggle('Mouse2') || i.consumeToggle('PadY') || i.consumeToggle('KeyK'),
      heavyHeld: i.keys.has('Mouse2') || i.keys.has('PadY') || i.keys.has('KeyK'),
      dodge: i.consumeToggle('KeyC') || i.consumeToggle('AltLeft') || i.consumeToggle('PadB') || i.consumeToggle('TouchDodge'),
      blockDown: i.consumeToggle('KeyQ') || i.consumeToggle('PadLB'),
      blockHeld: i.keys.has('KeyQ') || i.keys.has('PadLB'),
    };
    inp.heavyUp = this.pc.state === 'charge' && !inp.heavyHeld;
    if (i.consumeToggle('Tab') || i.consumeToggle('PadR3') || i.consumeToggle('Mouse1')) this.toggleLock();
    if (this.qte) { if (inp.light || inp.heavyDown || i.consumeToggle('KeyE') || i.consumeToggle('Space')) this._qteSuccess(); return; }
    this.pc.handleInput(inp, moveWorld);
  }
  toggleLock() {
    if (this.lock) { this.lock = null; return; }
    const p = this.controller.pos; let best = null, bs = Infinity;
    const camF = new THREE.Vector3(); this.camera.getWorldDirection(camF);
    const cands = this.enemies.filter((e) => e.targetable);
    if (this.boss?.targetable) cands.push(this.boss);
    for (const e of cands) {
      const ep = e.isBoss ? e.lockPoint(v3()) : e.center;
      const d = ep.distanceTo(p); if (d > (e.isBoss ? 60 : 25)) continue;
      const dir = ep.clone().sub(this.camera.position).normalize();
      const score = d * (2 - dir.dot(camF));
      if (score < bs) { bs = score; best = e; }
    }
    this.lock = best;
  }

  // ------------------------------------------------------------ per physics step
  step(dt, moveWorld) {
    if (!this.enabled) return { forceVel: null, moveScale: 1, canJump: true, faceYaw: null };
    const out = this.pc.step(dt, moveWorld);
    for (const z of this.slowZones) if (Math.hypot(this.playerPos.x - z.x, this.playerPos.z - z.z) < z.r) { out.moveScale *= 0.55; out.canJump = out.canJump && Math.random() < 0.5; }
    return out;
  }

  // ------------------------------------------------------------ per frame
  update(dt, mode) {
    this.time += dt;
    this.playerCenter.copy(this.controller.pos);
    if (this.hitstopT > 0) this.hitstopT -= dt;
    const sdt = dt * this.timeScale;
    if (mode === 'play' || mode === 'cutscene') {
      for (const e of this.enemies) if (mode === 'play' || e.state === 'dying') e.update(sdt);
      this.enemies = this.enemies.filter((e) => !e.gone);
      if (this.boss) { this.boss.update(sdt); }
      if (mode === 'play') { this.projectiles.update(sdt); this._shockwaves(sdt); }
      this.fx.camPos = this.camera.position; this.fx.update(sdt);
      this._pillarsUpdate(dt);
    }
    if (mode === 'play') {
      if (this.lock && (!this.lock.alive || !this.lock.targetable || this.lock.dead || this.lockPoint(v3()).distanceTo(this.playerPos) > 70)) this.lock = null;
      if (this.lock) {
        const t = this.lockPoint(v3());
        const want = Math.atan2(this.playerPos.x - t.x, this.playerPos.z - t.z);
        let d = want - this.tpc.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.tpc.yaw += d * (1 - Math.exp(-dt * 6));
        const dist = Math.hypot(t.x - this.playerPos.x, t.z - this.playerPos.z);
        const wantPitch = THREE.MathUtils.clamp(Math.atan2(t.y - this.playerPos.y - 1, dist) * 0.45 - 0.22, -0.55, 0.3);
        this.tpc.pitch += (wantPitch - this.tpc.pitch) * (1 - Math.exp(-dt * 3));
      }
      this._encounters(dt);
      this._qteUpdate(dt);
      if (this.pc.dead) this._deathUpdate(dt);
    }
    this._updateHud(dt, mode);
  }
  /** Camera shake after the camera has been placed for this frame. */
  applyShake(dt, mode) {
    if (mode === 'play' && this.lock) {
      // frame both the player and the target
      const t = this.lockPoint(v3());
      const look = this.tpc.focus.clone().lerp(t, this.lock.isBoss ? 0.3 : 0.15);
      this.camera.lookAt(look);
    }
    const wantD = this.boss && this.bossBarOn ? 9 : this.active ? 7.2 : null;
    if (wantD && mode === 'play') this.tpc.wantDistance += (wantD - this.tpc.wantDistance) * Math.min(1, dt * 2);
    if (this.shakeAmt <= 0.001) return;
    const k = this.shakeAmt;
    this.camera.position.x += (Math.random() - 0.5) * k; this.camera.position.y += (Math.random() - 0.5) * k * 0.8; this.camera.position.z += (Math.random() - 0.5) * k;
    this.camera.rotation.z += (Math.random() - 0.5) * k * 0.04;
    this.shakeAmt *= Math.exp(-dt * 7);
  }
  _shockwaves(dt) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i]; s.r += s.speed * dt;
      const d = Math.hypot(this.playerPos.x - s.x, this.playerPos.z - s.z);
      const airborne = this.playerPos.y - heightAt(this.playerPos.x, this.playerPos.z) > 1.35;
      if (!s.hit && Math.abs(d - s.r) < s.band && !airborne) { s.hit = true; this.hitPlayer({ dmg: s.dmg, from: new THREE.Vector3(s.x, this.playerPos.y, s.z), knock: 7, unblockable: true }, s.owner); }
      if (s.r > s.maxR) this.shockwaves.splice(i, 1);
    }
  }

  // ------------------------------------------------------------ encounters
  /** Objective hint when the gate is still blocked. */
  gateHint() {
    if (!this.progress.cleared.includes('warden')) return 'The Ruin Golem guards the post road at the toll stones, east of the camp.';
    if (!this.progress.cleared.includes('leviathan')) return 'Take the Drowned Road west of the camp. Something vast moves under the sand.';
    return 'The Necromancer waits in front of the old gate.';
  }
  nextEncounter() {
    return ENCOUNTERS.find((e) => !this.progress.cleared.includes(e.id) && (!e.requires || this.story.flags.has(e.requires)));
  }
  _encounters(dt) {
    if (!this.enabled || this.game.cutscenes.playing) return;
    const p = this.playerPos;
    if (!this.active) {
      if (!this.story.flags.has('opening:done')) return;
      // any unlocked encounter you walk into starts (skipping one never soft-locks the route)
      for (const e of ENCOUNTERS) {
        if (this.progress.cleared.includes(e.id) || (e.requires && !this.story.flags.has(e.requires))) continue;
        if (Math.hypot(p.x - e.center[0], p.z - e.center[1]) < e.trigger) { this.startEncounter(e); break; }
      }
      return;
    }
    const e = this.active;
    this.encT += dt;
    if (e.tutorial && this.tutIdx < e.tutorial.length && this.encT > 1.5 + this.tutIdx * 3.6) this.hud.toast(e.tutorial[this.tutIdx++], 3.4);
    if (Math.hypot(p.x - e.center[0], p.z - e.center[1]) > e.leash) { this.hud.toast('They sink back under the sand\u2026', 2.5); this.endEncounter(false); return; }
    const remaining = this.enemies.filter((x) => !x.dead).length + (this.boss && !this.boss.dead ? 1 : 0);
    // ambush: burrowed enemies erupt in a staggered wave once the player is inside
    for (const x of this.enemies) if (x.state === 'burrowed' && this.encT > 0.6 + (x._wave ?? 0)) x.emerge();
    if (remaining === 0 && !this.qte && !this.finishing) this.clearEncounter();
  }
  startEncounter(e) {
    this.active = e; this.encT = 0; this.tutIdx = 0; this.tokens = 0;
    this.encCenter.set(e.center[0], 0, e.center[1]);
    this.progress.checkpoint = e.checkpoint;
    const d = this.diff;
    this.mods = { hp: e.curve.hp * d.hp, dmg: e.curve.dmg * d.dmg, aggr: e.curve.aggr * d.aggr };
    const defs = [...e.enemies];
    if (e.filler && d.extra > 0) for (let i = 0; i < d.extra; i++) { const a = i * 2.4 + 1; defs.push({ type: e.filler, at: [e.center[0] + Math.sin(a) * 6, e.center[1] + Math.cos(a) * 6], burrow: e.kind === 'ambush' }); }
    if (e.filler && d.extra < 0) { const idx = defs.map((x, i) => [x, i]).filter(([x]) => x.type === e.filler).map(([, i]) => i); idx.slice(0, -d.extra).reverse().forEach((i) => defs.splice(i, 1)); }
    this.audio.setCombatMusic(true);
    if (e.kind === 'boss') { this.startBoss(e); return; }
    let w = 0;
    for (const def of defs) { const en = new ENEMY_TYPES[def.type](this, def, this.mods); en._wave = (w++) * 0.35; this.enemies.push(en); }
    this.ui.setObjective(e.objective);
    this.banner(e.kind === 'ambush' ? 'AMBUSH!' : (e.kind === 'miniboss' || e.kind === 'final') ? e.title.toUpperCase() : e.title, { tutorial: 'Encounter 1 \u00b7 tutorial', mixed: 'Encounter 2', ambush: 'Encounter 3', miniboss: 'Elite \u00b7 Encounter 4', final: 'Final boss' }[e.kind] ?? '', 2.6);
    if (e.moth) setTimeout(() => this.game.mode === 'play' && this.ui.say('Moth', e.moth, 3.2), 1800);
    if (e.kind === 'miniboss' || e.kind === 'ambush' || e.kind === 'final') this.audio.combat('tele_big');
    this.game.save?.();
  }
  endEncounter(cleared) {
    for (const x of this.enemies) x.dispose();
    this.enemies = []; this.projectiles.clear(); this.shockwaves = []; this.tokens = 0;
    if (this.boss && !cleared) { this.boss.root.parent?.remove(this.boss.root); this.boss = null; this.bossBarOn = false; this._resetArena(); }
    this.active = null; this.lock = null; this.audio.setCombatMusic(false); this.audio._boss = false;
  }
  clearEncounter() {
    const e = this.active;
    this.progress.cleared.push(e.id); this.story.flags.add('enc:' + e.id);
    this.endEncounter(true);
    this.pc.hp = Math.min(this.pc.maxHearts * 2, this.pc.hp + 2);
    if (e.reward) this.giveReward(e.reward);
    else if (e.kind !== 'boss') this.banner('Cleared', e.title, 2);
    this.ui.setObjective(e.after);
    this.game.save?.();
  }
  giveReward(r) {
    if (r.type === 'heart') { this.progress.hearts++; this.pc.maxHearts = this.progress.hearts; this.pc.hp = this.pc.maxHearts * 2; }
    if (r.type === 'stamina') { this.progress.stamina = Math.round(this.progress.stamina * 1.4); this.pc.staminaMax = this.progress.stamina; this.pc.stamina = this.pc.staminaMax; }
    if (r.type === 'charged') { this.progress.charged = true; this.pc.hasCharged = true; }
    this.audio.combat('reward');
    this.banner({ heart: 'HEART CONTAINER', stamina: 'SECOND WIND', charged: 'CHARGED SLASH' }[r.type], r.text, 4);
  }

  // ------------------------------------------------------------ death / checkpoint
  _deathUpdate(dt) {
    this.deathT += dt;
    if (this.deathT < dt * 1.5) { this.audio.combat('death'); this.slowmo = 0.35; this.lock = null; }
    if (this.deathT > 0.9 && !this._deathFade) { this._deathFade = true; this.ui.fade(1, 0.6); this.ui.showCard('The ink runs dry', 'Back to the last checkpoint\u2026', 2.2); }
    if (this.deathT > 2.6) this.respawn();
  }
  respawn() {
    this.deathT = 0; this._deathFade = false; this.slowmo = 1; this.qte = null; this.el.qte.classList.remove('show');
    this.endEncounter(false);
    const c = this.progress.checkpoint ?? [this.controller.safePos.x, this.controller.safePos.y, this.controller.safePos.z];
    const p = new THREE.Vector3(c[0], Math.max(c[1], heightAt(c[0], c[2]) + 1.2), c[2]);
    this.controller.teleport(p); this.controller.safePos.copy(p);
    this.pc.reset(true); this.player.modelSlot.rotation.set(0, 0, 0); this.player.modelSlot.scale.setScalar(1);
    this.tpc.snap(this.controller.renderFeet(1, v3()));
    this.ui.fade(0, 0.8);
    this.hud.toast('Checkpoint. Breathe, then try again.', 2.5);
  }

  // ------------------------------------------------------------ the boss
  startBoss(e) {
    this.boss = new Leviathan(this, e.enemies[0], this.mods);
    const dbg = new URLSearchParams(location.search).get('bosshp');
    if (dbg) { this.boss.hp = this.boss.maxHp * Number(dbg); this.boss.phase = dbg < 0.33 ? 3 : dbg < 0.66 ? 2 : 1; }
    this.audio._boss = true;
    this.boss.cinematic = true;
    this.game.playCutscene(bossIntroScene(this), () => {
      this.boss.cinematic = false; if (this.boss.state !== 'rear') { this.boss.root.visible = true; this.boss.setState('rear'); }
      this.bossBarOn = true; this.lock = this.boss;
      this.ui.setObjective('Defeat the Dune Leviathan. Strike its head when it slams, then the lanterns in its back.');
      this.hud.toast('When it slams its head down, it is stuck. Strike the head and the glowing lanterns.', 4);
    });
  }
  onBossStunned() { this.hud.toast('It\u2019s stuck! Strike the head and the lanterns!', 1.8); }
  onLanternBroken(boss, l) {
    this.audio.combat('lantern'); this.hitstop(0.18); this.shake(0.5);
    const p = boss.segs[l.seg].pos.clone().add({ x: 0, y: boss.segs[l.seg].r, z: 0 });
    this.fx.spark(p, 12, 1.4); this.fx.ink(p, 10, 0.8);
    const left = boss.lanterns.filter((x) => x.alive).length;
    this.banner('LANTERN FREED', left ? `${left} still inside it` : 'All the riders\u2019 lanterns are free', 2.4);
  }
  onBossPhase(boss, phase) {
    boss.cleanup(); boss.stunned = false; boss.cinematic = true;
    this.projectiles.clear(); this.shockwaves = [];
    boss.setState('rear'); boss.root.visible = true;
    if (boss.head.y < boss.ground) { boss.hole.copy(boss.center); boss.head.set(boss.center.x, boss.ground + 6, boss.center.z); }
    // wait for the player to be on their feet, then play
    const go = () => {
      if (this.game.mode !== 'play' || this.pc.state === 'hurt') { setTimeout(go, 150); return; }
      this.pc.state = 'free'; this.pc.restPose();
      this.game.playCutscene(bossPhaseScene(this, phase), () => { boss.cinematic = false; boss.cd = 1.2; });
    };
    go();
  }
  /** Terrain changes between phases. */
  raisePillars() {
    const c = this.boss.center;
    const mat = inkMaterial({ color: 0xc4655f, flat: true });
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + 0.3, r = 15;
      const x = c.x + Math.sin(a) * r, z = c.z + Math.cos(a) * r, h = 5 + (i % 3) * 1.5;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, h, 6), mat); m.castShadow = m.receiveShadow = true;
      const gy = heightAt(x, z); m.position.set(x, gy - h / 2, z); m.rotation.y = a; this.scene.add(m);
      const body = this.physics.addCylinder(new THREE.Vector3(x, gy + h / 2 - 0.3, z), h / 2, 1.3);
      this.pillars.push({ m, body, target: gy + h / 2 - 0.3, x, z });
      this.fx.dust(new THREE.Vector3(x, gy, z), 8, 2, 5);
    }
    this.shake(0.8, c); this.audio.combat('erupt');
  }
  sinkPools() {
    const c = this.boss.center;
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + 0.6, r = 6 + (i % 2) * 7;
      const x = c.x + Math.sin(a) * r, z = c.z + Math.cos(a) * r, rr = 3 + (i % 2);
      const m = new THREE.Mesh(new THREE.CircleGeometry(rr, 28), new THREE.MeshBasicMaterial({ color: 0x3a2440, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2; m.position.set(x, heightAt(x, z) + 0.06, z); m.scale.setScalar(0.01); m.layers.set(1);
      this.scene.add(m); this.slowZones.push({ x, z, r: rr, m });
    }
    this.shake(0.6, c);
  }
  _pillarsUpdate(dt) {
    for (const p of this.pillars) p.m.position.y += (p.target - p.m.position.y) * Math.min(1, dt * 3);
    for (const z of this.slowZones) { const s = z.m.scale.x + (1 - z.m.scale.x) * Math.min(1, dt * 2); z.m.scale.setScalar(s); z.m.rotation.z += dt * 0.3; }
  }
  _resetArena() {
    for (const p of this.pillars) { this.scene.remove(p.m); this.physics.world.removeRigidBody(p.body); }
    for (const z of this.slowZones) this.scene.remove(z.m);
    this.pillars = []; this.slowZones = [];
    this.env.set('noon', 2);
  }
  _arenaAfterBoss() { /* the arena stays calm once the leviathan is gone */ }

  onBossDowned(boss) {
    boss.collapse(); this.projectiles.clear(); this.shockwaves = [];
    this.qte = { t: 0, dur: 2.6 }; this.slowmo = 0.4;
    this.el.qte.classList.add('show');
    this.lock = boss;
    this.banner('FINISH IT', '', 1.2);
  }
  _qteUpdate(dt) {
    if (!this.qte) return;
    this.qte.t += dt;
    this.el.qteFill.style.transform = `scaleX(${Math.max(0, 1 - this.qte.t / this.qte.dur)})`;
    if (this.qte.t > this.qte.dur) {
      // missed: it shrugs you off and fights on with a sliver of health
      this.qte = null; this.slowmo = 1; this.el.qte.classList.remove('show');
      const b = this.boss; b.hp = b.maxHp * 0.06; b.stunned = false; b.setState('rear'); b.cd = 1.5; b.roar(1.5);
      this.hitPlayer({ dmg: 1, from: b.head.clone(), knock: 10, unblockable: true }, b);
      this.hud.toast('Too slow! Bring it down again.', 2.5);
    }
  }
  _qteSuccess() {
    if (!this.boss || this.finishing) { this.qte = null; return; }
    this.qte = null; this.slowmo = 1; this.el.qte.classList.remove('show');
    this.finishing = true; this.bossBarOn = false; this.lock = null;
    this.game.playCutscene(finisherScene(this), () => {
      this.finishing = false;
      if (this.boss) { this.scene.remove(this.boss.root); this.boss = null; }
      this.active && this.clearEncounter();
      this.env.set('dusk', 6);
    });
  }
}
