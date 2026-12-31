# Sound files (`assets/audio/`)

The game doesn't load any file from this folder at the moment. Every sound is generated: most in `src/core/sound-bank.js`, while the page opens, and a few short tones in `_synth()` in `src/core/audio.js`. The wav files here are left over from earlier versions.

To use a recording in place of a generated sound, put the file here and add it to `RECORDINGS` at the top of `src/core/audio.js`, under the name of the sound:

```js
const RECORDINGS = { shotSlr: 'assets/audio/shot_slr.wav' };
```

Names of the sounds:

- **Weapons:** `shotInsas`, `shotSlr`, `shotSmg`, `rocketFire`, `dryFire`, `weaponSwap`, `shell`
- **Reloading, in order:** `magOut`, `magIn`, `boltBack`, `boltHome` (the player), `reload` (everyone else)
- **Rounds striking:** `impactRock`, `impactDirt`, `impactSnow`, `impactWood`, `impactMetal`, `ricochet`, `bulletWhiz`
- **Hit confirmation:** `hit`, `headshot`, `kill`
- **Grenades and shells:** `grenadePin`, `grenadeBounce`, `grenadeBoom`, `explosion`, `mortarWhistle`, `crateBreak`
- **Boots and movement:** `stepSnow`, `stepGravel`, `stepRock`, `stepWood`, `vault`, `ropeGrab`, `splash`, `bigSplash`
- **Helicopters:** `heliChop`, `heliCrash`
- **The player:** `hurt`, `heartbeat`, `pickup`, `shutter`
- **Interface and radio:** `uiClick`, `checkpoint`, `radioCall`

The wind and the mountain echo are also generated in `sound-bank.js`, but can't be replaced this way.
