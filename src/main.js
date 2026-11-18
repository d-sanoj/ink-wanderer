import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Physics } from './core/physics.js';
import { InkRenderer } from './render/InkRenderer.js';
import { inkUniforms } from './render/inkMaterial.js';
import { World } from './world/world.js';
import { Player } from './player/Player.js';
import { CharacterController } from './player/CharacterController.js';
import { ThirdPersonCamera } from './camera/ThirdPersonCamera.js';
import { Input } from './input/Input.js';
import { Hud } from './ui/Hud.js';

const FALL_LINES = [
  'The ground was further down than it looked.',
  'Sand breaks nothing. Rock, however…',
  'Let\u2019s try that from somewhere lower.',
];

async function boot() {
  const params = new URLSearchParams(location.search);
  const canvas = document.getElementById('game');
  const ink = new InkRenderer(canvas);
  const physics = await Physics.create();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 900);

  // Lighting: warm low sun + sky/ground hemisphere fill. Toon ramp does the banding.
  const sunDir = new THREE.Vector3(-0.55, 0.62, -0.45).normalize();
  const sun = new THREE.DirectionalLight(0xfff1e0, inkUniforms.uSunIntensity.value);
  sun.castShadow = true;
  const E = CONFIG.render.shadowExtent;
  Object.assign(sun.shadow.camera, { left: -E, right: E, top: E, bottom: -E, near: 1, far: 400 });
  sun.shadow.mapSize.set(CONFIG.render.shadowMapSize, CONFIG.render.shadowMapSize);
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xbcd3f0, 0xf0b090, 1.25));

  const world = new World(scene, physics);
  const player = new Player(scene);
  const controller = new CharacterController(physics, world.spawn);
  const tpc = new ThirdPersonCamera(camera, physics);
  tpc.excludeCollider = controller.collider;
  const input = new Input(canvas);
  const hud = new Hud();

  controller.events.onFatalFall = () => {
    hud.flashFade(1.0);
    hud.toast(FALL_LINES[Math.floor(Math.random() * FALL_LINES.length)], 3);
  };

  // ---- resize ----
  const resize = () => {
    ink.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize); resize();

  // ---- title / start ----
  let playing = false;
  const start = () => {
    if (!playing) { playing = true; hud.hideTitle(); tpc.yaw = Math.PI; tpc.pitch = -0.22; }
    input.requestLock();
  };
  canvas.addEventListener('click', start);
  document.getElementById('title').addEventListener('click', start);
  addEventListener('keydown', (e) => { if (!playing && (e.code === 'Enter' || e.code === 'Space')) start(); });

  // ---- debug / screenshot hooks (?play, ?pos=x,y,z, ?cam=yaw,pitch,dist) ----
  if (params.has('play')) { playing = true; hud.hideTitle(); }
  if (params.has('pos')) { const [x, y, z] = params.get('pos').split(',').map(Number); controller.teleport(new THREE.Vector3(x, y, z)); }
  if (params.has('cam')) {
    const [y, p, d] = params.get('cam').split(',').map(Number);
    tpc.yaw = y; tpc.pitch = p; if (d) { tpc.wantDistance = d; tpc.curDistance = d; }
  }
  window.__game = { scene, camera, controller, tpc, player, physics, world, ink, input, hud, THREE, get playing() { return playing; } };

  // ---- loop ----
  const timer = new THREE.Timer();
  timer.connect(document);
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), feet = new THREE.Vector3();
  const moveWorld = new THREE.Vector2();
  let acc = 0, time = 0;
  const DT = CONFIG.physics.fixedDt;
  tpc.snap(controller.renderFeet(1, feet));

  function frame() {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    time += dt;
    input.poll(dt);
    if (input.consumeToggle('KeyF')) hud.toggleFps();
    if (input.consumeToggle('KeyH')) hud.toggleHint();
    if (input.consumeToggle('KeyO')) ink.uniforms.uShowOutlines.value ^= 1;

    if (playing) {
      tpc.rotate(input.look.x, input.look.y);
      if (input.zoom) { tpc.zoom(input.zoom); input.zoom = 0; }
    }
    tpc.groundBasis(fwd, right);
    const mv = playing ? input.move : new THREE.Vector2();
    moveWorld.set(right.x * mv.x + fwd.x * mv.y, right.z * mv.x + fwd.z * mv.y);

    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 5) {
      controller.step(DT, { move: moveWorld, run: input.run, jumpPressed: playing && input.jumpPressed });
      input.jumpPressed = false;
      physics.step();
      acc -= DT; steps++;
    }
    if (steps === 5) acc = 0;
    const alpha = acc / DT;
    physics.syncMeshes(alpha);

    // player visuals: position, facing toward movement, animation state
    controller.renderFeet(alpha, feet);
    player.root.position.copy(feet);
    if (moveWorld.lengthSq() > 0.01 && controller.respawning <= 0) {
      const targetYaw = Math.atan2(moveWorld.x, moveWorld.y);
      let d = targetYaw - controller.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      controller.facing += d * (1 - Math.exp(-CONFIG.player.turnSpeed * dt));
    }
    player.root.rotation.y = controller.facing;
    player.setAnimState(controller.animState());
    player.update(dt, { speed: controller.horizontalSpeed, vy: controller.vel.y, grounded: controller.grounded });

    // camera
    if (playing) tpc.update(dt, feet);
    else { // title: slow cinematic orbit
      const a = time * 0.04 + 0.6;
      camera.position.set(Math.sin(a) * 58, 20 + Math.sin(time * 0.2) * 1.5, -30 + Math.cos(a) * 58);
      camera.lookAt(0, 8, -40);
    }

    // shadow camera follows the player
    sun.target.position.copy(feet);
    sun.position.copy(feet).addScaledVector(sunDir, 150);

    world.update(time);
    hud.update(dt);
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
