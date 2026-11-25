import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Physics } from './core/physics.js';
import { InkRenderer } from './render/InkRenderer.js';
import { inkUniforms } from './render/inkMaterial.js';
import { World } from './world/world.js';
import { buildSetpieces, updateSetpieces, SPOTS } from './world/setpieces.js';
import { heightAt, loadHeightmap } from './world/terrain.js';
import { ENEMY_TYPES } from './combat/enemies.js';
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
import { surveyWorld } from './nav/survey.js';
import { Landmarks, LANDMARKS, POIS } from './world/landmarks.js';
import { MapUI } from './ui/MapUI.js';
import { Guide } from './nav/Guide.js';
import { ENCOUNTERS } from './combat/encounters.js';
import { renderPaperMap } from './ui/inkmap.js';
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
  const [physics] = await Promise.all([Physics.create(), preloadModels(), loadHeightmap()]);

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
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.09;   // no acne / crawling on animated characters
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd3f0, 0xf0b090, 1.25);
  scene.add(hemi);

  const world = new World(scene, physics);
  const setpieces = buildSetpieces(world);
  const decor = new Decor(world);
  const landmarks = new Landmarks(world, decor);
  const mergeInfo = mergeStatics(scene);
  console.info(`static meshes merged: ${mergeInfo.before} -> ${mergeInfo.after} draw calls`);
  const tSv = performance.now();
  const survey = surveyWorld(physics);
  const paperMap = renderPaperMap(survey);
  console.info(`world survey + paper map: ${Math.round(performance.now() - tSv)} ms`);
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

  // ---- navigation: minimap + compass + full map, guiding wind, points of interest ----
  const mapUI = new MapUI({ paperMap, landmarks: LANDMARKS, pois: POIS, roads: landmarks.road });
  const guide = new Guide({ scene, survey, companion, audio, grass: landmarks.grass });
  const explore = { shards: 0, shrineCd: {} };
  guide.onSoftHint = () => { if (mode === 'play') hud.toast('Moth tugs at the wind \u2014 this way. (hold G)', 2.8); };
  const CACHE_GIFTS = ['A heart shard, warm as a coal.', 'Another heart shard. It hums.'];
  /** Where the guide, compass and minimap point: the next unlocked fight, the mural, the gate, then unfound places. */
  function objectiveTarget() {
    if (combat.inCombat) return null;
    const p = controller.pos;
    if (combat.enabled) {
      if (combat.progress.cleared.includes('ruins') && !story.flags.has('heightWall:done')) return { x: SPOTS.muralStand.x, z: SPOTS.muralStand.z, label: 'The carved height wall' };
      const e = combat.nextEncounter();
      if (e) return { x: e.center[0], z: e.center[1], label: e.title };
      if (!story.flags.has('gate')) return { x: SPOTS.gateStand.x, z: SPOTS.gateStand.z, label: 'The Lantern Gate' };
    }
    let best = null, bd = Infinity;
    for (const q of POIS) {
      if (q.found || q.kind === 'shrine') continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best ? { x: best.x, z: best.z, label: best.kind === 'cache' ? 'A hidden cache' : best.name } : null;
  }
  function refreshMarkers() {
    const m = [];
    const next = combat.enabled ? combat.nextEncounter() : null;
    for (const e of ENCOUNTERS) {
      if (!combat.enabled) break;
      const cleared = combat.progress.cleared.includes(e.id);
      if (cleared) { m.push({ x: e.checkpoint[0], z: e.checkpoint[2], icon: 'checkpoint', label: 'Checkpoint' }); continue; }
      const unlocked = !e.requires || story.flags.has(e.requires);
      if (unlocked) m.push({ x: e.center[0], z: e.center[1], icon: e.kind === 'boss' || e.kind === 'miniboss' ? 'boss' : 'encounter', label: e.title, edge: e === next });
    }
    for (const n of npcs) m.push({ x: n.position.x, z: n.position.z, icon: 'npc', label: n.name });
    mapUI.markers = m;
  }
  let navT = 0, navTarget = null, guideNagged = 0;
  function updateNav(dt) {
    const p = controller.pos;
    navT -= dt;
    if (navT <= 0) {
      navT = 0.25;
      navTarget = mode === 'play' ? objectiveTarget() : null;
      mapUI.objective = navTarget;
      refreshMarkers();
      if (mode === 'play') {
        mapUI.reveal(p.x, p.z, 34);
        for (const l of LANDMARKS) if (!mapUI.discovered.has(l.id) && Math.hypot(l.x - p.x, l.z - p.z) < (l.far ? 30 : 26)) {
          mapUI.discovered.add(l.id); hud.toast('Discovered: ' + l.name, 2.4); audio.cue('flutter');
        }
      }
    }
    if (mode !== 'play') return;
    // lookouts, shrines, caches
    let cache = null;
    for (const q of POIS) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (q.kind === 'lookout' && !q.found && d < q.r + 0.8 && p.y > q.y - 1.2) {
        q.found = true; mapUI.reveal(q.x, q.z, q.reveal); audio.cue('chime');
        hud.toast(`${q.name}: the land below unfolds on your map.`, 3.2);
      } else if (q.kind === 'shrine' && d < q.r + 0.6) {
        if (!q.found) { q.found = true; mapUI.reveal(q.x, q.z, 50); }
        if ((explore.shrineCd[q.id] ?? 0) < time && combat.pc.hp < combat.pc.maxHearts * 2) {
          explore.shrineCd[q.id] = time + 30; combat.pc.hp = combat.pc.maxHearts * 2; combat.pc.stamina = combat.pc.staminaMax;
          audio.cue('chime'); hud.toast(`${q.name}: the wind mends you.`, 2.6);
        }
      } else if (q.kind === 'cache' && !q.found && d < 1.9) cache = q;
    }
    if (cache && !promptEl.classList.contains('show')) {
      promptEl.classList.add('show'); promptEl.innerHTML = '<b>E</b>Open the cache';
      if (input.consumeToggle('KeyE') || input.consumeToggle('PadY')) openCache(cache);
    }
  }
  function openCache(q) {
    q.found = true; if (q.obj) q.obj.visible = false;
    explore.shards++;
    audio.combat('reward');
    if (explore.shards % 3 === 0) {
      combat.progress.hearts++; combat.pc.maxHearts = combat.progress.hearts; combat.pc.hp = combat.pc.maxHearts * 2;
      hud.toast('Three heart shards fuse \u2014 one more heart!', 3.2);
    } else hud.toast(`${CACHE_GIFTS[(explore.shards % 3) - 1]} (${explore.shards % 3}/3)`, 2.8);
    saveGame();
  }
  const exploreSave = () => ({ fog: mapUI.saveFog(), disc: [...mapUI.discovered], found: POIS.filter((q) => q.found).map((q) => q.id), shards: explore.shards });
  const exploreLoad = (x) => {
    mapUI.loadFog(x?.fog); mapUI.discovered = new Set(x?.disc ?? []); explore.shards = x?.shards ?? 0;
    const f = new Set(x?.found ?? []);
    for (const q of POIS) { q.found = f.has(q.id); if (q.obj) q.obj.visible = !q.found; }
  };
  const openMap = () => { if (mode !== 'play' || combat.inCombat) return; mode = 'map'; mapUI.toggle(true); if (document.pointerLockElement) document.exitPointerLock(); audio.cue('flutter'); };
  const closeMap = () => { if (mode !== 'map') return; mapUI.toggle(false); mode = 'play'; input.requestLock(); };

  // ---- settings, save / load, pause ----
  let settings = Save.settings();
  const applySettings = (st) => {
    settings = st;
    audio.setVolume?.(st.volume);
    input.sensitivity = st.sensitivity; input.invertY = st.invertY;
    ink.uniforms.uShowOutlines.value = st.outlines ? 1 : 0;
    inkHatchUniforms.uHatchOn.value = st.hatching ? 1 : 0;
    game.difficulty = st.difficulty; combat?.setDifficulty(st.difficulty);
    Object.assign(mapUI.settings, { minimap: st.minimap, northUp: st.northUp, compass: st.compass });
    guide.enabledFx = st.guideFx; guide.autoHint = st.autoHint;
  };
  const saveGame = () => {
    if (mode === 'title') return;
    Save.write({
      flags: [...story.flags], pos: controller.safePos.toArray(), facing: controller.facing,
      env: env.name, objective: document.getElementById('objective').textContent,
      npcTalks: Object.fromEntries(npcs.map((n) => [n.def.id, n.talkIndex])),
      progress: combat.progress, explore: exploreSave(),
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
    exploreLoad(data.explore);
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
  // No story: New Game drops you straight into play by the glider wreck.
  const startPlay = (fresh) => {
    if (mode !== 'title') return;
    if (fresh) { Save.clear(); combat.applyProgress(null); exploreLoad(null); }
    audio.start(); hud.hideTitle(); story.flags.add('opening'); story.flags.add('opening:done');
    const w = SPOTS.wake, p = new THREE.Vector3(w.x, heightAt(w.x, w.z) + 1.2, w.z);
    controller.teleport(p); controller.safePos.copy(p); controller.facing = Math.PI * 0.85;
    env.set('noon', 0);
    mode = 'play'; tpc.yaw = controller.facing + Math.PI; tpc.pitch = -0.22; tpc.snap(p);
    input.requestLock();
    ui.setObjective(combat.enabled ? 'Explore the Pink Sands. Follow the old colonnade.' : 'Free roam the Pink Sands.');
  };
  const newGame = () => startPlay(true);
  const freeRoam = () => startPlay(false);
  document.getElementById('btn-new').addEventListener('click', (e) => { e.stopPropagation(); newGame(); });
  document.getElementById('btn-explore').addEventListener('click', (e) => { e.stopPropagation(); freeRoam(); });
  canvas.addEventListener('click', () => { if (mode === 'play') input.requestLock(); });
  addEventListener('keydown', (e) => { if (mode === 'title' && e.code === 'Enter') newGame(); });

  // ---- debug / screenshot hooks ----
  //   ?play               skip title, free roam      ?pos=x,y,z  ?cam=yaw,pitch,dist
  //   ?scene=bossIntro    (story cutscenes were removed; only combat cinematics exist)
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
  window.__game = { ENEMY_TYPES, mapUI, guide, explore, objectiveTarget, openCache, openMap, closeMap, POIS, LANDMARKS, survey, paperMap, landmarks, combat, npcs, saveGame, loadGame, pause, resume, menu, env, decor, mergeInfo, scene, camera, controller, tpc, player, companion, physics, world, ink, input, hud, story, cutscenes, ui, audio, THREE, SPOTS, get mode() { return mode; } };

  // ---- loop ----
  const timer = new THREE.Timer();
  timer.connect(document);
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), feet = new THREE.Vector3(), tmpFeet = new THREE.Vector3();
  const moveWorld = new THREE.Vector2();
  let acc = 0, time = 0;
  const perf = { acc: 0, n: 0, scale: 1, enabled: !params.has('noscale') };
  const DT = CONFIG.physics.fixedDt;
  tpc.snap(controller.renderFeet(1, feet));

  const _lf = new THREE.Vector3(), _lr = new THREE.Vector3(), _lu = new THREE.Vector3(), _snap = new THREE.Vector3();
  const texel = (2 * CONFIG.render.shadowExtent) / CONFIG.render.shadowMapSize;
  function snapToShadowTexels(p) {
    _lf.copy(sunDir).negate().normalize();
    _lr.set(0, 1, 0).cross(_lf); if (_lr.lengthSq() < 1e-6) _lr.set(1, 0, 0); _lr.normalize();
    _lu.crossVectors(_lf, _lr);
    const a = Math.round(p.dot(_lr) / texel) * texel, b = Math.round(p.dot(_lu) / texel) * texel, c = p.dot(_lf);
    return _snap.copy(_lr).multiplyScalar(a).addScaledVector(_lu, b).addScaledVector(_lf, c);
  }
  function motion() { return { speed: controller.animSpeed, vy: controller.vel.y, grounded: controller.grounded }; }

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
    controller.prevFacing = controller.facing;
    computeMove();
    const co = mode !== 'title' ? combat.step(dt, moveWorld) : { forceVel: null, moveScale: 1, canJump: true, faceYaw: null };
    if (co.moveScale !== 1) moveWorld.multiplyScalar(co.moveScale);
    controller.step(dt, { move: moveWorld, run: mode === 'play' ? input.run && co.moveScale === 1 : !!scripted?.run, jumpPressed: mode === 'play' && input.jumpPressed && co.canJump, forceVel: co.forceVel });
    input.jumpPressed = false;
    physics.step();
    if (co.faceYaw !== null && co.faceYaw !== undefined) { let d = co.faceYaw - controller.facing; d = Math.atan2(Math.sin(d), Math.cos(d)); controller.facing += d * (1 - Math.exp(-18 * dt)); }
    else if (!co.forceVel) updateFacing(dt);
  }

  // ?step: deterministic capture mode — the game only advances when window.__step(n) asks, by exactly
  // 1/60 s per frame (used by scripts/v5shots.mjs for frame sequences under software GL)
  const stepMode = params.has('step') ? (window.__stepMode = { pending: 0 }) : null;
  window.__step = (n = 1) => new Promise((res) => { stepMode.pending += n; stepMode.done = res; });
  function frame() {
    timer.update();
    let dt = Math.min(timer.getDelta(), 0.1);
    if (stepMode) {
      if (stepMode.pending <= 0) { requestAnimationFrame(frame); return; }
      dt = 1 / 60;
      if (--stepMode.pending === 0) setTimeout(() => stepMode.done?.(), 0);
    }
    time += dt;
    input.poll(dt);
    if (input.consumeToggle('KeyF')) hud.toggleFps();
    if (input.consumeToggle('KeyH')) hud.toggleHint();
    if (input.consumeToggle('KeyM')) { if (mode === 'play') openMap(); else if (mode === 'map') closeMap(); }
    if (mode === 'map') {
      if (input.consumeToggle('Escape') || input.consumeToggle('KeyP') || input.consumeToggle('Pause') || input.consumeToggle('PadB')) closeMap();
      mapUI.update(dt, { pos: controller.pos, facing: controller.facing, camHeading: -tpc.yaw, visible: false });
      ink.render(scene, camera, sunDir, time); requestAnimationFrame(frame); return;
    }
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
    if (near && talk && mode === 'play') { const who = near; who.talking = true; game.playCutscene(dialogueScene(who, who.nextTalk(), player.root), () => { who.talking = false; }); }
    if (mode === 'play') { autosave += dt; if (autosave > 20 && !combat.inCombat) { autosave = 0; saveGame(); } }
    if (input.consumeToggle('KeyX') && mode === 'play' && player.katana && !combat.inCombat && combat.pc.state === 'free') {
      player.katana.manual = !player.katana.manual;
    }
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
    player.root.position.copy(controller.visualFeet(alpha, dt, tmpFeet));
    player.root.rotation.y = controller.renderFacing(alpha);
    player.setArmed(combat.inCombat || combat.pc.state !== 'free');
    player.setAnimState(combat.pc.animState() ?? controller.animState());
    const move = combat.pc.state === 'attack' ? combat.pc.move : null;
    player.update(dt, motion(), move && {
      progress: Math.min(1, combat.pc.t / move.dur),
      overhead: move.overhead,
      guardBreak: move.guardBreak,
      reverse: move.anim === 'attack_light2',
    });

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
    updateNav(dt);
    {
      const playing = mode === 'play' && !combat.inCombat;
      const holding = playing && input.guideHeld;
      if (holding && !navTarget && time > guideNagged) { guideNagged = time + 3; hud.toast('The wind is still. Nothing left to find here.', 2.2); }
      guide.update(dt, { objective: playing ? navTarget : null, pos: controller.pos, holding, playing, camera });
      mapUI.update(dt, { pos: controller.pos, facing: controller.facing, camHeading: -tpc.yaw, visible: mode === 'play' });
    }
    dustTimer -= dt;
    if (controller.grounded && controller.horizontalSpeed > 6 && dustTimer <= 0) { dust.burst(feet, 1); dustTimer = 0.22; }
    dust.update(dt);

    // shadow camera follows the player, or the camera during title/cutscenes
    // snapped to whole shadow-map texels in light space so moving doesn't make shadow edges crawl
    const focus = snapToShadowTexels(mode === 'play' ? feet : camera.position);
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(sunDir, 150);

    env.update(dt); sunDir.copy(env.sunDir);
    world.update(time);
    landmarks.update(time);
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
