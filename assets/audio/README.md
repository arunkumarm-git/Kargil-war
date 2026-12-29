# Sound files (`assets/audio/`)

`src/core/audio.js` loads the files listed in `_probeSamples` here, and falls back to a built-in synth for any that are missing. In use: `impact_rock.wav`, `impact_wood.wav`, `impact_metal.wav`, `impact_dirt.wav`, `explosion.wav`, `reload.wav`.

Gunshots, footsteps and the mountain echo are generated in `src/core/sound-bank.js`, so `shot_insas.wav`, `shot_enemy.wav` and `step_snow.wav` are no longer used.

To use a recording instead of a generated sound, add it to the list in `_probeSamples` under the sound's name, e.g. `shotSlr: ['assets/audio/shot_slr.wav']`. Names: `shotInsas`, `shotSlr`, `shotSmg`, `stepSnow`, `stepGravel`, `stepRock`, `stepWood`.
