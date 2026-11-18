// Central tuning values. Everything gameplay-related lives here so it can be
// tweaked without hunting through systems.
export const CONFIG = {
  world: { size: 300, segments: 150, seed: 1337 },
  physics: { fixedDt: 1 / 60, gravity: -26 },
  player: {
    radius: 0.35,
    halfHeight: 0.55,          // capsule half-height (cylinder part); total height = 2*(halfHeight+radius) = 1.8m
    walkSpeed: 4.2,
    runSpeed: 8.0,
    accelGround: 14,
    accelAir: 4,
    jumpVelocity: 9.0,
    coyoteTime: 0.12,
    jumpBuffer: 0.15,
    maxSlopeClimbDeg: 46,
    minSlopeSlideDeg: 46,
    slideAccel: 18,
    stepHeight: 0.42,
    stepMinWidth: 0.25,
    snapToGround: 0.35,
    mass: 70,
    hardLandingHeight: 5,      // metres fallen -> 'land' animation with a short stagger
    fatalFallHeight: 11,       // metres fallen -> respawn
    killY: -40,
    turnSpeed: 12,
  },
  camera: {
    distance: 6.5, minDistance: 1.2, maxDistance: 12,
    height: 1.45, fov: 55,
    minPitch: -1.2, maxPitch: 0.75,
    mouseSensitivity: 0.0022, stickSensitivity: 2.6,
    followLerp: 14,
  },
  render: { maxPixelRatio: 1.5, shadowMapSize: 2048, shadowExtent: 70 },
};
