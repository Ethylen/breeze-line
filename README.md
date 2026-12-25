# Breeze Line

A one-minute train ride at golden hour, rendered in real time with three.js (r188, WebGL2).
There are two rides, chosen on the title screen (and again on the end card):

| ride | `?route=` | what you see |
|---|---|---|
| **The coast**: *Baie des Pins* → *Cap Soleil* | `coast` (default) | A red electric unit leaves a small seaside station, runs along the beach, crosses a tidal inlet on a masonry viaduct, passes the lighthouse headland and stops sixty seconds later. |
| **Lac Léman**: *Lausanne* → *Genève* | `leman` | An "Arc lémanique" regional train leaves Lausanne, drops to the lake at Morges, crosses the Aubonne viaduct, runs through the vineyards of La Côte past Nyon castle, and arrives in Geneva with the Jet d'Eau across the Rade. The lake and the Alps are on the left, the Jura and the low sun on the right. The 57 km of the real line are condensed into the same sixty seconds; a small caption names the place the train is passing (*Morges · km 11,5*). |

The page is built for one ride at a time. Choosing the other destination stores the choice
(`localStorage` key `bl.route`) and reloads; `?route=leman` or `?route=coast` in the address
wins over the stored choice. The Léman ride takes its stops, landmarks, station styles and train
livery from the *train-study* project.

Everything is procedural: geometry, textures, clouds, ocean, vegetation, the train and its
interior, and the sound. There are no model, image or audio files, and no build step.

Music during the ride is the Lofi Girl live radio, in YouTube's own embedded player (visible, as YouTube
requires; nothing is loaded from YouTube before *Begin the ride*). If YouTube cannot be reached, or with the
radio switched off in the settings, the built-in generative music plays instead. The video is set in
`CONFIG.music` (`src/core/config.js`): live streams sometimes get a new id.

## Run

```
npm install          # only needed for the local tools (three is loaded from a CDN in the page)
node tools/serve.mjs # http://127.0.0.1:8080/
```

The settings panel has separate volume sliders for the sounds and the music.

Controls: pick a destination, **Begin the ride**, then pick a camera (cinematic edit, window seat,
driver, drone, beach side / lake side, chase, aisle, aerial, station), drag to look around, Space to pause. Quality
(low / medium / high / ultra) is in the settings panel; phones start on low or medium.

## Layout

- `index.html`, `css/style.css` - page shell and interface styles
- `src/main.js` - renderer, quality tiers, frame loop, module loading
- `src/core/` - shared world definition: route selection (`route.js`, `routes/coast.js`,
  `routes/leman.js`), track and terrain functions, ride timetable, train dimensions, sky model,
  shared GLSL, atmosphere
- `src/ui/` - what runs before the modules: `route-boot.js` (names the ride on the loading screen
  before the first paint), `loader.js`, `texts.js` (the words that change with the ride)
- `src/modules/` - one module per part of the scene (sky, terrain, ocean, track, station, train,
  interior, vegetation, props, post, audio, director, ui), each with its helpers in a folder
- `docs/CONTRACT.md` - conventions every module follows (units, axes, budgets, shared APIs);
  `docs/ROUTES.md` - what differs on the second ride
- `tools/` - static server, headless screenshot harness (`shot.mjs --route leman ...`), top-down
  map (`map.mjs 2 leman`), UI click test (`uitest.mjs --route leman`: loading screen, destination
  picker, cameras, place captions, end card, switching ride)

Useful debug parameters: `?route=coast|leman`, `?q=low|medium|high|ultra`, `?autostart`, `?start=27`, `?cam=seat`,
`?t=30` (freeze at a ride time), `?modules=sky,train`, `?skip=audio`, `?nopost`, `?hud`.
