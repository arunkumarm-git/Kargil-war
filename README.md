# Kargil game asset pack

## Start
Run `python -m http.server` in this folder, then open:
- http://localhost:8000/ (playable Kargil War game — Chapter Select; `game.html` redirects here)
- http://localhost:8000/scene.html (mountain visual scene demo)

## Folders
- `assets/textures/` ground textures, two images per layer: `Diffuse_2k.ktx2` and `nor_gl_2k.ktx2`, with 1K `.webp` copies for browsers that can't read those. `rock`, `gravel` and `snow` are Poly Haven scans, graded by `scripts/build-terrain-textures.py`; `asphalt` is converted from the pack's earlier maps
- `assets/audio/` nothing here is loaded at the moment, because every sound is generated; its README explains how to use a recording instead
- `models/` GLB files by category (`manifest.json` active)
- `src/` asset and graphics code (`kargil-assets.js`, `kargil-graphics.js`)
- `src/core/` shared game engine
  - Picture: `engine.js`, `post-fx.js` (occlusion, bloom, sun shafts, film curve, colour grade), `frame-governor.js` (picks the size the scene is drawn at, to hold 60 frames a second)
  - Land and light: `atmosphere.js` (a preset for each time of day), `sky.js` (sky, haze, skylight), `sunlight.js` (shadows), `ground.js` (rock, scree, snow, tarmac), `weather.js`
  - Effects: `particles.js`, `flashes.js` (light from shots and blasts), `decals.js` (boot prints, bullet holes, craters), `camera-feel.js` (recoil and shake)
  - Soldiers and combat: `player.js`, `soldier-rig.js`, `ragdoll.js`, `weapons.js`, `weapon-models.js`, `ballistics.js`, `combat.js`, `senses.js` (what a guard sees and hears), `squad-ai.js`, `nav.js` (route finding), `physics.js` (`cannon-es`)
  - Built props (`scenery-props.js`) and Indian helicopters (`aircraft.js`)
  - Sound: `sound-bank.js` (generates the sounds), `audio.js`, `voice.js` (plays the recorded lines in `assets/voice/`, made by `scripts/generate-voices-google.py`)
  - Interface: `hud.js`, `compass.js`, `settings.js`, `screen-art.js`
  - Flow: `chapter-manager.js`, `cutscene.js`, `checkpoints.js` (also the saved games), `input.js`, `heart.js` (heartbeat and trembling)
- `src/features/` opt-in per-chapter mechanics (`strongpoint.js` a machine gun in a bunker, `launcher.js` a mortar or rocket launcher, `far-battle.js` the real battalion's fight in the distance, `parachute-flare.js`, `notebook-card.js` a page of Thapa's notebook beside a cutscene; `spotting.js` binoculars, `interactive-scene.js` interactive movies: exploring, timed choices, quick-time events; `river-rescue.js` saving a drowning man from a river; `air-support.js` Cheetah, Chetak, Mi-17 and Mi-26 flights in cutscenes; `disguise.js` walking past enemies in their uniform; `mission-timer.js` countdowns; `heavy-gun.js` a machine gun to man; `vip-escort.js` keeping someone alive; `big-blast.js` cinematic explosions)
- `src/chapters/` isolated chapter registry & modules (`ch01-shepherds-warning.js` through `epilogue-memorial.js`; `ch01-sheepfold.js` is Chapter 1's interactive movie). `extra1-borrowed-uniform.js` (its bunker is in `extra1-depot.js`) and `extra2-generals-cap.js` are extra missions between Chapters 4 and 5; an entry marked `extra: true` in `registry.js` never locks the chapter after it
- `story-review.md` what was wrong in the old story, what is real and what is invented, with sources
- `styles/` HUD, AI tag, cutscene, binoculars, and chapter-select UI styles

The game no longer loads these older files: `assets/hdri/`, the `.jpg` and `armh_2k.ktx2` files in `assets/textures/`, the `.wav` files in `assets/audio/`, `src/core/sun-rays-pass.js`, and `src/features/helicopter.js` (the old enemy gunship of Chapter 2).

## Controls
`WASD` Move · `Shift` Sprint / Steady Aim · `C` Crouch · `Space` Jump / Vault Low Cover · `LMB` Fire · `RMB / Tab` Aim · `Aim + Q / E` Lean Left / Right · `J / Middle Mouse` Swap Shoulder · `G` Cook & Throw Frag Grenade · `V / X / N` Squad Follow / Hold / Flank (Ch 4–6) · `WASD` / `Shift` Swim, `Space` Keep Thapa's Head Up (Ch 1 river) · `B` Binoculars (Ch 1) · `Hold E` Search, set charges, prepare the car (extra missions) · `E` Man / Leave the Heavy Machine Gun, `Y` Call the Bofors (Extra 2) · `R` Reload · `Q` Cycle Graphics (`Low`/`Med`/`High`) · `M` Mute Audio · `F` Full Screen · `F3` Frame Rate · `Esc` Pause

The pause screen shows the controls too. In Chrome and Edge, `Esc` pauses without leaving full screen; hold it to leave.

Mouse and aiming sensitivity, raw mouse input, invert look, field of view, camera shake, volumes and 3D sound are under **Settings** in the main menu and the pause screen. Raw mouse input is on by default and ignores the pointer acceleration of Windows.

**3D sound for headphones** is on by default: steps and shots can be told apart in front, behind, above and below. It needs headphones. Turn it off for loudspeakers.

## Saved games
The game saves by itself at every checkpoint ("Progress saved", top right). In the menu, **Continue** goes on from the last checkpoint of a chapter, and **Start from the beginning** plays it anew; the old save is then replaced at the next checkpoint. There is one save for each chapter, and it goes away when the chapter is finished.

Saves, finished chapters and settings are kept in this browser, for the address the game is opened at. Another browser, a private window or cleared site data starts from nothing.

## Graphics settings
| Setting | Largest size of the 3D scene | What it draws |
|---|---|---|
| Low | 0.8 million pixels | The same light, haze and colours as the others; only mountains cast shadows; no clouds or reflections; fewer plants and stones |
| Medium | 1.35 million pixels | Adds shadows of people and objects, clouds, reflections, and more plants and stones |
| High | 2.4 million pixels | Adds shading in corners, sun shafts, blurred backgrounds in cutscenes, finer shadows and more detailed land |

Land, plants and stones change the next time a chapter starts; the rest changes at once. When the graphics chip can't keep up, the 3D scene is drawn smaller for a while. Text and menus stay sharp.

## Visual & performance check
`node scripts/visual-check.mjs` (Node 22+, Chrome or Edge) plays into every chapter headlessly, saves a screenshot of each and prints frame time, draw calls and any script errors. Results go to `.cache/visual-check/`, with the previous run's numbers shown for comparison. Limit it with e.g. `node scripts/visual-check.mjs ch02 ch06`.

## Soldiers
All soldiers share `models/characters/soldier.glb` (body, gear pieces, three detail levels, 23 bones, clips) and one colour atlas per force. `src/core/soldier-rig.js` picks each character's outfit, drives the legs from real ground speed and places the hands on the rifle; `src/core/ragdoll.js` drops the same body on death; `src/core/weapon-models.js` builds the guns.

To change the uniform, camouflage or gear, edit `scripts/build-soldier.py` and run it (about 1 minute; needs numpy, scipy, Pillow, Node, and the two Quaternius source packs, which are not in git). `--no-textures` rebuilds only the geometry; `--uniforms` repaints only the uniforms and camouflaged gear (colours are in `VARIANTS`).

## Assets & Licenses
- Soldier body and animations: **Quaternius** Universal Base Characters and Universal Animation Library (CC0 1.0).
- Terrain scans: **Poly Haven** (CC0 1.0 Public Domain, no attribution required): `rock_face_03`, `rocky_trail`, `snow_02`. The older files listed above as no longer loaded are also from there (`rocky_terrain_02`, `snow_02`, `gravel`, `qwantani_sunset`).
- Physics runtime: `cannon-es@0.20.0` (MIT, loaded via jsDelivr ESM importmap).

## Audit: what is in the pack
Apart from the soldiers and weapons, which are stylised, these are low-poly placeholders built from simple shapes.

| Asset | Missing | Replace with (search terms) |
|---|---|---|
| Truck | accurate body, interior | Indian Army Shaktiman or Ashok Leyland Stallion truck |
| Artillery | nearly all detail | Bofors FH-77B howitzer |
| Bunker, sandbags, tent | texture, normal maps, damage | military sandbag bunker, army tent |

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
Photo textures for vehicles and structures (code draws theirs), and photorealistic characters.
