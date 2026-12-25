// Global constants for Breeze Line. Everything that more than one module must agree on lives here
// (or in world.js / trainspec.js). Units: metres, seconds. Y is up, sea level is y = 0.
import * as THREE from 'three';
import { ROUTE, ROUTE_ID } from './route.js';

const deg = Math.PI / 180;

// ---- Sun -----------------------------------------------------------------------------------
// The sun sets over the sea. The sea is on the -X side; the train travels towards +Z.
// The sun sits low, ahead-and-seaward of the train.
const SUN_ELEVATION = 6.5 * deg;
const SUN_HEADING = new THREE.Vector2(-0.86, 0.51).normalize(); // horizontal (x, z)
const sunDir = new THREE.Vector3(
  Math.cos(SUN_ELEVATION) * SUN_HEADING.x,
  Math.sin(SUN_ELEVATION),
  Math.cos(SUN_ELEVATION) * SUN_HEADING.y,
).normalize();

// ---- Wind (onshore sea breeze) ---------------------------------------------------------------
const windDir = new THREE.Vector2(0.92, 0.39).normalize(); // blows from the sea towards land (x, z)

export const CONFIG = {
  seed: 20261224,
  seaLevel: 0,

  sun: {
    dir: sunDir,                                   // unit vector pointing from the ground TO the sun
    elevation: SUN_ELEVATION,
    color: new THREE.Color(1.0, 0.56, 0.27),       // linear RGB, direct light tint
    intensity: 3.3,                                // DirectionalLight intensity
    discColor: new THREE.Color(1.0, 0.72, 0.42),
  },
  ambient: {
    sky: new THREE.Color(0.36, 0.42, 0.70),        // hemisphere sky colour (linear)
    ground: new THREE.Color(0.40, 0.27, 0.18),     // bounce from warm sand
    intensity: 0.55,
    envIntensity: 0.75,
  },
  fog: {
    density: 0.00046,       // base extinction at sea level (per metre)
    heightFalloff: 0.018,   // exponential falloff with altitude
    maxOpacity: 0.96,
  },
  wind: {
    dir: windDir,           // unit Vector2 (x, z)
    speed: 7.5,             // m/s - how fast gusts travel
    strength: 1.0,          // global multiplier used by sway shaders
  },

  // ---- Ride timeline (seconds of "ride time") ----
  ride: {
    departAt: 3.0,          // train starts moving
    arriveAt: 60.0,         // train is stopped at the far station
    endAt: 66.0,            // end card
    accelTime: 21.0,
    brakeTime: 21.0,
    doorsCloseStart: 0.4,
    doorsCloseEnd: 2.3,
    doorsOpenStart: 61.0,
    doorsOpenEnd: 63.0,
  },

  // ---- Sound ----
  audio: {
    // starting positions of the two sliders in the settings, 0..1 (each listener's own choice is remembered)
    effects: 0.45,              // train, sea, wind, station
    music: 0.45,                // YouTube radio and built-in music
  },

  // ---- Music ----
  music: {
    youtubeId: 'rFZHOHl-L8A',   // Lofi Girl live radio, played in YouTube's own embedded player (audio/radio.js)
    youtubeLabel: 'Lofi Girl',
  },

  post: {
    exposure: 1.0,
    toneMapping: 'ACES',    // 'ACES' | 'AgX' | 'Neutral'
  },
};

// ---- Quality tiers ----------------------------------------------------------------------------
// Modules MUST scale their cost with these numbers (never hard-code "high" assumptions).
export const QUALITY = {
  low: {
    tier: 'low', level: 0, maxPixelRatio: 1.0, renderScale: 0.8,
    shadows: false, shadowMapSize: 1024,
    post: false, bloom: false, antialias: true,
    density: 0.35,          // multiplier for scattered instances (grass, shrubs, rocks...)
    grassBlades: 40000,
    oceanSegments: 96,
    terrainDetail: 0.5,     // multiplier for terrain tessellation
    textureSize: 512,       // base size for procedural textures
    reflections: false, interiorDetail: 0.5, maxLights: 0,
  },
  medium: {
    tier: 'medium', level: 1, maxPixelRatio: 1.5, renderScale: 1.0,
    shadows: true, shadowMapSize: 2048,
    post: true, bloom: true, antialias: false,
    density: 0.65,
    grassBlades: 110000,
    oceanSegments: 160,
    terrainDetail: 0.75,
    textureSize: 1024,
    reflections: true, interiorDetail: 0.8, maxLights: 0,
  },
  high: {
    tier: 'high', level: 2, maxPixelRatio: 2.0, renderScale: 1.0,
    shadows: true, shadowMapSize: 4096,
    post: true, bloom: true, antialias: false,
    density: 1.0,
    grassBlades: 220000,
    oceanSegments: 256,
    terrainDetail: 1.0,
    textureSize: 1024,
    reflections: true, interiorDetail: 1.0, maxLights: 0,
  },
  ultra: {
    tier: 'ultra', level: 3, maxPixelRatio: 2.0, renderScale: 1.0,
    shadows: true, shadowMapSize: 4096,
    post: true, bloom: true, antialias: false,
    density: 1.5,
    grassBlades: 380000,
    oceanSegments: 384,
    terrainDetail: 1.35,
    textureSize: 2048,
    reflections: true, interiorDetail: 1.0, maxLights: 0,
  },
};

export function pickQuality(requested) {
  if (requested && QUALITY[requested]) return { ...QUALITY[requested] };
  const ua = navigator.userAgent || '';
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  if (mobile) return { ...(cores >= 8 && mem >= 6 ? QUALITY.medium : QUALITY.low), mobile: true };
  if (cores <= 4 || mem <= 4) return { ...QUALITY.medium };
  return { ...QUALITY.high };
}

// ---- Per-route settings ------------------------------------------------------------------------
// Applied here, at module evaluation, so that everything derived from CONFIG (the GLSL constants in
// shaderlib.js, the ride table, the sky bake) sees the final values. The coast route changes nothing.
CONFIG.routeId = ROUTE_ID;
CONFIG.route = ROUTE;
if (ROUTE_ID === 'leman') {
  // Same sun (low over the Jura, ahead-right of the train). A light breeze off the lake instead of the sea wind.
  CONFIG.wind.dir = new THREE.Vector2(-0.90, 0.44).normalize();   // from the lake (+X) towards the land
  CONFIG.wind.speed = 5.0;
  CONFIG.wind.strength = 0.6;
  CONFIG.ambient.ground = new THREE.Color(0.27, 0.27, 0.17);       // bounce from grass, vines and gravel, not sand
  CONFIG.fog.density = 0.00034;                                    // clear evening air: the Alps must read across the lake
}

// Vertical FOV helper: shots are designed for a 16:9 frame. On narrow (portrait) screens we widen
// the vertical FOV so the horizontal coverage does not collapse.
export function fitFov(baseVfovDeg, aspect) {
  const designAspect = 16 / 9;
  if (aspect >= designAspect) return baseVfovDeg;
  const hHalf = Math.atan(Math.tan(baseVfovDeg * deg / 2) * designAspect);
  // keep a share of the designed horizontal FOV; the narrower the screen the more we keep
  const keep = THREE.MathUtils.lerp(1.0, 0.62, THREE.MathUtils.clamp((designAspect - aspect) / (designAspect - 0.45), 0, 1));
  const v = 2 * Math.atan(Math.tan(hHalf * keep) / aspect) / deg;
  return Math.min(v, 100);
}
