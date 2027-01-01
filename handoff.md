# Handoff: Kargil War game

Last updated: 1 January 2027. To continue after `/clear`, say: "Read handoff.md and continue", then add what you found while playing.

## Where things stand
- **The story of all nine missions has been rewritten** (31 December and 1 January). `story-review.md` says what was wrong, what is new and what is real. Read "Story facts" below before changing a line.
- The look and feel of the whole game has been rebuilt: picture, light, ground, effects, gun handling, soldier movement, sound and interface. See "Look and feel" below.
- **The rebuilt game has never been run.** It passed syntax and type checks, a home-made shader checker (not a real shader compiler) and calculations. Effects, poses and the epilogue courtyard were looked at only as still pictures drawn outside the game. Nobody has heard the new sounds.
- Two extra missions are written and listed in Chapter Select between Chapters 4 and 5.
- **They have never been run either.** Only syntax, imports, some positions and the voice list were checked.
- **The story rewrite is not committed.** Commit `b894c55` holds the helicopters, the first version of the extra missions and the rebuilt look and feel. Everything after it is only in the working folder, on `main`. A git reset, checkout or stash would take it away.
- 22 of the 393 spoken lines still have a recorded voice. The rest use the browser's voice until they are recorded.

## Rules for whoever continues
- The user tests by hand. Do not run, playtest or screenshot the game. Syntax checks and calculations are fine. Say plainly that it was not run, and list what to look at.
- Commit or push only when asked.
- Do not run `scripts/generate-voices.py` without asking. It sends the dialogue to Microsoft's online voice service and, with no options, deletes and re-records every clip. `--speaker "name"` limits it to one speaker.
- In Chapter 1, keep the user's `RIVER` values: `current: 1.1`, `rapidsX: 38`.
- Major Sen, General Khanna and both extra missions are fictional, and their closing notes say so. Keep that.

## What was added
**Look and feel** (31 December; README.md lists the files by subject)
- Picture: every graphics setting goes through one chain, `post-fx.js`. `frame-governor.js` draws the scene smaller when the graphics chip is too slow for 60 frames a second.
- Light: one sun or moon, plus skylight worked out from the sky's own colours. Haze, water, weather and particles use the same colours (`AIR` in `sky.js`), so a preset in `atmosphere.js` changes them all.
- Ground: new CC0 scans of rock, scree and snow (`ground.js`, `scripts/build-terrain-textures.py`).
- Effects: `particles.js`, `flashes.js`, `decals.js`, `weather.js`.
- Gun handling: `camera-feel.js`, `player.js`. The camera is closer (4 m instead of 4.6 m), and raising the rifle takes 0.16 to 0.32 seconds. Damage, recoil, spread, fire rates and walking speeds are unchanged.
- Soldiers: reload in stages with a moving magazine, a proper throw, leaning into starts and stops. Arjun falls with his own body in slow motion when he dies.
- Sound: all generated in `sound-bank.js`, in the background, while the page opens.
- Interface: `hud.js`, `compass.js`, `settings.js`, `game.css`. The menu is a list of chapters with a details panel. Graphics, sound and full screen are now on the pause screen, and the frame rate shows only with `F3`.
- Input: raw mouse is on by default. Losing the pointer pauses the game, except in cutscenes and the epilogue.
- Chapter 2: the enemy gunship is gone. A machine gun and a mortar hold up the convoy instead (`strongpoint.js`, `launcher.js`).
- Epilogue: the courtyard is rebuilt. The cutscene, notebook and memorial have new texts.

**Helicopters:** Cheetah, Chetak, Mi-17 and Mi-26 in the cutscenes of Chapters 1, 2, 3, 4 and 6 (`src/core/aircraft.js`, `src/features/air-support.js`).

**Extra 1, The Borrowed Uniform** (`src/chapters/extra1-borrowed-uniform.js`, bunker in `extra1-depot.js`)
- Phases: intro → stalk → gate → yard → inside → armed → escape → ending.
- Password: Chinar, overheard when the gate guard calls the sentry. The red telephone wire marks the right tunnel (east); the sign on it, GENERATOR, is meant to mislead.
- He wears the enemy coat only in the phases gate and yard, and fights in his own uniform.
- Three papers, two charges, 50-second fuse, slow-motion blast that throws him down.

**Extra 2, The General's Cap** (`src/chapters/extra2-generals-cap.js`)
- Phases: intro → shelter → gun → (council scene) → decoy → jeep cutscene → gully → stand → ending.
- The plan stolen in Extra 1 is the attack in this mission. The general's car rolls down the road with the brake off, his cap and coat on the seat, while he leaves as a porter (outfit `asPorter`).

**Shared features** (`src/features/`): `disguise.js`, `mission-timer.js`, `heavy-gun.js`, `vip-escort.js`, `big-blast.js`.

**Changes to existing files**
- `cutscene.js`, `chapter-manager.js`: a shot can have `slow: 0.25` for slow motion.
- `hud.js`, `registry.js`: an entry with `extra: true` never locks the chapter after it.
- `player.js`: `rebuildMesh(outfit)` changes the player's clothes.
- `soldier-rig.js`: outfits `major`, `general`, `asPorter`, `porter`, `sepoy`, `disguise`; poses `salute`, `write`, `climb` and others.
- `wave-defense.js`: `heldLabel` and `perimeterHint` options.
- `voice.js`, `generate-voices.py`, `game.css`, `README.md`: new speakers, lines, panels and notes.

## Test list
Look and feel first, because everything else depends on it:
- [ ] The page opens with no red errors in the browser console (F12), and the scene behind the menu fades in
- [ ] `F3`: frame rate at Low, Medium and High. Chapter 5's storm is the heaviest scene
- [ ] Chapter 1: walk, stop, aim, fire, reload, throw, lie down, lean around cover
- [ ] `Esc` in full screen, then Alt+Tab: the game pauses, and a click takes the pointer again
- [ ] Die once: the slow-motion fall, then the restart from the checkpoint
- [ ] Chapter 2: the convoy under fire, the machine gun and mortar, and a restart during that fight
- [ ] Chapter 3: night vision with a flare in the sky, and dawn at the end
- [ ] Chapter 5: enemies can still be made out in the storm
- [ ] Listen to each gun, the echo, the wind, the kill sound and the heartbeat
- [ ] Interface: nothing overlaps, and the text is easy to read at your screen size
- [ ] Epilogue: the courtyard, the plate of sweets, the notebook and the memorial

Then the extra missions and helicopters:
- [ ] Both missions load, with no red errors in the browser console (F12)
- [ ] Cutscene cameras: nobody blocks the view, floats or sinks
- [ ] Extra 1: sentry takedown, gate password, yard disguise, all three tunnels, both charges, escape, blast ending
- [ ] Extra 1: enough time on the countdown
- [ ] Extra 2: the general keeps up, and his health does not drop too fast
- [ ] Extra 2: heavy gun hands, aim, overheating, and hitting men behind the near boulders
- [ ] Extra 2: `Y` Bofors calls land where you aim
- [ ] Extra 2: the wave difficulty
- [ ] Extra 2: cap, sacks and car; the car rolling downhill, the explosion, the cap on the road
- [ ] Extra 2: both gully fights, the landing ground, the Cheetah ending
- [ ] Die once in each part of both missions: the restart is right
- [ ] Skip each cutscene (Space or E; hold Enter in the scenes with choices): play continues properly
- [ ] Helicopter scenes in Chapters 1, 2, 3, 4 and 6
- [ ] Chapter 5 still unlocks after Chapter 4 without playing the extras

Then the new story:
- [ ] Every cutscene: the speaker is in the picture, and the map or notebook page does not cover them
- [ ] Chapter 3: dark, but light enough to find the way
- [ ] Chapters 4, 5 and 6: the others come up the ropes properly
- [ ] Chapter 6: the difficulty of the three attacks, the box of belts, the rope, the two bunkers, the last scene with Thapa
- [ ] Epilogue: five short scenes, then two names to write
- [ ] Menu and loading screen: the history note fits on the screen

## Story facts
- Squad: Lt. Sameer Rao (new officer), Havildar Thapa (Arjun calls him "ustad"), Naik Joseph (medic, Alappuzha), Imran (radio, Malerkotla), Sepoy Arjun Singh (near Kharar; grandfather from Lahore). From Chapter 4 also Naik Negi (Uttarkashi) and Sepoy Rawat (Pauri).
- They never win a peak alone: the real battalion does, and is named.
- Joseph is wounded on 13 June and lives. Rao is hit in the leg on 20 June, stays at the base in both extras and climbs again on 3 July. Negi and Imran are killed on 4 July, Rawat and Thapa on 7 July.
- The wedding is on 21 July. The bus from Dras is on the 18th. Arjun visits Imran's and Thapa's families first and is home on the 26th.
- Lines that come back: "Never be alone up here", "Press first, then tie", the ten rupees Thapa owes Imran, Negi's rope, counting the men.
- Real people may be named, but are never given invented words.

## Where to change the balance
| What | Where |
|---|---|
| Extra 1 countdown and fuse | `TIME`, `FUSE` in `extra1-borrowed-uniform.js` |
| Extra 2 time limits | `DECOY_TIME`, `STAND_TIME` in `extra2-generals-cap.js` |
| Extra 2 waves | `_configureWaves` |
| Extra 2 enemy shells | `_shell` |
| Extra 2 gully and landing ground enemies | `_updateGully`, `_updateStand` |
| Number of Bofors calls | `this.bofors` in `init` |
| Heavy gun damage and heat | constants at the top of `heavy-gun.js` |
| General's health loss | `DANGER` and `update` in `vip-escort.js` |

## Where to change the look and feel
| What | Where |
|---|---|
| Sun position, colours, haze and brightness for each time of day | `ATMOSPHERE_PRESETS` in `atmosphere.js` |
| Haze in one chapter | `fogDensityOverride` in the chapter file |
| Size of the picture for Low, Medium and High | `TIERS` in `engine.js` |
| Time to aim, muzzle flash, recoil, damage | `weapons.js` |
| How hard the camera kicks and shakes | `camera-feel.js` |
| Camera distance and side | `camDist` and `updateCamera` in `player.js` |
| Use a recording for a sound | `RECORDINGS` in `audio.js` (names are in `assets/audio/README.md`) |
| Colours and type of the interface | `:root` at the top of `game.css` |

## Things that are easy to break
- A chapter's `init` must give the player the full map bounds, because route finding is built from them straight afterwards. Narrow them later, in `_setPhase`.
- `_setPhase` sets everything a phase needs, so a restart matches normal play. Add new state there, and to `getCheckpointData` and `restoreCheckpointData`.
- Save a checkpoint before marking a group of enemies as spawned, or they will not come back after a restart.
- Ending a cutscene sets `player.canShoot = true`.
- Every new spoken line goes in `LINES` in `generate-voices.py`. A new speaker also goes in `VOICE_CAST` there and in `SPEAKER_PROFILES` in `voice.js`.
- The number of lights is built into every shader. Adding or removing one during play makes them all compile again, and the game freezes meanwhile. For a short light use `flash` or `hold` in `flashes.js`.
- A material with its own `onBeforeCompile` must call `bindLight(shader)` from `ground.js` first, or it gets the wrong haze and shadows.
- Anything kept from one chapter to the next needs `userData.shared = true`, or `disposeObject` throws it away with the chapter.
- Text and bars that change every frame go through `writer` in `dom.js`. Sizes in `game.css` are in rem, which follows the height of the window.
- Ground markings lie on slopes: use `KargilGraphics.drapeMarker`, not a flat ring.
- `scripts/visual-check.mjs` reads `modelsReady`, `activeMeta`, `cutscene`, `player.damage` and `engine.render` from the running game, so keep those names.

## Next steps
1. Play through the test list and note what is wrong.
2. Fix those problems.
3. Commit, when the user asks. The story rewrite is the part that is not saved in git yet.
4. Record the new voices, when the user agrees.
5. Delete the files the game no longer loads (listed in README.md), when the user agrees.
