import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Physics } from './core/physics.js';
import { InkRenderer } from './render/InkRenderer.js';
import { inkUniforms } from './render/inkMaterial.js';
import { World } from './world/world.js';
import { buildSetpieces, updateSetpieces, SPOTS } from './world/setpieces.js';
import { heightAt } from './world/terrain.js';
import { Dust } from './world/dust.js';
import { Decor, mergeStatics } from './world/decor.js';
import { Player } from './player/Player.js';
import { Companion } from './player/Companion.js';
import { CharacterController } from './player/CharacterController.js';
import { ThirdPersonCamera } from './camera/ThirdPersonCamera.js';
import { Input } from './input/Input.js';
import { Hud } from './ui/Hud.js';
import { CutsceneUI } from './cutscene/CutsceneUI.js';
import { CutscenePlayer } from './cutscene/CutscenePlayer.js';
import { Story } from './story/Story.js';
import { AudioManager } from './audio/AudioManager.js';
import { Environment } from './render/Environment.js';
import { inkHatchUniforms } from './render/inkMaterial.js';
import { Save } from './core/Save.js';
import { PauseMenu } from './ui/Menus.js';
import { Npc, NPC_DEFS, dialogueScene } from './npc/Npc.js';
import { CombatSystem } from './combat/CombatSystem.js';
import { preloadModels } from './models/assets.js';

const FALL_LINES = [
  'The ground was further down than it looked.',
  'Sand breaks nothing. Rock, however\u2026',
  'Let\u2019s try that from somewhere lower.',
];

async function boot() {
  const params = new URLSearchParams(location.search);
  const canvas = document.getElementById('game');
  const ink = new InkRenderer(canvas);
  const [physics] = await Promise.all([Physics.create(), preloadModels()]);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 900);
  camera.layers.enable(1); // FX layer

  // Lighting: warm low sun + sky/ground hemisphere fill. Toon ramp does the banding.
  const sunDir = new THREE.Vector3(-0.55, 0.62, -0.45).normalize();
  const sun = new THREE.DirectionalLight(0xfff1e0, inkUniforms.uSunIntensity.value);
  sun.castShadow = true;
  const E = CONFIG.render.shadowExtent;
  Object.assign(sun.shadow.camera, { left: -E, right: E, top: E, bottom: -E, near: 1, far: 400 });
  sun.shadow.mapSize.set(CONFIG.render.shadowMapSize, CONFIG.render.shadowMapSize);
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd3f0, 0xf0b090, 1.25);
  scene.add(hemi);

  const world = new World(scene, physics);
  const setpieces = buildSetpieces(world);
  const decor = new Decor(world);
  const mergeInfo = mergeStatics(scene);
  console.info(`static meshes merged: ${mergeInfo.before} -> ${mergeInfo.after} draw calls`);
  const env = new Environment({ sun, hemi, ink, lamp: (v) => { setpieces.lantern.level = v; } });
  sunDir.copy(env.sunDir);
  const player = new Player(scene);
  const companion = new Companion(scene);
  const controller = new CharacterController(physics, world.spawn);
  const tpc = new ThirdPersonCamera(camera, physics);
  tpc.excludeCollider = controller.collider;
  const input = new Input(canvas);
  const hud = new Hud();
  const audio = new AudioManager();
  const ui = new CutsceneUI();
  companion.place(world.spawn.clone().add(new THREE.Vector3(0.8, 1, 0)));

  // ---- game state: 'title' | 'cutscene' | 'play' ----
  let mode = 'title';
  let scripted = null;     // { to: Vector3, run } scripted walk target during cutscenes
  let faceTarget = null;   // yaw target for scripted facing

  const game = {
    placePlayer(p, yaw) {
      controller.teleport(p.clone());
      if (yaw !== undefined) controller.facing = yaw;
      controller.safePos.copy(p);
    },
    scriptWalk(to, run, instant) {
      if (instant) { controller.teleport(new THREE.Vector3(to.x, controller.pos.y + 0.5, to.z)); scripted = null; return; }
      scripted = { to: to.clone(), run: !!run };
    },
    facePlayer(at, instant) {
      const yaw = Math.atan2(at.x - controller.pos.x, at.z - controller.pos.z);
      if (instant) controller.facing = yaw; else faceTarget = yaw;
    },
    playCutscene(cs, onDone) {
      mode = 'cutscene'; scripted = null; hud.hideToast();
      if (document.pointerLockElement) document.exitPointerLock();
      cutscenes.play(cs, (skipped) => {
        mode = 'play'; scripted = null;
        // hand the camera back behind the player, facing where the player faces
        tpc.yaw = controller.facing + Math.PI; tpc.pitch = -0.2;
        tpc.snap(controller.renderFeet(1, new THREE.Vector3()));
        input.requestLock();
        onDone?.(skipped);
        saveGame();
      });
    },
    get mode() { return mode; },
  };
  const cutscenes = new CutscenePlayer({ camera, ui, audio, input, game, ink, env, actors: { player, companion } });
  game.cutscenes = cutscenes;
  const story = new Story(game);
  const npcs = NPC_DEFS.map((d) => new Npc(scene, physics, d));
  const promptEl = document.getElementById('prompt');
  const combat = new CombatSystem({ scene, game, player, controller, camera, tpc, input, audio, hud, ui, env, story, physics });
  game.combat = combat; game.hud = hud; game.ui = ui;
  if (params.has('nocombat') || params.has('notriggers')) combat.enabled = false;

  // ---- settings, save / load, pause ----
  let settings = Save.settings();
  const applySettings = (st) => {
    settings = st;
    audio.setVolume?.(st.volume);
    input.sensitivity = st.sensitivity; input.invertY = st.invertY;
    ink.uniforms.uShowOutlines.value = st.outlines ? 1 : 0;
    inkHatchUniforms.uHatchOn.value = st.hatching ? 1 : 0;
    game.difficulty = st.difficulty; combat?.setDifficulty(st.difficulty);
  };
  const saveGame = () => {
    if (mode === 'title') return;
    Save.write({
      flags: [...story.flags], pos: controller.safePos.toArray(), facing: controller.facing,
      env: env.name, objective: document.getElementById('objective').textContent,
      npcTalks: Object.fromEntries(npcs.map((n) => [n.def.id, n.talkIndex])),
      progress: combat.progress,
    });
  };
  const loadGame = (data) => {
    story.flags = new Set(data.flags ?? []);
    const p = new THREE.Vector3(...data.pos);
    controller.teleport(p); controller.safePos.copy(p); controller.facing = data.facing ?? 0;
    env.set(data.env ?? 'noon', 0);
    ui.setObjective(data.objective || '');
    for (const n of npcs) n.talkIndex = data.npcTalks?.[n.def.id] ?? 0;
    combat.applyProgress(data.progress);
    tpc.yaw = controller.facing + Math.PI; tpc.pitch = -0.2;
    tpc.snap(controller.renderFeet(1, new THREE.Vector3()));
    companion.place(p.clone().add(new THREE.Vector3(0.8, 1.2, 0)));
  };
  game.save = saveGame;
  let pausedFrom = null;
  const pause = () => { if (mode !== 'play') return; pausedFrom = mode; mode = 'paused'; menu.show(); if (document.pointerLockElement) document.exitPointerLock(); };
  const resume = () => { if (mode !== 'paused') return; mode = pausedFrom ?? 'play'; menu.hide(); input.requestLock(); };
  const menu = new PauseMenu({ resume, save: saveGame, quit: () => { saveGame(); location.href = location.pathname; }, apply: applySettings });
  applySettings(settings);
  let wasLocked = false;
  document.addEventListener('pointerlockchange', () => {
    const locked = !!document.pointerLockElement;
    if (wasLocked && !locked && mode === 'play') pause();
    wasLocked = locked;
  });
  let autosave = 0;

  controller.events.onFatalFall = () => {
    hud.flashFade(1.0);
    hud.toast(FALL_LINES[Math.floor(Math.random() * FALL_LINES.length)], 3);
    audio.cue('thud');
  };
  const dust = new Dust(scene);
  controller.events.onLand = (h) => {
    if (h > 2.5) audio.cue('land');
    if (h > 1.2) dust.burst(controller.renderFeet(1, new THREE.Vector3()), Math.min(8, 3 + h));
  };
  controller.events.onJump = () => dust.burst(controller.renderFeet(1, new THREE.Vector3()), 3);
  let dustTimer = 0;

  // ---- resize ----
  const resize = () => {
    ink.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize); resize();

  // ---- title screen ----
  const contBtn = document.getElementById('btn-continue');
  if (Save.has()) contBtn.classList.remove('hidden');
  contBtn.addEventListener('click', (e) => {
    e.stopPropagation(); if (mode !== 'title') return;
    const data = Save.load(); if (!data) return;
    audio.start(); hud.hideTitle(); loadGame(data); mode = 'play'; input.requestLock();
  });
  const newGame = () => {
    if (mode !== 'title') return;
    Save.clear();
    combat.applyProgress(null);
    audio.start();
    hud.hideTitle();
    story.start('opening');
  };
  const freeRoam = () => {
    if (mode !== 'title') return;
    audio.start(); hud.hideTitle(); story.flags.add('opening'); story.flags.add('opening:done');
    mode = 'play'; tpc.yaw = 0; tpc.pitch = -0.22; input.requestLock();
    ui.setObjective('Walk home to Sefra. Follow the old colonnade.');
  };
  document.getElementById('btn-new').addEventListener('click', (e) => { e.stopPropagation(); newGame(); });
  document.getElementById('btn-explore').addEventListener('click', (e) => { e.stopPropagation(); freeRoam(); });
  canvas.addEventListener('click', () => { if (mode === 'play') input.requestLock(); });
  addEventListener('keydown', (e) => { if (mode === 'title' && e.code === 'Enter') newGame(); });

  // ---- debug / screenshot hooks ----
  //   ?play               skip title, free roam      ?pos=x,y,z  ?cam=yaw,pitch,dist
  //   ?scene=opening&at=12  start a cutscene (optionally fast-forward to t=12s)
  if (params.has('play')) { mode = 'play'; hud.hideTitle(); story.flags.add('opening'); story.flags.add('opening:done'); }
  if (params.has('notriggers')) story.volumes.length = 0;
  if (params.has('pos')) { const [x, y, z] = params.get('pos').split(',').map(Number); controller.teleport(new THREE.Vector3(x, Math.max(y, heightAt(x, z) + 1.2), z)); }
  if (params.has('cam')) {
    const [y, p, d] = params.get('cam').split(',').map(Number);
    tpc.yaw = y; tpc.pitch = p; if (d) { tpc.wantDistance = d; tpc.curDistance = d; }
  }
  if (params.has('enc')) {
    const { ENCOUNTERS } = await import('./combat/encounters.js');
    story.flags.add('heightWall'); story.flags.add('heightWall:done');
    for (const e of ENCOUNTERS) { if (e.id === params.get('enc')) break; combat.progress.cleared.push(e.id); }
    combat.applyProgress(null);
  }
  if (params.has('diff')) combat.setDifficulty(params.get('diff'));
  window.__game = { combat, npcs, saveGame, loadGame, pause, resume, menu, env, decor, mergeInfo, scene, camera, controller, tpc, player, companion, physics, world, ink, input, hud, story, cutscenes, ui, audio, THREE, SPOTS, get mode() { return mode; } };

  // ---- loop ----
  const timer = new THREE.Timer();
  timer.connect(document);
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), feet = new THREE.Vector3();
  const moveWorld = new THREE.Vector2();
  let acc = 0, time = 0;
  const perf = { acc: 0, n: 0, scale: 1, enabled: !params.has('noscale') };
  const DT = CONFIG.physics.fixedDt;
  tpc.snap(controller.renderFeet(1, feet));

  function motion() { return { speed: controller.horizontalSpeed, vy: controller.vel.y, grounded: controller.grounded }; }

  function computeMove() {
    moveWorld.set(0, 0);
    if (mode === 'play') {
      tpc.groundBasis(fwd, right);
      const mv = input.move;
      moveWorld.set(right.x * mv.x + fwd.x * mv.y, right.z * mv.x + fwd.z * mv.y);
    } else if (mode === 'cutscene' && scripted) {
      const dx = scripted.to.x - controller.pos.x, dz = scripted.to.z - controller.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.25) scripted = null; else moveWorld.set(dx / d, dz / d).multiplyScalar(Math.min(1, d / 0.8) * 0.75);
    }
  }

  function updateFacing(dt) {
    let target = null, rate = CONFIG.player.turnSpeed;
    if (moveWorld.lengthSq() > 0.01 && controller.respawning <= 0) { target = Math.atan2(moveWorld.x, moveWorld.y); if (mode === 'play') faceTarget = null; }
    else if (faceTarget !== null) { target = faceTarget; rate *= 0.35; }
    if (target === null) return;
    let d = target - controller.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    controller.facing += d * (1 - Math.exp(-rate * dt));
  }

  function stepPhysics(dt) {
    computeMove();
    const co = mode !== 'title' ? combat.step(dt, moveWorld) : { forceVel: null, moveScale: 1, canJump: true, faceYaw: null };
    if (co.moveScale !== 1) moveWorld.multiplyScalar(co.moveScale);
    controller.step(dt, { move: moveWorld, run: mode === 'play' ? input.run && co.moveScale === 1 : !!scripted?.run, jumpPressed: mode === 'play' && input.jumpPressed && co.canJump, forceVel: co.forceVel });
    input.jumpPressed = false;
    physics.step();
    if (co.faceYaw !== null && co.faceYaw !== undefined) { let d = co.faceYaw - controller.facing; d = Math.atan2(Math.sin(d), Math.cos(d)); controller.facing += d * (1 - Math.exp(-18 * dt)); }
    else if (!co.forceVel) updateFacing(dt);
  }

  // deterministic fast-forward for screenshots of cutscene frames
  if (params.has('scene')) {
    hud.hideTitle();
    story.flags.add('opening');
    story.start(params.get('scene'));
    const at = Number(params.get('at') ?? 0);
    for (let t = 0; t < at; t += DT) {
      stepPhysics(DT); physics.syncMeshes(1);
      controller.renderFeet(1, feet); player.root.position.copy(feet); player.root.rotation.y = controller.facing;
      player.update(DT, motion()); cutscenes.update(DT); companion.update(DT, player.root, camera); ui.update(DT); env.update(DT);
    }
  }

  function frame() {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    time += dt;
    input.poll(dt);
    if (input.consumeToggle('KeyF')) hud.toggleFps();
    if (input.consumeToggle('KeyH')) hud.toggleHint();
    if (input.consumeToggle('KeyO')) ink.uniforms.uShowOutlines.value ^= 1;
    if (input.consumeToggle('KeyR') && mode === 'play') { controller.teleport(controller.safePos); hud.flashFade(0.5); }
    if (input.consumeToggle('KeyP') || input.consumeToggle('Pause') || input.consumeToggle('Escape')) { if (mode === 'play') pause(); else if (mode === 'paused') resume(); }
    if (mode === 'paused') { ink.render(scene, camera, sunDir, time); requestAnimationFrame(frame); return; }
    // talk to nearby townsfolk
    let near = null;
    if (mode === 'play' && !combat.inCombat) for (const n of npcs) if (n.position.distanceTo(controller.pos) < 2.8) near = n;
    promptEl.classList.toggle('show', !!near);
    if (near) promptEl.innerHTML = `<b>E</b>Talk to ${near.name}`;
    const talk = !!near && input.consumeToggle('KeyE');
    if (near && talk && mode === 'play') game.playCutscene(dialogueScene(near, near.nextTalk(), player.root));
    if (mode === 'play') { autosave += dt; if (autosave > 20 && !combat.inCombat) { autosave = 0; saveGame(); } }
    if (mode === 'play') { computeMove(); combat.handleInput(moveWorld); } else { input.consumeToggle('Mouse0'); input.consumeToggle('Mouse2'); }

    // dynamic resolution: keep ~60 fps on weaker laptops
    perf.acc += dt; perf.n++;
    if (perf.enabled && perf.acc > 2) {
      const fps = perf.n / perf.acc; perf.acc = 0; perf.n = 0;
      if (fps < 48 && perf.scale > 0.6) ink.setScale((perf.scale = Math.max(0.6, perf.scale - 0.15)));
      else if (fps > 58 && perf.scale < 1) ink.setScale((perf.scale = Math.min(1, perf.scale + 0.1)));
    }

    if (mode === 'play') {
      tpc.rotate(input.look.x, input.look.y);
      if (input.zoom) { tpc.zoom(input.zoom); input.zoom = 0; }
    } else input.zoom = 0;

    const simDt = dt * combat.timeScale;
    acc += simDt;
    let steps = 0;
    while (acc >= DT && steps < 5) {
      if (mode !== 'title') stepPhysics(DT); else physics.step();
      acc -= DT; steps++;
    }
    if (steps === 5) acc = 0;
    const alpha = acc / DT;
    physics.syncMeshes(alpha);

    controller.renderFeet(alpha, feet);
    player.root.position.copy(feet);
    player.root.rotation.y = controller.facing;
    player.setArmed(combat.inCombat || combat.pc.state !== 'free');
    player.setAnimState(combat.pc.animState() ?? controller.animState());
    player.update(dt, motion());

    // camera
    if (mode === 'play') tpc.update(dt, feet);
    else if (mode === 'cutscene') cutscenes.update(dt);
    else { // title: slow cinematic orbit
      const a = time * 0.04 + 0.6;
      camera.position.set(Math.sin(a) * 58, 20 + Math.sin(time * 0.2) * 1.5, -30 + Math.cos(a) * 58);
      camera.lookAt(0, 8, -40);
    }
    combat.update(dt, mode);
    if (mode !== 'title') combat.applyShake(dt, mode);
    document.body.classList.toggle('in-combat', combat.inCombat);
    companion.update(dt, player.root, camera);
    for (const n of npcs) n.update(dt, controller.pos);
    if (mode === 'play') story.update(controller.pos);
    dustTimer -= dt;
    if (controller.grounded && controller.horizontalSpeed > 6 && dustTimer <= 0) { dust.burst(feet, 1); dustTimer = 0.22; }
    dust.update(dt);

    // shadow camera follows the player, or the camera during title/cutscenes
    const focus = mode === 'play' ? feet : camera.position;
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(sunDir, 150);

    env.update(dt); sunDir.copy(env.sunDir);
    world.update(time);
    decor.update(dt, time, feet, controller.facing, mode !== 'title' && controller.grounded && Math.abs(feet.y - heightAt(feet.x, feet.z)) < 0.25 && controller.horizontalSpeed > 0.5, camera);
    updateSetpieces(setpieces, dt, time, camera);
    hud.update(dt); ui.update(dt);
    audio.update(dt, time);
    ink.render(scene, camera, sunDir, time);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  document.body.classList.add('ready');
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('title-sub').textContent = 'Failed to start: ' + e.message;
});
