import * as THREE from 'three';

/**
 * Data-driven cutscene runner.
 *
 * A cutscene is { id, shots: Shot[], events: Event[], letterbox?, skippable?, mood? }.
 * Shots play back-to-back and drive the camera; events fire at absolute times (seconds).
 *
 * Shot camera types (positions are [x,y,z], 'player'/'companion', or (ctx)=>Vector3):
 *   { dur, type:'hold',   pos, look }
 *   { dur, type:'dolly',  from, to, look | lookFrom+lookTo, ease }
 *   { dur, type:'spline', points:[...], look | lookPoints:[...], ease }
 *   { dur, type:'orbit',  center, radius, height, fromDeg, toDeg, lookOffset:[x,y,z], ease }
 *   optional on any shot: fov, shake (amplitude, decays over the shot),
 *     dof: { focus: 'player'|'companion'|[x,y,z], aperture: px }  (depth of field), handheld: metres of drift
 *
 * Event types:
 *   say {speaker?, text, dur}        dialogue (speaker) or caption (no speaker)
 *   fade {to, dur}                    0 = clear, 1 = black
 *   card {title, sub, dur}
 *   place {actor, pos, yaw?}          teleport an actor ('player' | 'companion')
 *   walk {actor:'player', to, run?}   scripted physics walk to a point
 *   face {actor, at}                  turn toward a point / actor
 *   pose {actor, pose}                'lying' | 'stand'  (placeholder poses; real clips later)
 *   fly {to}  / follow {}             companion override / release
 *   lookAt {actor:'companion', at}    companion faces a point/actor (null to clear)
 *   cue {name}  mood {mood}           audio hooks
 *   env {preset, dur}                 time of day / colour grade (noon | memory | dusk)
 *   objective {text}  call {fn}       gameplay hooks
 * Events with types place/pose/walk/fly/follow/objective/call/mood are "state" events and are
 * still applied (instantly) when the scene is skipped, so the world ends up consistent.
 */
const EASE = {
  linear: (t) => t,
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inCubic: (t) => t * t * t,
};
const STATE_EVENTS = new Set(['place', 'pose', 'walk', 'fly', 'follow', 'objective', 'call', 'mood', 'face', 'env']);
// smooth pseudo-random drift for a handheld feel
const drift = (t, s) => Math.sin(t * 0.9 + s) * 0.6 + Math.sin(t * 1.7 + s * 2.1) * 0.3 + Math.sin(t * 3.3 + s * 3.7) * 0.1;

export class CutscenePlayer {
  /** @param {{camera, ui, actors, audio, input}} ctx */
  constructor(ctx) {
    this.ctx = ctx; this.active = null; this.skipHold = 0;
    this._v = new THREE.Vector3(); this._l = new THREE.Vector3();
  }

  get playing() { return !!this.active; }

  play(scene, onDone) {
    const shots = scene.shots.map((s) => ({ ...s }));
    let t = 0; for (const s of shots) { s.start = t; t += s.dur; }
    const events = [...(scene.events ?? [])].sort((a, b) => a.t - b.t);
    this.active = { scene, shots, events, total: t, t: 0, ei: 0, onDone, baseFov: this.ctx.camera.fov };
    this.skipHold = 0;
    if (scene.letterbox !== false) this.ctx.ui.letterbox(true);
    if (scene.mood) this.ctx.audio.setMood(scene.mood);
    this._prepareShot(shots[0]);
    this.update(0);
  }

  resolve(p, out = new THREE.Vector3()) {
    if (!p) return null;
    if (typeof p === 'function') return out.copy(p(this.ctx));
    if (p === 'player') return out.copy(this.ctx.actors.player.root.position).add({ x: 0, y: 1.3, z: 0 });
    if (p === 'companion') return out.copy(this.ctx.actors.companion.root.position);
    if (p.isVector3) return out.copy(p);
    return out.set(p[0], p[1], p[2]);
  }

  _prepareShot(s) {
    if (!s || s._ready) return;
    s._ready = true;
    if (s.type === 'spline') s._curve = new THREE.CatmullRomCurve3(s.points.map((p) => this.resolve(p)), false, 'centripetal');
    if (s.lookPoints) s._lookCurve = new THREE.CatmullRomCurve3(s.lookPoints.map((p) => this.resolve(p)), false, 'centripetal');
    // capture dynamic endpoints once at shot start (so shots don't swim with moving actors)
    if (s.from) s._from = this.resolve(s.from); if (s.to) s._to = this.resolve(s.to);
    if (s.lookFrom) s._lookFrom = this.resolve(s.lookFrom); if (s.lookTo) s._lookTo = this.resolve(s.lookTo);
    if (s.center && s.center !== 'player') s._center = this.resolve(s.center);
  }

  update(dt) {
    const a = this.active; if (!a) return;
    const { ui, input, camera } = this.ctx;
    // ---- hold-to-skip ----
    if (a.scene.skippable !== false) {
      if (input.skipHeld) this.skipHold += dt; else this.skipHold = Math.max(0, this.skipHold - dt * 2);
      ui.setSkip(Math.min(1, this.skipHold / 1.0), true);
      if (this.skipHold >= 1.0) { this.finish(true); return; }
    }
    a.t += dt;
    while (a.ei < a.events.length && a.events[a.ei].t <= a.t) this._fire(a.events[a.ei++], false);

    // ---- camera ----
    let s = a.shots.find((sh) => a.t >= sh.start && a.t < sh.start + sh.dur) ?? a.shots[a.shots.length - 1];
    this._prepareShot(s);
    const u = THREE.MathUtils.clamp((a.t - s.start) / s.dur, 0, 1);
    const e = (EASE[s.ease] ?? EASE.inOutSine)(u);
    const pos = this._v, look = this._l;
    switch (s.type) {
      case 'hold': this.resolve(s.pos, pos); break;
      case 'dolly': pos.lerpVectors(s._from, s._to, e); break;
      case 'spline': s._curve.getPointAt(e, pos); break;
      case 'orbit': {
        const c = s._center ?? this.resolve(s.center);
        const ang = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(s.fromDeg, s.toDeg, e));
        pos.set(c.x + Math.sin(ang) * s.radius, c.y + (s.height ?? 0), c.z + Math.cos(ang) * s.radius);
        look.copy(c).add(new THREE.Vector3(...(s.lookOffset ?? [0, 0, 0])));
        break;
      }
    }
    if (s.type !== 'orbit') {
      if (s._lookCurve) s._lookCurve.getPointAt(e, look);
      else if (s._lookFrom) look.lerpVectors(s._lookFrom, s._lookTo, e);
      else this.resolve(s.look, look);
    }
    // handheld drift (per scene, overridable per shot)
    const hh = s.handheld ?? a.scene.handheld ?? 0.05;
    if (hh > 0) {
      pos.x += drift(a.t, 1) * hh; pos.y += drift(a.t, 2) * hh * 0.6; pos.z += drift(a.t, 3) * hh;
      look.x += drift(a.t, 4) * hh * 1.5; look.y += drift(a.t, 5) * hh;
    }
    // depth of field
    const g = this.ctx.ink?.grade;
    if (g) {
      const dof = s.dof ?? a.scene.dof;
      const want = dof ? dof.aperture ?? 6 : 0;
      g.uAperture.value += (want - g.uAperture.value) * Math.min(1, dt * 4 || 1);
      if (dof) g.uFocus.value = this.resolve(dof.focus ?? 'player', new THREE.Vector3()).distanceTo(pos);
    }
    if (s.shake) {
      const k = s.shake * (1 - u);
      pos.x += (Math.random() - 0.5) * k; pos.y += (Math.random() - 0.5) * k; pos.z += (Math.random() - 0.5) * k;
    }
    camera.position.copy(pos); camera.lookAt(look);
    const fov = s.fov ?? a.baseFov;
    if (camera.fov !== fov) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 3 || 1); camera.updateProjectionMatrix(); }

    if (a.t >= a.total) this.finish(false);
  }

  _fire(ev, skipping) {
    const { ui, audio, actors, game } = this.ctx;
    if (skipping && !STATE_EVENTS.has(ev.type)) return;
    switch (ev.type) {
      case 'say': ui.say(ev.speaker, ev.text, ev.dur ?? Math.max(2.5, ev.text.length / 14)); break;
      case 'fade': ui.fade(ev.to, ev.dur ?? 1); break;
      case 'card': ui.showCard(ev.title, ev.sub, ev.dur ?? 4); break;
      case 'cue': audio.cue(ev.name); break;
      case 'mood': audio.setMood(ev.mood); break;
      case 'env': this.ctx.env?.set(ev.preset, skipping ? 0 : ev.dur ?? 3); break;
      case 'objective': ui.setObjective(ev.text); break;
      case 'call': ev.fn(this.ctx); break;
      case 'place': {
        const p = this.resolve(ev.pos);
        if (ev.actor === 'player') game.placePlayer(p, ev.yaw);
        else actors.companion.place(p);
        break;
      }
      case 'walk': game.scriptWalk(this.resolve(ev.to), ev.run, skipping); break;
      case 'face': game.facePlayer(this.resolve(ev.at), skipping); break;
      case 'pose': actors.player.setPose(ev.pose, skipping); break;
      case 'fly': actors.companion.goTo(this.resolve(ev.to)); if (skipping) actors.companion.place(this.resolve(ev.to)); break;
      case 'follow': actors.companion.follow(); break;
      case 'lookAt': actors.companion.lookTarget = ev.at ? this.resolve(ev.at) : null; break;
    }
  }

  finish(skipped) {
    const a = this.active; if (!a) return;
    if (skipped) { while (a.ei < a.events.length) this._fire(a.events[a.ei++], true); }
    this.active = null;
    const { ui, camera, audio } = this.ctx;
    ui.clear(); ui.letterbox(false);
    ui.fade(0, skipped ? 0.6 : 0.01);
    camera.fov = a.baseFov; camera.updateProjectionMatrix();
    if (this.ctx.ink) this.ctx.ink.grade.uAperture.value = 0;
    audio.setMood('explore');
    a.onDone?.(skipped);
  }
}
