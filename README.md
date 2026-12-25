# Breeze Line

A one-minute coastal train ride at sunset, rendered in real time with three.js (r188, WebGL2).
A red electric unit leaves *Baie des Pins*, runs along the beach, crosses a tidal inlet on a
masonry viaduct, passes the lighthouse headland and stops at *Cap Soleil* sixty seconds later.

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

Controls: **Begin the ride**, then pick a camera (cinematic edit, window seat, driver, drone,
beach side, chase, aisle, aerial, station), drag to look around, Space to pause. Quality
(low / medium / high / ultra) is in the settings panel; phones start on low or medium.

## Layout

- `index.html`, `css/style.css` - page shell and interface styles
- `src/main.js` - renderer, quality tiers, frame loop, module loading
- `src/core/` - shared world definition: track and terrain functions, ride timetable, train
  dimensions, sky model, shared GLSL, atmosphere
- `src/modules/` - one module per part of the scene (sky, terrain, ocean, track, station, train,
  interior, vegetation, props, post, audio, director, ui), each with its helpers in a folder
- `docs/CONTRACT.md` - conventions every module follows (units, axes, budgets, shared APIs)
- `tools/` - static server, headless screenshot harness (`shot.mjs`), top-down map, UI click test

Useful debug parameters: `?q=low|medium|high|ultra`, `?autostart`, `?start=27`, `?cam=seat`,
`?t=30` (freeze at a ride time), `?modules=sky,train`, `?skip=audio`, `?nopost`, `?hud`.
