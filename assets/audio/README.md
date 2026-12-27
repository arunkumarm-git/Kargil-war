# Audio Foley Samples (`assets/audio/`)

`src/core/audio.js` automatically loads matching clips here via Web Audio `AudioBuffer` (with slight pitch jitter on bursts) and falls back to the built-in synth if any file is removed.

Currently bundled with generated multi-layered `.wav` clips (`shot_insas.wav`, `shot_enemy.wav`, `impact_rock.wav`, `impact_wood.wav`, `impact_metal.wav`, `impact_dirt.wav`, `step_snow.wav`, `explosion.wav`, `reload.wav`).

To swap in real recorded CC0 clips (e.g., **Kenney *Impact Sounds*** from https://kenney.nl/assets/impact-sounds), place `.ogg` versions with the same basenames here — `audio.js` automatically prefers `.ogg` over `.wav`!
