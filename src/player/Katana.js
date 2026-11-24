import * as THREE from 'three';

const up = new THREE.Vector3(0, 1, 0);
const forward = new THREE.Vector3(0, 0, 1);
const guard = 0.083;
const supportOffset = 0.091;
const { smoothstep, degToRad } = THREE.MathUtils;

const ready = [0, 0.206, 1.00, 0.146, 44, 17, 12, 0];
const light = [
  ready,
  [0.29, 0.39, 1.35, 0.10, -32, 106, -24, 0],
  [0.43, 0.20, 1.30, 0.42, -4, 18, -14, 0],
  [0.62, -0.22, 1.12, 0.34, 22, -75, 6, 0],
  [1, ...ready.slice(1)],
];
const heavy = [
  ready,
  [0.22, 0.112, 1.19, 0.245, -43, 17, 5, 1],
  [0.43, 0.176, 1.49, 0.30, -78, 22, 13, 1],
  [0.53, 0.092, 1.29, 0.405, -22, 0, 4, 1],
  [0.67, -0.027, 1.00, 0.387, 58, -20, -8, 1],
  [0.78, 0.024, 0.976, 0.302, 60, -16, -4, 1],
  [1, ...ready.slice(1)],
];

function sample(poses, progress) {
  const index = poses.findIndex((p, i) => i > 0 && progress <= p[0]);
  const next = poses[index < 0 ? poses.length - 1 : index];
  const prev = poses[(index < 0 ? poses.length - 1 : index) - 1];
  const amount = smoothstep(progress, prev[0], next[0]);
  return prev.map((value, i) => THREE.MathUtils.lerp(value, next[i], amount));
}

function orientation(direction, across) {
  const right = new THREE.Vector3().crossVectors(across, direction).normalize();
  const normal = new THREE.Vector3().crossVectors(direction, right).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, normal, direction));
}

function joint(nodes, name) {
  return Object.values(nodes).find((node) => node.name.replace(/_\d+$/, '') === name);
}

function hand(nodes, side) {
  const get = (name) => joint(nodes, 'Bip001-' + side + '-' + name);
  const wrist = get('Hand'), shoulder = get('UpperArm'), elbow = get('Forearm');
  const index = get('Finger1'), middle = get('Finger2'), little = get('Finger4');
  const at = (bone) => bone.getWorldPosition(new THREE.Vector3());
  const wristPosition = at(wrist), wristInverse = wrist.getWorldQuaternion(new THREE.Quaternion()).invert();
  const reach = at(middle).sub(wristPosition);
  const across = at(little).sub(at(index)).normalize();
  const toward = reach.clone().normalize();
  const palmNormal = toward.clone().cross(across).normalize();
  const bend = at(get('Finger22')).sub(at(middle)).dot(palmNormal);
  if (bend < 0) palmNormal.negate();
  const curl = toward.clone().cross(palmNormal).normalize();
  const fingers = [];
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 3; j++) {
      const bone = get('Finger' + i + (j ? j : ''));
      if (!bone) continue;
      const axis = curl.clone();
      const next = j < 2 ? get('Finger' + i + (j + 1)) : bone.children[0];
      if (i === 0 && next) {
        const follow = at(next).sub(at(bone));
        const wrap = at(middle).addScaledVector(palmNormal, 0.023).sub(at(bone));
        axis.crossVectors(follow, wrap).normalize();
      }
      axis.applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert());
      const angle = i === 0 ? (j === 0 ? 22 : 28) : [43, 61, 39][j];
      fingers.push({
        bone, rest: bone.quaternion.clone(),
        grip: bone.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, degToRad(angle))),
      });
    }
  }
  return {
    wrist, shoulder, elbow, fingers, at,
    offset: reach.multiplyScalar(0.67).addScaledVector(palmNormal, 0.011).applyQuaternion(wristInverse),
    palm: wristInverse.multiply(orientation(toward, across)),
  };
}

function setWorldRotation(bone, rotation, weight) {
  const local = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(rotation);
  bone.quaternion.slerp(local, weight);
  bone.updateWorldMatrix(false, true);
}

function reachCorrection(arm, palm, rotation) {
  const shoulder = arm.at(arm.shoulder), elbow = arm.at(arm.elbow);
  const length = shoulder.distanceTo(elbow) + elbow.distanceTo(arm.at(arm.wrist)) - 0.034;
  const delta = palm.clone().sub(arm.offset.clone().applyQuaternion(rotation)).sub(shoulder);
  return delta.clone().clampLength(0, length).sub(delta);
}

function solveLimb(start, middle, end, target, rotation, weight, pole) {
  if (weight <= 0) return;
  const position = (bone) => bone.getWorldPosition(new THREE.Vector3());
  const origin = position(start), elbow = position(middle);
  const upper = elbow.clone().sub(origin), lower = position(end).sub(elbow);
  const delta = target.clone().sub(origin);
  const a = upper.length(), b = lower.length();
  const distance = THREE.MathUtils.clamp(delta.length(), Math.abs(a - b) + 0.005, a + b - 0.005);
  const axis = delta.normalize();
  const line = (a * a - b * b + distance * distance) / (2 * distance);
  const bend = Math.sqrt(Math.max(0, a * a - line * line));
  const bendDirection = pole.clone().projectOnPlane(axis).normalize();
  const middleGoal = axis.clone().multiplyScalar(line).addScaledVector(bendDirection, bend);
  const endGoal = origin.clone().addScaledVector(axis, distance);

  const startRotation = new THREE.Quaternion().setFromUnitVectors(upper.normalize(), middleGoal.normalize())
    .multiply(start.getWorldQuaternion(new THREE.Quaternion()));
  setWorldRotation(start, startRotation, weight);
  const middleAfter = position(middle);
  const middleRotation = new THREE.Quaternion().setFromUnitVectors(position(end).sub(middleAfter).normalize(),
    endGoal.sub(middleAfter).normalize()).multiply(middle.getWorldQuaternion(new THREE.Quaternion()));
  setWorldRotation(middle, middleRotation, weight);
  setWorldRotation(end, rotation, weight);
}

function solveArm(arm, palm, rotation, weight, pole) {
  if (weight <= 0) return;
  const target = palm.clone().sub(arm.offset.clone().applyQuaternion(rotation));
  solveLimb(arm.shoulder, arm.elbow, arm.wrist, target, rotation, weight, pole);
  for (const { bone, rest, grip } of arm.fingers) bone.quaternion.copy(rest).slerp(grip, weight);
}

export class Katana {
  constructor(player, nodes, model) {
    this.root = player;
    this.hips = joint(nodes, 'Bip001-Pelvis');
    this.chest = joint(nodes, 'Bip001-Spine1');
    this.legs = ['L', 'R'].map((side) =>
      ['Thigh', 'Calf', 'Foot'].map((part) => joint(nodes, 'Bip001-' + side + '-' + part)));

    this.right = hand(nodes, 'R');
    this.left = hand(nodes, 'L');
    this.sword = model.getObjectByName('Katana');
    this.scabbard = model.getObjectByName('Scabbard');
    this.tip = new THREE.Object3D();
    this.tip.position.set(0, -0.007, 0.625);
    this.sword.add(this.tip);
    player.add(this.sword, this.scabbard);
    this.progress = 0;
    this.manual = false;
    this.trail = new InkTrail(player);
  }

  wristRotation(arm, position, axis, rotation, left) {
    const elbow = arm.at(arm.shoulder).add(new THREE.Vector3(left ? 0.11 : -0.11, -0.21, -0.09).applyQuaternion(rotation));
    const line = position.clone().sub(elbow).projectOnPlane(axis);
    if (line.lengthSq() < 0.0016) line.copy(forward).applyQuaternion(rotation).projectOnPlane(axis);
    return orientation(line.normalize(), axis.clone().negate()).multiply(arm.palm.clone().invert());
  }

  settleStance(phase, heavySwing, direction, rotation) {
    const worldUp = up.clone().applyQuaternion(rotation);
    const worldRight = new THREE.Vector3(1, 0, 0).applyQuaternion(rotation);
    const load = smoothstep(phase, 0.18, 0.64) * (1 - smoothstep(phase, 0.68, 1));
    const planted = smoothstep(phase, 0, 0.18) * (1 - smoothstep(phase, 0.86, 1));
    const feet = this.legs.map(([, , foot]) =>
      [foot.getWorldPosition(new THREE.Vector3()), foot.getWorldQuaternion(new THREE.Quaternion())]);
    const center = this.hips.getWorldPosition(new THREE.Vector3()).addScaledVector(worldUp, -(heavySwing ? .092 : .045) * load)
      .addScaledVector(direction, (heavySwing ? .068 : .025) * load);
    this.hips.position.copy(this.hips.parent.worldToLocal(center));
    this.hips.updateWorldMatrix(false, true);
    const twist = (smoothstep(phase, 0, 0.35) - 2 * smoothstep(phase, 0.43, 0.73))
      * (1 - smoothstep(phase, 0.77, 1));
    const chestRotation = this.chest.getWorldQuaternion(new THREE.Quaternion())
      .premultiply(new THREE.Quaternion().setFromAxisAngle(worldUp, twist * (heavySwing ? -0.26 : -0.38)))
      .premultiply(new THREE.Quaternion().setFromAxisAngle(worldRight, load * (heavySwing ? 0.32 : 0.16)));
    setWorldRotation(this.chest, chestRotation, 1);
    this.legs.forEach(([thigh, calf, foot], i) => {
      const [target, footRotation] = feet[i];
      if (heavySwing && i === 0) {
        const step = smoothstep(phase, 0.32, 0.56) * (1 - smoothstep(phase, 0.79, 1));
        const hop = Math.sin(Math.PI * smoothstep(phase, 0.31, 0.58))
          + Math.sin(Math.PI * smoothstep(phase, 0.79, 1));
        target.addScaledVector(direction, 0.15 * step).addScaledVector(worldRight, 0.042 * step)
          .addScaledVector(worldUp, 0.056 * hop);
      }
      const pole = direction.clone().addScaledVector(worldRight, i === 0 ? 0.2 : -0.2);
      solveLimb(thigh, calf, foot, target, footRotation, planted, pole);
    });
  }

  update(dt, armed, swing, state) {
    const root = this.root;
    const target = armed || this.manual ? 1 : 0;
    this.progress = swing ? 1 : this.progress + THREE.MathUtils.clamp(target - this.progress, -dt, dt / 0.83);
    const progress = this.progress;
    const isHeavy = swing?.overhead || swing?.guardBreak;
    const phase = swing?.progress ?? 0;
    const worldRotation = root.getWorldQuaternion(new THREE.Quaternion());
    if (swing) this.settleStance(phase, isHeavy, forward.clone().applyQuaternion(worldRotation), worldRotation);
    const slide = smoothstep(progress, 0.19, 0.71);
    const brace = smoothstep(progress, 0.16, 0.56) * (1 - smoothstep(progress, 0.71, 0.98));
    const hip = root.worldToLocal(this.hips.getWorldPosition(new THREE.Vector3()));
    const mouth = hip.add(new THREE.Vector3(0.193, 0.064, 0.060 - 0.27 * brace));
    const insertDirection = new THREE.Vector3(0.025, -0.56, -0.828).normalize();
    const sheathRotation = orientation(insertDirection, up);
    this.scabbard.position.copy(mouth);
    this.scabbard.quaternion.copy(sheathRotation);
    const inserted = mouth.clone().addScaledVector(insertDirection, -guard - 0.575 * slide);
    const transfer = smoothstep(progress, 0.70, 0.98);
    const pose = swing ? sample(isHeavy ? heavy : light, phase) : state === 'block'
      ? [0, 0.095, 1.25, 0.35, -22, 55, 15, 0.85]
      : state === 'charge' ? heavy[1] : ready;
    const reversed = swing?.reverse && !isHeavy ? -1 : 1;
    const x = pose[1] * reversed;
    const weapon = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      degToRad(pose[4]), degToRad(-pose[5] * reversed), degToRad(-pose[6] * reversed), 'YXZ'));
    const handLocal = inserted.lerp(new THREE.Vector3(-x, pose[2], pose[3]), transfer);
    const gripRotation = sheathRotation.slerp(weapon, transfer);
    const axis = forward.clone().applyQuaternion(gripRotation).applyQuaternion(worldRotation);
    const right = root.localToWorld(handLocal.clone());
    const left = progress < 0.99
      ? root.localToWorld(mouth.clone().addScaledVector(insertDirection, 0.075))
      : right.clone().addScaledVector(axis, -supportOffset);
    const weightL = progress < 0.99 ? 0.82 * brace : pose[7];
    const weightR = smoothstep(progress, 0.015, 0.20);
    const rotateR = this.wristRotation(this.right, right, axis, worldRotation, false);
    const rotateL = this.wristRotation(this.left, left, axis, worldRotation, true);
    if (weightL > 0.7 && progress > 0.99) {
      for (let i = 0; i < 3; i++) {
        right.add(reachCorrection(this.right, right, rotateR));
        left.copy(right).addScaledVector(axis, -supportOffset);
        right.add(reachCorrection(this.left, left, rotateL));
      }
      left.copy(right).addScaledVector(axis, -supportOffset);
    }

    if (state !== 'dead' && state !== 'dodge' && state !== 'hurt') {
      solveArm(this.right, right, rotateR, weightR, new THREE.Vector3(-1, -0.31, -0.42).applyQuaternion(worldRotation));
      solveArm(this.left, left, rotateL, weightL, new THREE.Vector3(1, -0.31, -0.42).applyQuaternion(worldRotation));
    }
    const palm = this.right.at(this.right.wrist).add(
      this.right.offset.clone().applyQuaternion(this.right.wrist.getWorldQuaternion(new THREE.Quaternion())));
    const drawnWeight = smoothstep(progress, 0.71, 0.815);
    this.sword.position.copy(handLocal).lerp(root.worldToLocal(palm), drawnWeight);
    this.sword.quaternion.copy(gripRotation);
    this.sword.updateWorldMatrix(true, true);
    const active = !!swing && phase > (isHeavy ? 0.44 : 0.26) && phase < (isHeavy ? 0.72 : 0.63);
    this.trail.update(dt, this.sword.localToWorld(new THREE.Vector3(0, 0.012, 0.13)),
      this.tip.getWorldPosition(new THREE.Vector3()), active, isHeavy);
  }
}

class InkTrail {
  constructor(root) {
    this.root = root;
    this.segments = [];
    this.positions = new THREE.BufferAttribute(new Float32Array(30 * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.uvs = new THREE.BufferAttribute(new Float32Array(30 * 4), 2).setUsage(THREE.DynamicDrawUsage);
    const indices = [];
    for (let i = 0; i < 29; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('uv', this.uvs);
    geometry.setIndex(indices);
    geometry.setDrawRange(0, 0);
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, depthWrite: false,
      vertexShader: `
        varying vec2 stroke;
        void main() {
          stroke = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec2 stroke;
        void main() {
          float n = fract(sin(dot(floor(stroke * vec2(111.0, 57.0)), vec2(127.1, 311.7))) * 43758.5453);
          float edge = min(stroke.x, 1.0 - stroke.x) + sin(stroke.y * 79.0 + stroke.x * 36.0) * .028 - n * .048;
          float mask = smoothstep(.005, .094, edge - stroke.y * stroke.y * .082);
          float alpha = mask * pow(max(0.0, 1.0 - stroke.y), .82) * (.69 + n * .28);
          gl_FragColor = vec4(mix(vec3(.035,.047,.064), vec3(.15,.18,.21), stroke.y * .72 + n * .15), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    root.add(this.mesh);
  }

  update(dt, start, tip, active, heavySwing) {
    for (const s of this.segments) s.age += dt / s.life;
    while (this.segments.length && this.segments[0].age >= 1) this.segments.shift();
    if (active) {
      if (!this.active) this.segments.length = 0;
      if (!this.segments.length || this.segments.at(-1).tip.distanceToSquared(tip) > 0.00018) {
        if (this.segments.length >= 30) this.segments.shift();
        this.segments.push({ start, tip, age: 0, life: heavySwing ? 0.39 : 0.30 });
      }
    }
    this.active = active;
    const inverse = this.root.matrixWorld.clone().invert();
    this.segments.forEach((s, i) => {
      const p = s.start.clone().lerp(s.tip, s.age * 0.12).applyMatrix4(inverse);
      const q = s.tip.clone().applyMatrix4(inverse);
      this.positions.setXYZ(i * 2, p.x, p.y, p.z);
      this.positions.setXYZ(i * 2 + 1, q.x, q.y, q.z);
      this.uvs.setXY(i * 2, 0, s.age);
      this.uvs.setXY(i * 2 + 1, 1, s.age);
    });
    this.positions.needsUpdate = this.uvs.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, this.segments.length - 1) * 6);
  }
}
