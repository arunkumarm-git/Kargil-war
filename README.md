# Kargil game asset pack

## Start
Run `python -m http.server` in this folder, then open:
- http://localhost:8000/game.html (playable Kargil War game — Shared Base & Chapter Select)
- http://localhost:8000 (asset showcase)
- http://localhost:8000/scene.html (mountain visual scene demo)

## Folders
- `assets/textures/` CC0 Poly Haven 1K PBR maps (`rocky_terrain_02`, `snow_02`, `gravel`)
- `assets/hdri/` CC0 Poly Haven sunset HDRI (`qwantani_sunset_1k.hdr`)
- `models/` GLB files by category (`manifest.json` active)
- `src/` asset and graphics code (`kargil-assets.js`, `kargil-graphics.js`)
- `src/core/` shared game engine, physics (`cannon-es`), ballistics, tactical AI, cutscenes, characters, input, player, audio, atmosphere, checkpoints, HUD, chapter lifecycle
- `src/features/` opt-in per-chapter mechanics (`spotting.js` binoculars)
- `src/chapters/` isolated chapter registry & modules (`ch00-sandbox.js`, `ch01-shepherds-warning.js` playable)
- `styles/` HUD, AI tag, cutscene, binoculars, and chapter-select UI styles

## Controls
`WASD` Move · `Shift` Sprint / Steady Aim · `C` Crouch · `Space` Jump / Vault Low Cover · `LMB` Fire · `RMB / V` Aim · `G` Cook & Throw Frag Grenade · `B` Binoculars (Ch 1) · `R` Reload · `Q` Cycle Graphics (`Low`/`Med`/`High`) · `M` Mute Audio · `Esc` Pause

## Assets & Licenses
- Terrain PBR maps & HDRI: **Poly Haven** (CC0 1.0 Public Domain, no attribution required): `rocky_terrain_02`, `snow_02`, `gravel`, `qwantani_sunset`.
- Physics runtime: `cannon-es@0.20.0` (MIT, loaded via jsDelivr ESM importmap).

## Audit: what is in the pack
All models are low-poly placeholders built from simple shapes. None meets a realistic-art target.

| Asset | Missing | Replace with (search terms) |
|---|---|---|
| Soldiers | human anatomy, faces, skeleton, textures. Walk only swings the legs | rigged soldier, checked against 1999 Indian Army photos |
| Rifle | accurate shape and textures | INSAS rifle, L1A1 SLR |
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
Realistic rigged characters, texture maps for models, LOD, texture compression, and visual testing.
