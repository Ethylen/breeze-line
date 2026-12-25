# Routes — addendum to CONTRACT.md

Breeze Line now has two rides. `docs/CONTRACT.md` still holds for everything not said here.

| id | ride | water | `world.waterSide` |
|---|---|---|---|
| `coast` | Baie des Pins → Cap Soleil (the original) | sea on −X | −1 |
| `leman` | Lausanne → Genève along Lake Geneva | **lake on +X** (left of travel) | +1 |

## 1. How a route is chosen

`src/core/route.js` resolves the route once, at module evaluation: `?route=` → stored choice (`bl.route`) → `coast`.
The page is built for one route; switching stores the choice and **reloads** (`app.setRoute(id)`).
Everything in core is already route-resolved when a module's `create(ctx)` runs:

- `ctx.routeId` (`'coast' | 'leman'`), `ctx.route` (names, texts, stops, `theme` — see `route.js`), also `ctx.app.route`, `ctx.app.routes`.
- `ctx.world` = the selected world (`world.id`, `world.waterSide`). Definitions: `src/core/routes/coast.js`, `leman.js`.
- `CONFIG` (wind, ambient, fog differ on Léman; **the sun is the same**), `TRAIN.cameras.seat` / `TRAIN.seatSide`
  (window seat on the water side), `TRAIN.skin` (livery / interior descriptor).
- Tools: `node tools/shot.mjs --route leman …`, `node tools/map.mjs 2 leman` (→ `shots/map-leman.png`, −X at the top).

## 2. The golden rule: the coast route must not change

Every route branch defaults to today's code path. For the coast route the generated geometry, shader text, random
number sequences and textures must stay **identical** (do not insert `rng()` calls or reorder code on shared paths;
put Léman code in its own functions/files, with its own `makeRng` seeds). Check with a before/after shot of the
coast (`ffmpeg -i a.png -i b.png -lavfi psnr -f null -` must print `inf`, or very close for animated parts).
Reference frames of the untouched coast are in `shots/ref/coast_*.png`.

## 3. The Léman world (`src/core/routes/leman.js` — read it)

Travel is towards +Z, standing for south-west. **Lake on +X, vineyards / Jura on −X.** The sun is low over the Jura,
ahead-right of the train: the lake and the Alps are front-lit, the train's −X flank is sunlit. Trains run on the left:
ours uses the lake-side track, a **second main track runs parallel at `world.secondTrack.offset = −4.3 m`** over the whole
line (formation graded for both by `world.height`).

Along the line (z): Lausanne station (stop z = 20, rail 18 m above the lake, city around it, Ouchy castle and pier on
the shore, cathedral on its hill behind-right) → drop towards the lake, Morges (harbour, sailing boats; Vufflens castle
up in the vines on −X, z ≈ 455) → **viaduct over the mouth of the Aubonne (z = 600, both tracks, deck 8.5 m above the
water)** → vineyards of La Côte, wine village with its church on −X (z ≈ 766) → Nyon castle on its bluff between the
line and the lake (z ≈ 884) → woods of Coppet (z ≈ 1000–1130) → Geneva: the lake narrows (far bank `world.farShoreX(z)`),
the Jet d'Eau at (478, 1642), Saint-Pierre on the far bank, **Genève station (stop z = 1330, rail 11 m)**.
Ride distance ≈ 1320 m, top speed ≈ 131 km/h, same 60 s timetable.

New / changed world API on Léman (coast has `secondTrack: null, landmarks: [], towns: [], backdrop: null, chapters: []`):

```js
world.id, world.waterSide
world.shoreX(z)            // near waterline; THE LAKE IS WHERE x > shoreX(z)
world.farShoreX(z)         // far bank at Geneva (land again where x > farShoreX)
world.shoreDist(x, z)      // still > 0 on land, < 0 on water — prefer this to "x - shoreX(z)"
world.cover(x, z, out)     // { urban, vine, forest, meadow, quay, town, rowX, rowZ, rowSpacing, parcel }
world.classify(x, z, out)  // coast keys (dune = 0, beach = pebble strip) + urban, vine, forest, quay, town
world.waterShelter(x, z)   // 0..1 sheltered water (harbours, river mouth, the Rade)
world.sunLimit(x, z)       // highest allowed y for the top of anything at (x, z) so that the train standing at a
                           // station stays sunlit (Infinity elsewhere). Buildings and trees MUST respect it.
world.secondTrack          // { offset: -4.3, s0, s1 }
world.track.zMin / zMax, world.rideZ { z0, z1 }, world.stationSplitZ
world.stations[i]          // + buildingSide (-1 Lausanne, +1 Genève), tracks [x of every track], yard {x0,x1,z0,z1,y},
                           //   island (Lausanne: our +X platform is an island), style ('Lausanne' | 'Genève')
world.bridge, world.inlet  // exist on both routes (Léman: the Aubonne mouth; the pond is at lake level)
world.towns                // built-up ellipses { id, name, kind: city|town|village|hamlet, x, z, rx, rz }
world.landmarks            // [{ id, name, x, z, r, top, yaw, onWater? }] — built by props, avoided by the others
world.poi                  // cathedral, sauvabelin, ouchy{castle,pier}, steamer{x,z0,speed}, harbour, vufflens,
                           //   boatsOnLake[], village{church}, nyonCastle, cernGlobe, jet{height}, jetJetty, stPierre,
                           //   montBlancBridge, horloge, riverMouth, towns   (NO coast keys: lighthouse, pier, beachClub …)
world.backdrop             // far panorama: ranges (alps, prealps, saleve, jura) and peaks (Mont Blanc …) by bearing
world.chapters             // [{ name, z0, z1, km }] the real places each stretch stands for (RE Lausanne – Genève)
```

Lake level is y = 0; the lake bed is clamped at −22 like the sea.

## 4. Who does what on Léman

| module | Léman work |
|---|---|
| sky | environment map ground follows `waterSide`; cloud composition that leaves the Alps side readable |
| terrain | green ground (meadow, vineyard soil and row pattern, urban paving, pebble shore, quay), lake closed all round, **far panorama: Jura ridge, Savoy shore, Alps with Mont Blanc, Salève** (own material, reduced fog) |
| ocean | the lake: small wind waves, no surf, clear blue-green water, mirrored bake window |
| track | second main track, twin-track catenary on the −X side, double-track viaduct, CFF signals and boards |
| station | Lausanne and Genève: CFF city stations (styles in `route.theme.stations`), extra tracks, platform roofs |
| train | "Arc lémanique" livery (`TRAIN.skin.livery`), displays "Genève" |
| interior | CFF regional interior (`TRAIN.skin.interior`), hero seat on +X |
| vegetation | vineyards, broadleaf / poplar / fir, reeds, meadows, no palms; keep the lake view open from the +X seat |
| props | towns and villages, the landmarks, quays and harbour, boats, paddle steamer, Jet d'Eau |
| audio | lake lapping instead of surf, panning by `waterSide`, CFF-style chime |
| director | Léman shot list and camera placement (water on +X, second track on −X) |
| ui | destination picker (title + end card), per-route texts, loader |

Shared handles on `ctx.shared` keep their shape on both routes; publish empty lists rather than omitting keys
(`vegetation.palms: []`). New, optional, Léman: `vegetation.trees [{x,y,z,r,top}]`, `props.landmarks`, `station.cameras
[{pos,look,fov}]` (index = station; an unobstructed establishing viewpoint the director may use).

## 5. Style source

The Léman route takes its content from the *train-study* project (a pixel-art "study with me" train app): stops and
distances, landmarks, station styles, and the "Arc lémanique" skin — white body, red cab front and doors, dark window
band, blue concentric arcs under the windows, yellow first-class stripe, amber destination display. Colours are in
`route.theme`. Breeze Line stays photo-realistic: use those as content and hue references, not as a pixel-art style.
No real operator logos: the wordmark is "Arc lémanique"; a plain white cross on the red cab front is fine.
