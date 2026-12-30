# Kargil game asset pack

## Start
Run `python -m http.server` in this folder, then open:
- http://localhost:8000/ (playable Kargil War game — Chapter Select; `game.html` redirects here)
- http://localhost:8000/scene.html (mountain visual scene demo)

## Folders
- `assets/textures/` CC0 Poly Haven 1K PBR maps (`rocky_terrain_02`, `snow_02`, `gravel`)
- `assets/hdri/` CC0 Poly Haven sunset HDRI (`qwantani_sunset_1k.hdr`)
- `models/` GLB files by category (`manifest.json` active)
- `src/` asset and graphics code (`kargil-assets.js`, `kargil-graphics.js`)
- `src/core/` shared game engine, sky and lighting presets, sun rays (`sun-rays-pass.js`), built props (`scenery-props.js`), generated sounds (`sound-bank.js`), route finding (`nav.js`), physics (`cannon-es`), ballistics, tactical AI, cutscenes, characters, input, player, audio, atmosphere, checkpoints, HUD, chapter lifecycle
- `src/features/` opt-in per-chapter mechanics (`spotting.js` binoculars, `interactive-scene.js` interactive movies: exploring, timed choices, quick-time events; `river-rescue.js` saving a drowning man from a river)
- `src/chapters/` isolated chapter registry & modules (`ch01-shepherds-warning.js` through `epilogue-memorial.js`; `ch01-sheepfold.js` is Chapter 1's interactive movie)
- `styles/` HUD, AI tag, cutscene, binoculars, and chapter-select UI styles

## Controls
`WASD` Move · `Shift` Sprint / Steady Aim · `C` Crouch · `Space` Jump / Vault Low Cover · `LMB` Fire · `RMB / Tab` Aim · `Aim + Q / E` Lean Left / Right · `J / Middle Mouse` Swap Shoulder · `G` Cook & Throw Frag Grenade · `V / X / N` Squad Follow / Hold / Flank (Ch 4–6) · `WASD` / `Shift` Swim, `Space` Keep Thapa's Head Up (Ch 1 river) · `B` Binoculars (Ch 1) · `R` Reload · `Q` Cycle Graphics (`Low`/`Med`/`High`) · `M` Mute Audio · `Esc` Pause

Mouse sensitivity, invert look and volumes are under **Settings** in the main menu and the pause screen.

## Visual & performance check
`node scripts/visual-check.mjs` (Node 22+, Chrome or Edge) plays into every chapter headlessly, saves a screenshot of each and prints frame time, draw calls and any script errors. Results go to `.cache/visual-check/`, with the previous run's numbers shown for comparison. Limit it with e.g. `node scripts/visual-check.mjs ch02 ch06`.

## Soldiers
All soldiers share `models/characters/soldier.glb` (body, gear pieces, three detail levels, 23 bones, clips) and one colour atlas per force. `src/core/soldier-rig.js` picks each character's outfit, drives the legs from real ground speed and places the hands on the rifle; `src/core/ragdoll.js` drops the same body on death; `src/core/weapon-models.js` builds the guns.

To change the uniform, camouflage or gear, edit `scripts/build-soldier.py` and run it (about 1 minute; needs numpy, scipy, Pillow, Node, and the two Quaternius source packs, which are not in git). `--no-textures` rebuilds only the geometry; `--uniforms` repaints only the uniforms and camouflaged gear (colours are in `VARIANTS`).

## Assets & Licenses
- Soldier body and animations: **Quaternius** Universal Base Characters and Universal Animation Library (CC0 1.0).
- Terrain PBR maps & HDRI: **Poly Haven** (CC0 1.0 Public Domain, no attribution required): `rocky_terrain_02`, `snow_02`, `gravel`, `qwantani_sunset`.
- Physics runtime: `cannon-es@0.20.0` (MIT, loaded via jsDelivr ESM importmap).

## Audit: what is in the pack
Apart from the soldiers and weapons, which are stylised, these are low-poly placeholders built from simple shapes.

| Asset | Missing | Replace with (search terms) |
|---|---|---|
| Truck | accurate body, interior | Indian Army Shaktiman or Ashok Leyland Stallion truck |
| Artillery | nearly all detail | Bofors FH-77B howitzer |
| Bunker, sandbags, tent | texture, normal maps, damage | military sandbag bunker, army tent |
| Rocks, ground | photo textures, normal and AO maps | rock, gravel, snow, soil |

## Free sources (check the licence of every file)
- Poly Haven and ambientCG: CC0 textures and models, good for rock and ground.
- Sketchfab: filter by Downloadable. Many models need credit, and some bar commercial use.
- Mixamo: free auto-rigging and animations with an Adobe ID. Do not redistribute its raw files.

## Swapping in a better model
1. Download it as GLB (or convert FBX in Blender).
2. Drag it onto the showcase. Check scale (a soldier is about 1.7 to 1.8 m), triangle count and animations.
3. Save it over the file with the same name in `models/`.
4. In the game, load it with `GLTFLoader`. `scene.html` still uses the code-built models until you do this.

## Not done
Texture maps for vehicles and structures, and photorealistic characters.
