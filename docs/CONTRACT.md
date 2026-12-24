# Breeze Line — build contract

A one-minute, real-time, **photo-realistic** 3D train ride made with three.js (r188, WebGL2).
A red electric train waits at a small seaside station at golden hour, leaves, runs along dunes, a
beach, over a tidal inlet, past a lighthouse headland, and stops at the next station ~60 s later.
A steady onshore **sea breeze** moves everything that can move: grass, palms, flags, clouds, waves.

This file is the contract between the modules. Read it fully before writing code.

## 1. The quality bar

"Hyper realistic" is the brief. That means, for every module:

- **Real proportions and real construction.** Model things the way they are built (a rail has a head,
  web and foot; a canopy has columns, beams, purlins, gutters; a palm frond has a rachis and leaflets).
  Look at your render and ask "would a photographer believe this?", not "is this recognisable?".
- **Physically based materials** (`MeshStandardMaterial` / `MeshPhysicalMaterial`) with believable
  albedo (nothing pure white/black/saturated: sand ≈ 0.55–0.65 linear luminance at most, foliage is dark,
  painted metal has clearcoat), roughness variation, normal detail, dirt, wear, wetness. Procedural
  textures only (see §6).
- **No flat, clean, uniform surfaces.** Break up every large surface: grime gradients, panel seams,
  weathering, colour variation, micro-normal detail. Bevel hard edges that catch the low sun.
- **Golden-hour light is the hero.** The sun is 6.5° above the sea horizon. Long shadows, warm rim
  light, back-lit translucency (leaves, grass, sails, parasols), glints on rails / glass / water.
- **Motion everywhere, driven by the shared wind** (§5) — subtle, layered, never mechanical.
- Silhouettes matter more than interior detail for far objects; spend triangles where the cameras go.

Cameras that will be used (design for them): a window seat on the sea side looking out at the beach and
the sunset; the driver's cab looking down the line; drone/tracking shots of the train from the land side
(train against the glittering sea and the sun) and from the beach side (train front-lit, hills behind);
low shots near the rails; wide establishing shots of the stations. The whole thing also runs on phones
(portrait!), so performance budgets (§7) are hard requirements, not suggestions.

## 2. World conventions (see `src/core/world.js`, `tools/map.mjs`)

- Units: metres, seconds. **+Y up, sea level y = 0.**
- **The sea is on the −X side, land on +X. The train travels towards +Z.**
- The sun sets over the sea, ahead-and-seaward of the train: `CONFIG.sun.dir ≈ (-0.85, 0.11, 0.51)`.
- The wind blows onshore: `CONFIG.wind.dir ≈ (0.92, 0.39)` (x, z).
- Track distance `s` (m along the centre line) grows with +Z. **Track point y = top of rail.**
- Run `node tools/map.mjs 1.2` then view `shots/map.png` for a top-down map (image x = world z, image y = world x,
  sea at the top). It also prints key numbers.

Layout along the line (z coordinates): southern hills/cutting (z < −300) → **station A "Baie des Pins"**
(straight track at x = 0, platform z −72…28 on the +X side, train front stops at z = 20) → dunes →
**beach run** (z ≈ 300–480, track only ~40 m from the waterline on a low embankment) → **viaduct over a
tidal inlet** (z ≈ 548; lagoon on the land side) → **lighthouse headland** on the sea side (z ≈ 760) →
**station B "Cap Soleil"** (straight track at x = 48, platform z 916…1008 on the +X side, front stops at
z = 1000) → northern hills. Inland (+X) hills rise to ~150 m.

`world` API (all pure functions, cheap enough to call tens of thousands of times at load, **not** per frame per vertex):

```js
world.height(x, z)            // terrain height incl. railway earthworks + station pads (<0 = under water)
world.normal(x, z, eps?, target?)
world.classify(x, z, out?)    // { h, u, slope, trackDist, trackS, trackSide, water, beach, dune, meadow, hill, rock, station, inlet }
world.shoreX(z)               // x of the waterline at z;  world.shoreDist(x, z) > 0 on land
world.inletMask(x, z)         // 0..1 inside the tidal inlet / lagoon
world.gustAt(x, z, t)         // CPU wind gust 0..1 (matches GLSL blGust)
world.track.length
world.track.pointAt(s, target?)      world.track.tangentAt(s, target?)
world.track.frameAt(s, out?)         // { pos, tan, left, up }  left = +X-ish (inland), up includes cant
world.track.curvatureAt(s)           world.track.sAtZ(z)     world.track.xAtZ(z)
world.track.nearest(x, z, out?)      // { found, dist, s, y, side }  exact within ~40 m of the line
world.stations[i]   // { name, trackX, railY, stopZ, stopS, side:+1, platformTopY, platform:{x0,x1,z0,z1}, pad:{x0,x1,z0,z1,y}, building:{x,z,w,l} }
world.bridge        // { s0, s1, midS, deckY }  no earthworks between s0 and s1
world.inlet, world.poi (lighthouse, pier, beachClub, boatsAtSea, lagoonBoat, villageA, villageB, fishermenRocks), world.bounds
world.FORMATION_DEPTH (0.75: rail top → top of earthworks), FORMATION_HALF_WIDTH (3.4), GAUGE (1.435),
world.PLATFORM_HEIGHT (0.76 above rail), PLATFORM_EDGE_OFFSET (1.62 from track centre)
```

`ctx.shared.heightField` (baked by the shell before any module loads): `{ texture, data, nx, nz, x0, z0, x1, z1, dx, dz,
sample(x, z), uvScale, uvOffset }` — a copy of `world.height` over `world.bounds` at 2.4–3.8 m per texel.
`sample(x, z)` is a ~20× cheaper bilinear lookup (use it for mass scattering; use `world.height` where exact
earthworks matter, i.e. within ~10 m of the track or a station). `texture` is a half-float R texture (metres) for
shaders: `uv = worldPos.xz * uvScale + uvOffset`.

The terrain surface near the line is graded to `railY − 0.75` for ±3.4 m; ballast, sleepers and rails sit
on top of that. Station pads are flat at platform level.

## 3. The ride (`src/core/ride.js`, `src/core/trainspec.js`)

Ride time `t` in seconds: `t < 0` title screen (train waiting, doors open) · `0.4–2.3` doors close ·
`3` departs · accelerates to 100 km/h (27.8 m/s) by t≈24 · cruises · brakes from t≈39 · **`60` stopped at
station B** · `61–63` doors open · `66` end card. Distance travelled ≈ 1008 m.

`frame.ride` (same object as `ctx.rideState`, refreshed every frame):

```js
{ t, s /*track distance of the train's nose*/, distance, speed /*m/s*/, accel, progress /*0..1*/,
  phase /*'boarding'|'accelerating'|'cruising'|'braking'|'arrived'*/, doorsOpen /*0..1*/, wheelAngle /*rad*/,
  cars: [ { index, sCenter, matrix /*rigid, on the rails*/, bodyMatrix /*with suspension sway*/,
            position, quaternion /*of bodyMatrix*/, bogies: [ {s, matrix}, {s, matrix} ] /*front, rear*/ } x3 ] }
```

**Car-local frame:** origin at the car centre on the track centre line at top-of-rail level; +Z = direction
of travel; +Y up; **+X = left of travel = inland/platform side; the sea and sunset are on −X.**
Car 0 leads (cab at its +Z end), car 2 trails (cab at −Z end). All train dimensions, window/door openings
and camera anchor points are in `TRAIN` (`src/core/trainspec.js`) — exterior, interior, station and cameras
must all use them. Doors open on the platform side (+X) only.

## 4. Module interface

Each module is one file `src/modules/<name>.js` (you may add helper files in `src/modules/<name>/`).

```js
export async function create(ctx) {
  // build everything, add to ctx.scene, publish handles on ctx.shared.<name>
  return { update(frame) { /* per-frame, must be cheap */ } };
}
```

`ctx`: `{ THREE, renderer, scene, camera, canvas, container, world, ride, TRAIN, CONFIG, QUALITY, quality,
GLSL, uniforms, shared, app, params, debug, rideState, modules }`

`frame`: `{ time /*ride t*/, dt, elapsed /*continuous seconds*/, ride, camera, state, index }`

`ctx.uniforms` (share these *objects* in your shader materials so they update for free):
`uTime` (continuous seconds), `uRideTime`, `uTrainSpeed`, `uResolution`.

`ctx.app`: `state` ('loading'|'title'|'riding'|'ended'), `start()`, `replay()`, `reset()`, `setMuted(b)`,
`muted`, `setCamera(id)`, `rideTime`, `duration`, `on(evt, fn)` / `emit(evt, …)` with events
`'state'`, `'loading'(progress, label)`, `'muted'`, `'paused'`, `'quality'`, `'camera'`, `'resize'(w, h, dpr)`, `'gesture'`.
Also `paused` / `setPaused(b)` (freezes the ride clock; wind and waves keep moving) and `setQuality(tier|null)`
(stored for the next load). The UI emits `app.emit('gesture')` synchronously inside the first click/tap handler
(before `app.start()`), which is when audio may start.

Load order: `sky, terrain, ocean, track, station, train, interior, vegetation, props, post, audio, director, ui`.
A module may read `ctx.shared.*` published by earlier ones but must not crash if it is missing.

Rules:

- **Only edit files you own.** Never edit `src/core/*`, `src/main.js`, `index.html`, other modules or `tools/*`.
  If you need a core change, say so in your final report (exact change + why) instead of making it.
- Import only `three`, `three/addons/...` and relative files. **No network requests, no external assets**
  (the page runs under a strict CSP: no remote images/fetch; everything is procedural).
- three.js is **r188**. `PCFSoftShadowMap` and `THREE.Clock` are gone/deprecated; check
  `node_modules/three/` sources when unsure an API exists. WebGL2 only (no WebGPU/TSL).
- Do not create lights. The scene has exactly one `DirectionalLight` (sun, with the shadow map), one
  `HemisphereLight`, and an environment map — all owned by `sky`. Lamps, headlights, windows glow with
  **emissive materials (HDR values > 1 so they bloom)**, glow sprites and fake light pools/decals.
- Don't touch renderer state globally (tone mapping, shadow type, clear colour, pixel ratio).
- `update()` must not allocate per frame (reuse vectors) and must not loop over thousands of JS objects.
  Animate with shaders or a handful of matrices.
- Everything deterministic: use `makeRng(seed)` from `src/core/noise.js`, never `Math.random()`.
- Dispose nothing, leak nothing: build once in `create()`.

## 5. Rendering rules (colour, fog, wind, shadows)

**Colour pipeline.** Linear HDR scene → (post: bloom etc.) → tone mapping → sRGB. On the low tier there is
no post-processing and the renderer tone-maps directly. Therefore custom `ShaderMaterial`s must end with:

```glsl
gl_FragColor = vec4(color, alpha);                              // linear, scene-referred (HDR ok)
gl_FragColor.rgb = blApplyFog(gl_FragColor.rgb, cameraPosition, vWorldPos);   // aerial perspective
#include <tonemapping_fragment>
#include <colorspace_fragment>
```

and start with `${ctx.GLSL.common}` (include-guarded GLSL library, `src/core/shaderlib.js`):

```glsl
BL_SUN_DIR, BL_SUN_COLOR, BL_SUN_INTENSITY, BL_WIND_DIR, BL_WIND_SPEED
float blHash11/12/13, vec2 blHash22, float blNoise(vec2), blNoise3(vec3), blFbm(vec2), blFbm3(vec2)   // 0..1
vec3  blSkyColor(vec3 dir)                 // the analytic sunset sky (no sun disc, no clouds)
vec3  blFogColor(vec3 viewDir); float blFogAmount(vec3 camPos, vec3 worldPos); vec3 blApplyFog(color, camPos, worldPos)
float blGust(vec2 xz, float time)          // travelling gust bands, 0..1
vec2  blSway(vec2 xz, float time, float phase)   // horizontal sway offset per unit of flexibility
```

Keep `fog: false` on custom ShaderMaterials (you call `blApplyFog` yourself).

**Built-in materials get the same aerial perspective automatically** (the fog chunks are patched in
`src/core/atmosphere.js`; fog is applied before tone mapping). Just use them normally. To add wind or
other effects to a built-in material use `material.onBeforeCompile` and paste `${GLSL.common}`; remember to
set `material.customProgramCacheKey`. For wind-animated shadow casters also provide a matching
`customDepthMaterial` (or accept a static shadow).

**Wind.** Use `blSway`/`blGust` with `ctx.uniforms.uTime` so gusts visibly travel across the landscape
(grass, palms, flags and cloth, sea spray, clouds all lean the same way). CPU side: `world.gustAt`.

**Shadows.** One sun shadow map (PCF) covering roughly ±70 m around the train (owned by `sky`;
`ctx.shared.sky.setShadowFocus(vec3)` exists). Set `castShadow` on things near the line that matter
(train, station, masts, palms near the track); `receiveShadow` on ground, platforms, train, interior.
Far objects: no shadow casting. Thin instanced grass: receive only.

**Transparency.** Avoid it. Use alpha-test (`alphaTest`/`alphaToCoverage`) for foliage cards, opaque
geometry where possible. Real glass may be transparent (`depthWrite: false`). The ocean renders with
`renderOrder = 2`.

**Depth.** Camera near/far is 0.06–0.3 / 14000. Avoid coplanar surfaces (use real offsets ≥ 1 cm near,
more far away, or `polygonOffset`).

## 6. Textures

No image files. Generate at load with `src/core/textures.js` (`tileableFbm`, `normalMapFromHeight`,
`dataTexture`, `canvasTexture`) or in shaders. Respect `quality.textureSize`. Keep generation fast
(total page load target < 6 s on a laptop, so each module should stay under ~400 ms of CPU; avoid
per-texel JS on textures above 1024²; prefer shader noise for large surfaces). Set `colorSpace` correctly
(sRGB for albedo/emissive, `NoColorSpace` for normal/roughness/data).

## 7. Performance budgets (hard limits, "high" tier, everything in view)

| module | draw calls | triangles |
|---|---|---|
| sky | 4 | 10k |
| terrain | 14 | 450k |
| ocean | 4 | 140k |
| track | 24 | 260k |
| station | 50 | 160k |
| train | 40 | 220k |
| interior | 36 | 160k |
| vegetation | 22 | 650k |
| props | 40 | 160k |

- Merge static geometry by material (`BufferGeometryUtils.mergeGeometries`), use `InstancedMesh` for
  repeats, share materials. Draw calls are what kills phones.
- Scale with `ctx.quality` (`tier`, `level` 0–3, `density`, `grassBlades`, `oceanSegments`,
  `terrainDetail`, `textureSize`, `shadows`, `reflections`, `interiorDetail`, `post`). The **low** tier
  (phones) should cost roughly a third of the high tier and must still look good.
- Expensive fragment shaders on full-screen surfaces (ocean, terrain, sky) must stay lean: bounded noise
  octaves, LOD by distance, no loops over lights.
- The shot tool prints `calls=` and `tris=` — check your numbers (`--modules yourmodule`).

## 8. Test harness — look at your work

```bash
node tools/shot.mjs --out shots/<module>/a.png --t 14 --cam drone
node tools/shot.mjs --out shots/<module>/b.png --t 30 --campos=-120,8,380 --look=-60,6,400 --fov 40
node tools/shot.mjs --out shots/<module>/c.png --t 5 --modules sky,terrain,<module> --base sky,terrain --q high --size 1280x720
node tools/shot.mjs --out shots/<module>/seq.png --seq 2,12,22,32,42,52 --cam seat      # several times in one launch
```

- `--t` ride time (still frame, deterministic) · `--cam` one of `cinematic, seat, cab, aisle, drone, beach, chase, station`
  · `--campos x,y,z --look x,y,z --fov deg` free camera (overrides `--cam`)
- `--modules a,b,c` load only these · `--skip a,b` · `--base a,b` load the **stable baseline copy**
  (`src/modules/baseline/`: sky, terrain, ocean, track, train, director, post) of modules you do not own —
  other modules are being rewritten in parallel by other people and may be half-written at any moment.
  A module that fails to load is skipped (the tool prints `FAILED MODULES`); errors from modules you do not
  own are not your problem.
- `--q low|medium|high|ultra` (default medium) · `--size WxH` (default 960x540) · `--nopost`
- `--live N` runs the real animated loop for N seconds (use it to catch per-frame errors in `update`).
  UI stays visible in this mode. Add `--start T` to begin the ride clock at T (e.g. `--live 6 --start 58` shows the
  arrival and the end card). `--ui` screenshots the title screen (no autostart).
- The tool prints page console errors/warnings (shader compile errors appear here) and draw-call/triangle counts.
- Rendering is software WebGL: a frame takes seconds. Keep shots ≤ 1280x720, run **one shot process at a
  time**, and write only into `shots/<module>/`.
- **View every screenshot with the Read tool and be your own harshest art critic.** Iterate until it
  would pass as a photograph at a glance. Check close-ups and distance views, both with the sun behind
  the camera and looking into the sun, at `--q low` and `--q high`, and with `--nopost`.
- Portrait check: `--size 540x960`.
- Before finishing: a full-scene sanity shot without `--modules/--base` must show no console errors
  originating from your files, and a `--live 4` run must be clean.
