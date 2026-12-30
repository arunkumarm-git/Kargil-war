"""Generate natural neural male voice-acting MP3 clips using edge-tts.

Creates assets/voice/*.mp3 and assets/voice/manifest.json so VoiceSystem plays
authentic, distinct male voices offline in the browser without robotic Web Speech API.
Run: python scripts/generate-voices.py
"""
import argparse
import asyncio
import hashlib
import json
import os
import re
from pathlib import Path
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "voice"

# Distinct confirmed-working Microsoft Neural MALE voices per character.
# (Note: en-IN-PrabhatNeural and hi-IN-MadhurNeural currently return NoAudioReceived on the free endpoint.)
VOICE_CAST = {
    "local shepherd": {
        "voice": "en-ZA-LukeNeural",
        "rate": "-3%",
        "pitch": "+0Hz",
        "fallback_voice": "en-CA-LiamNeural",
    },
    "havildar thapa": {
        "voice": "en-US-BrianMultilingualNeural",
        "rate": "+0%",
        "pitch": "+0Hz",
        "fallback_voice": "en-US-BrianNeural",
    },
    "sepoy arjun singh": {
        "voice": "en-US-AndrewMultilingualNeural",
        "rate": "+2%",
        "pitch": "+0Hz",
        "fallback_voice": "en-US-AndrewNeural",
    },
    "lt. sameer rao": {
        "voice": "en-GB-OliverNeural",
        "rate": "+2%",
        "pitch": "-3Hz",
        "fallback_voice": "en-GB-OliverNeural",
    },
    "imran (radio)": {
        "voice": "en-US-GuyNeural",
        "rate": "+7%",
        "pitch": "+2Hz",
        "fallback_voice": "en-US-GuyNeural",
    },
    "battalion hq (radio)": {
        "voice": "en-US-SteffanNeural",
        "rate": "-2%",
        "pitch": "-6Hz",
        "fallback_voice": "en-US-SteffanNeural",
    },
    "naik joseph": {
        "voice": "en-AU-WilliamMultilingualNeural",
        "rate": "-2%",
        "pitch": "-4Hz",
        "fallback_voice": "en-AU-WilliamMultilingualNeural",
    },
    "convoy driver": {
        "voice": "en-IE-ConnorNeural",
        "rate": "+2%",
        "pitch": "-2Hz",
        "fallback_voice": "en-IE-ConnorNeural",
    },
    # Female voice ONLY for Arjun's sister Priya reading her note in the Epilogue
    "priya (note)": {
        "voice": "en-US-AriaNeural",
        "rate": "-6%",
        "pitch": "+0Hz",
        "fallback_voice": "en-US-JennyNeural",
    },
}

# Exact dialogue lines (speaker, text) across Ch 0, Ch 1, chapter-manager, and squad-ai.
LINES = [
    # Chapter 0 — Base Tactical Range
    ("Havildar Thapa", "They dig in, crouch, and flank now. Hold G to cook a frag grenade, Space to vault low sandbags."),
    ("Havildar Thapa", "Stop the Radio Caller before his flare finishes — or backup hits the ridge!"),
    ("Havildar Thapa", "Crate cover splinters under fire. Flank right or flush the bunker with G."),
    ("Havildar Thapa", "Sharp work, Arjun. Ready for the shepherd patrol."),

    # Chapter 1 — Act I & II: Shepherd's Warning & HQ Briefing
    ("Local Shepherd", "Sahib, listen! I went looking for my yak above the Jubbar stream — men are digging stone walls up in the snow."),
    ("Local Shepherd", "They had heavy rifles and wore no army mark I know. And there are NO footprints leading up from our side."),
    ("Battalion HQ (Radio)", "[STATIC] Copy your report. Expect 4 to 6 winter infiltrators. Send a light recon patrol to verify and log coordinates."),
    ("Lt. Sameer Rao", "Do NOT get pinned in a frontal fight. Check the radio map and kit crate, Arjun — then follow Thapa north."),
    ("Lt. Sameer Rao", "Stay low on the spur. Log all four bearings if you spot more than a camp."),

    # Chapter 1 — Act III: Ascent & Clues
    ("Havildar Thapa", "Pace your breathing up the switchbacks. Keep eyes on the snow."),
    ("Havildar Thapa", "Fresh snow-cleared boot prints coming down from the north crest — none climbed from our side."),
    ("Havildar Thapa", "Weathered tins and cut climbing stakes. They have been up here for weeks — not days."),
    ("Havildar Thapa", "Stay crouched behind the stone ledge! Scan the ridge across the gorge for smoke, radio masts, and glint."),

    # Chapter 1 — Act IV & V: Ambush, Smoke & Retreat
    ("Havildar Thapa", "We are spotted! Red flare up — break contact and sprint back down to the outpost!"),
    ("Imran (Radio)", "[STATIC] Coordinates logged — WAIT, that is a full platoon! Break contact NOW!"),
    ("Havildar Thapa", "Heavy plunging fire! Throw smoke with T NOW to break their sightline and run!"),
    ("Havildar Thapa", "Good smoke! They lost visual — MOVE, down to the bridge now!"),

    # Chapter 1 — Thapa Hit Movie Cutscene & Carry Rescue
    ("Havildar Thapa", "Bridge is covered — keep sprinting, Arjun! Go, go—"),
    ("Sepoy Arjun Singh", "THAPA!! Hold on, Havildar sahib — I am right here!"),
    ("Lt. Sameer Rao", "Get him on your shoulder, Arjun! We are laying covering fire from the gate — GO!"),
    ("Havildar Thapa", "Move, Arjun… drop smoke if they pin us! Get us behind those sandbags!"),

    # Chapter 1 — Ending Cutscene
    ("Sepoy Arjun Singh", "The whole ridge is dug in… They were waiting for us. That was no patrol of five or six men."),
    ("Havildar Thapa", "Those bunkers were not built in a day."),

    # Shared Tactical Callouts (chapter-manager.js & squad-ai.js)
    ("Havildar Thapa", "Radio man! Drop him before the flare brings reinforcements!"),
    ("Havildar Thapa", "Backup on the ridge! Use cover and grenades!"),
    ("Havildar Thapa", "Smoke out! Stay prone, Arjun — I have got your back!"),
    ("Havildar Thapa", "Radio caller on the ridge — suppress him before backup arrives!"),

    # Ch 1 Expansion — Mortar Warning, Field Bandage & Ch 2 Radio Hook
    ("Havildar Thapa", "INCOMING — GET DOWN!"),
    ("Sepoy Arjun Singh", "Hold still, Thapa — tying the dressing now!"),
    # Chapter 1 — sheepfold interactive movie
    ("Havildar Thapa", "Down! They are below us, behind the sheepfold wall!"),
    ("Havildar Thapa", "Off the trail! Into the old stone walls, Arjun, move!"),
    ("Sepoy Arjun Singh", "Three of them, dug in across our way home. We cannot go around."),
    ("Sepoy Arjun Singh", "That gully comes up beside the ruined hut. A man could reach us from there unseen."),
    ("Sepoy Arjun Singh", "Magazines, still dry. Somebody left in a hurry."),
    ("Havildar Thapa", "One man shoots, one man runs. Then we change over. Never both at once."),
    ("Havildar Thapa", "Cover me!"),
    ("Havildar Thapa", "Too close! Keep shooting!"),
    ("Sepoy Arjun Singh", "Stay down, sahib! I have him!"),
    ("Havildar Thapa", "I am in! My turn to shoot. Run, Arjun!"),
    ("Sepoy Arjun Singh", "That one was for me!"),
    ("Havildar Thapa", "Flat on the ground, Arjun! Wait for my shot!"),
    ("Sepoy Arjun Singh", "Go, sahib! I have them!"),
    ("Havildar Thapa", "One more run and we are on top of them!"),
    ("Sepoy Arjun Singh", "Thapa! The gully!"),
    ("Sepoy Arjun Singh", "Get… off…!"),
    ("Havildar Thapa", "ARJUN!"),
    ("Havildar Thapa", "No! I will hit Arjun!"),
    ("Havildar Thapa", "Breathe. Look at me. Are you cut?"),
    ("Havildar Thapa", "They have lost their nerve. The wall is empty. Down to the bridge, quickly!"),
    ("Havildar Thapa", "Good. Short bursts. When a man stands up, you make him sorry."),
    ("Havildar Thapa", "You are. But your hands are steadier than mine. I run, you shoot."),
    ("Havildar Thapa", "Then one burst kills us both. No. I run, and you keep me alive."),
    ("Havildar Thapa", "No answer? Then I decide. I run, you shoot."),
    ("Havildar Thapa", "Cover is only stone. You are my man. I will always come back."),
    ("Havildar Thapa", "There are no debts up here. One day you will carry me."),
    ("Havildar Thapa", "You are not fine. But you are standing, and that will do."),
    ("Havildar Thapa", "Say nothing, then. I shook too, my first time."),
    ("Sepoy Arjun Singh", "You came back for me, Havildar sahib. Now it is my turn."),
    # Chapter 1 — the bridge falls, river rescue
    ("Havildar Thapa", "Shells! Stay off the bridge, Arjun! Stay back—"),
    ("Havildar Thapa", "My arm… the bullet… I cannot swim! Arjun!"),
    ("Sepoy Arjun Singh", "Keep your head up, sahib! I am coming in!"),
    ("Sepoy Arjun Singh", "I have you! Stop fighting me and breathe!"),
    ("Sepoy Arjun Singh", "Breathe, sahib! Cough it up! You are on our side of the river now."),
    ("Havildar Thapa", "You jumped in under shellfire… for one old man who cannot swim."),
    ("Lt. Sameer Rao", "Battalion HQ, cancel routine patrol — Batalik is fortified! Alert the Dras convoy immediately!"),

    # Chapter 2 — The Road to Dras (May 1999)
    ("Battalion HQ (Radio)", "[STATIC] Supply convoy cleared for the Dras highway. Enemy guns on Tololing are bracketing the road. Deliver ammo and rations before nightfall."),
    ("Naik Joseph", "Stay close to the concrete culverts when those shells whistle, Arjun. I will set up triage behind the trucks if anyone drops."),
    ("Lt. Sameer Rao", "Keep pace with the convoy! Take out the spotters on the west rock wall before they walk shells onto our tires."),
    ("Havildar Thapa", "Highway is open! Stay off the center lane — stick near the retaining wall and jersey barriers!"),
    ("Havildar Thapa", "Spotter with a radio on the ledge — drop him before the barrage tightens!"),
    ("Havildar Thapa", "Get down! Inside the culvert NOW — under the concrete roof!"),
    ("Havildar Thapa", "Shell bracket clearing! Move up with the trucks!"),
    ("Imran (Radio)", "[STATIC] Lead truck took a near miss on the straight! Watch the smoke — engine is going up!"),
    ("Convoy Driver", "Axle is gone — I cannot move my leg! Help, someone!"),
    ("Naik Joseph", "Get smoke on the road, Arjun! Bandage his leg and bring him into Culvert Three — I am right here!"),
    ("Sepoy Arjun Singh", "Got you, brother — hold on! Smoke out, covering me!"),
    ("Naik Joseph", "Good pull, Arjun. Pressure is holding — I have him. Escort the remaining trucks into Dras!"),
    ("Lt. Sameer Rao", "Dras Transit Camp ahead! Get those trucks past the barrier gate!"),
    ("Imran (Radio)", "[STATIC] Convoy is inside Dras! Ammunition and rations unloaded — mailbag came through too, Arjun."),
    ("Sepoy Arjun Singh", "A letter… from Chandigarh. Priya tied it with red thread."),
    ("Sepoy Arjun Singh", "Everything is ready for the wedding. Come home soon, Arjun."),
    ("Havildar Thapa", "Keep it dry, lad. Look up there — Tololing is next."),

    # Chapter 2 Climax — Enemy Gunship Helicopter & Rocket Launcher
    ("Havildar Thapa", "Gunship inbound from the east gorge! Get under the culvert roof!"),
    ("Naik Joseph", "Arjun! Grab the rocket launcher from my crate — slot four! Bring that gunship down!"),
    ("Lt. Sameer Rao", "Rocket away — direct hit! Keep tracking it!"),
    ("Imran (Radio)", "[STATIC] Gunship is going down! Clear the east rail — move, move!"),
    ("Havildar Thapa", "Nice shot, Arjun! Sky is clear — get the trucks into Dras!"),

    # Chapter 2 — Neutralize the Enemy Howitzer Artillery Battery
    ("Havildar Thapa", "Look above Culvert Four! Those are the two howitzers shelling our highway! Silence them before we roll into Dras!"),
    ("Lt. Sameer Rao", "Blast both guns with the RL-1 launcher — or push up the rock ramp and blow them with charges!"),
    ("Imran (Radio)", "[STATIC] Both howitzers neutralized! No more shells on the highway — push into Dras Camp!"),

    # Chapter 3 — Tololing (June 1999, Night Stealth & 3-Bunker Assault)
    ("Battalion HQ (Radio)", "[STATIC] Daylight assaults on Tololing have failed. Move under midnight cloud cover, stay quiet, and take all three bunkers before dawn."),
    ("Lt. Sameer Rao", "Ammunition is tight tonight. Stay crouched or prone on the gravel, dodge the searchlights, and use silent takedowns on the sentries."),
    ("Naik Joseph", "I am right behind you, Arjun. Keep low and watch the braziers — light gives us away faster than footsteps."),
    ("Havildar Thapa", "Quiet now. Creep behind that lantern sentry and press E to drop him without a shot."),
    ("Havildar Thapa", "Searchlight down! Scavenge the crate and move on the next bunker."),
    ("Imran (Radio)", "[STATIC] Illumination flare up! They have seen the squad — go loud! Smoke and grenades!"),
    ("Havildar Thapa", "First bunker cleared! Push across the ridge to the east gun nest!"),
    ("Havildar Thapa", "Two down! Only the summit command bunker left — stay together!"),
    ("Lt. Sameer Rao", "Tololing crest is ours! Hold the top while Imran calls in the flag!"),
    ("Havildar Thapa", "SNIPER ON THE LAST LEDGE — JOSEPH, GET DOWN!"),
    ("Sepoy Arjun Singh", "JOSEPH!! Hold still — I have the dressing, stay with me!"),
    ("Naik Joseph", "My hands are shaking, Arjun… take my medic kit. You have to keep them alive on Point 5140."),
    ("Sepoy Arjun Singh", "I will bring you down first, Naik sahib. I promise."),
    ("Havildar Thapa", "Dawn is breaking over Dras. Get him on the litter — 5140 is next."),

    # Chapter 4 — Point 5140 (June 1999, Rope Climbing, Squad Orders, Medic Duty)
    ("Lt. Sameer Rao", "Tololing is ours, Havildar… but I have never led a peak assault without a senior officer beside me."),
    ("Havildar Thapa", "Trust your men, sahib. We climb the East rock face on ropes — hit them from the side they never watched."),
    ("Imran (Radio)", "[STATIC] Joseph is stable at Dras aid post. Arjun, you are carrying the medic kit now — press H if you take hits."),
    ("Havildar Thapa", "First rope anchor ahead! Latch on with E and climb straight up to the ledge."),
    ("Lt. Sameer Rao", "Second pitch takes us behind their guns. Ready the squad — issue orders when we crest."),
    ("Havildar Thapa", "We are behind them! Use V to follow, X to hold cover, and N to send us flanking!"),
    ("Lt. Sameer Rao", "I am hit — leg is pinned! Arjun, bring Joseph's kit!"),
    ("Sepoy Arjun Singh", "Got you, sahib! Holding pressure — you are getting up!"),
    ("Lt. Sameer Rao", "Thank you, Arjun… Take the final bunker together!"),
    ("Imran (Radio)", "[STATIC] Battalion HQ, this is Rao — Point 5140 is secured! Flag is going up at dawn!"),
    ("Havildar Thapa", "Well led, sahib. Joseph would be proud."),
    ("Lt. Sameer Rao", "Look north into the storm. Tiger Hill is waiting."),

    # Chapter 5 — Tiger Hill (Early July 1999, Blizzard, Cold Meter, Bofors Artillery, Imran's Silence)
    ("Lt. Sameer Rao", "A frontal assault on Tiger Hill would cost half the company. We take the sheer side in this storm."),
    ("Imran (Radio)", "[STATIC] Save a cup of chai for me at the top, Arjun — I am holding the relay down below!"),
    ("Havildar Thapa", "Keep moving between the fire braziers or the cold will take your hands before their rifles do."),
    ("Havildar Thapa", "Too dug-in to rush! Aim straight at that cliff nest and press Y for a Bofors salvo!"),
    ("Imran (Radio)", "[STATIC] Fire mission received — Bofors battery firing! Splash in three!"),
    ("Lt. Sameer Rao", "Direct strike on the ridge! Push up Pitch Two while they are stunned!"),
    ("Havildar Thapa", "Three summit positions left — call fire on the bunker and move together!"),
    ("Lt. Sameer Rao", "Summit is ours! Raise the flag — let the whole Dras valley see it!"),
    ("Imran (Radio)", "[STATIC] I can see the tricolor through the cloud break! Tell Thapa he owes me—"),
    ("Lt. Sameer Rao", "Imran? Copy, Imran! You are breaking up — respond!"),
    ("Havildar Thapa", "Try the lower relay… Imran?"),
    ("Sepoy Arjun Singh", "…Only static."),

    # Chapter 6 — Point 4875 (July 1999, Wave Defence, Limited Supplies, Thapa's Notebook)
    ("Lt. Sameer Rao", "We are short three men and running on fumes. Battalion needs Point 4875 before dawn."),
    ("Havildar Thapa", "Three supply crates on the ridge — no more coming up. Count every round, Arjun."),
    ("Havildar Thapa", "First wave coming down from the upper ridge! Watch the crest and both shoulders!"),
    ("Havildar Thapa", "Breathe. Ten seconds — grab what you need from the crates."),
    ("Lt. Sameer Rao", "Heavy push from the north! Drop the radio caller before he flares!"),
    ("Havildar Thapa", "Final wave — everything we have left!"),
    ("Havildar Thapa", "More coming up the lower trail. You and Rao take the crest — I will hold the gun here."),
    ("Sepoy Arjun Singh", "Havildar sahib — come with us!"),
    ("Havildar Thapa", "Go. Somebody has to keep this saddle shut."),
    ("Lt. Sameer Rao", "Point 4875 is ours! Watch our backs on the descent!"),
    ("Havildar Thapa", "Here, Arjun… my notebook of names. Keep it going. Don't let any of them become just a number."),

    # Epilogue — 26 July 1999 (Home, Plate of Sweets, Thapa's Notebook, Memorial)
    ("Priya (Note)", "Welcome home, Arjun. The wedding finished two days ago — I saved you a plate of sweets on the veranda."),
    ("Sepoy Arjun Singh", "I promised I would be home for the wedding. At least I brought their names back."),
    ("Sepoy Arjun Singh", "Rest easy, Imran. Rest easy, Havildar sahib."),
]


def norm_key(speaker: str, text: str) -> str:
    clean = re.sub(r"\[STATIC\]", "", text, flags=re.IGNORECASE)
    clean = re.sub(r"\s+", " ", clean).strip().lower()
    return f"{speaker.strip().lower()}|{clean}"


def tts_text(text: str) -> str:
    t = re.sub(r"\[STATIC\]", "", text, flags=re.IGNORECASE).strip()
    # Natural prosody cleanup so neural TTS pauses naturally without reading punctuation oddly
    t = t.replace("INCOMING — GET DOWN!", "Incoming! Get down!")
    t = t.replace("SNIPER ON THE LAST LEDGE — JOSEPH, GET DOWN!", "Sniper on the last ledge! Joseph, get down!")
    t = t.replace("go—", "go!")
    t = t.replace("back—", "back!")
    t = re.sub(r"\s*—\s*", ", ", t)
    t = re.sub(r"\s*…\s*", "... ", t)
    # Expand single-key letters/abbreviations slightly where helpful for speech clarity
    t = re.sub(r"\bNO\b", "no", t)
    t = re.sub(r"\bNOT\b", "not", t)
    t = re.sub(r"\bNOW\b", "now", t)
    t = re.sub(r"\bWAIT\b", "wait", t)
    t = re.sub(r"\bMOVE\b", "move", t)
    t = re.sub(r"\bGO\b", "go", t)
    t = re.sub(r"\bTHAPA!!", "Thapa!", t)
    t = re.sub(r"\s+,", ",", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t


async def synthesize_one(idx: int, speaker: str, text: str):
    key = norm_key(speaker, text)
    cast = VOICE_CAST[speaker.strip().lower()]
    spoken = tts_text(text)

    slug = re.sub(r"[^a-z0-9]+", "_", speaker.lower()).strip("_")
    h = hashlib.sha1(key.encode("utf-8")).hexdigest()[:8]
    filename = f"{idx:02d}_{slug}_{h}.mp3"
    out_path = OUT_DIR / filename

    attempts = [
        (cast["voice"], cast["rate"], cast["pitch"]),
        (cast["voice"], cast["rate"], "+0Hz"),
        (cast["fallback_voice"], "+0%", "+0Hz"),
    ]
    last_err = None
    for voice, rate, pitch in attempts:
        try:
            comm = edge_tts.Communicate(spoken, voice=voice, rate=rate, pitch=pitch)
            await comm.save(str(out_path))
            size = out_path.stat().st_size if out_path.exists() else 0
            if size > 1024:
                print(f"OK   {filename:34s} {size:6d}B  [{voice} {rate} {pitch}]")
                return key, f"assets/voice/{filename}"
        except Exception as e:
            last_err = e
    raise RuntimeError(f"Failed to synthesize ({speaker}): {spoken} -> {last_err}")


async def main(speakers=None):
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    target_speakers = {s.strip().lower() for s in speakers} if speakers else None
    manifest_path = OUT_DIR / "manifest.json"

    if target_speakers is None:
        # Remove stale mp3s so manifest stays clean on a full rebuild
        for old in OUT_DIR.glob("*.mp3"):
            old.unlink()
        manifest = {}
        jobs = [(i + 1, sp, tx) for i, (sp, tx) in enumerate(LINES)]
    else:
        existing = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
        manifest = dict(existing)
        jobs = [
            (i + 1, sp, tx)
            for i, (sp, tx) in enumerate(LINES)
            if sp.strip().lower() in target_speakers
        ]
        if not jobs:
            raise ValueError(f"No lines matched --speaker: {sorted(target_speakers)}")

    sem = asyncio.Semaphore(4)
    async def run_guarded(i, sp, tx):
        async with sem:
            return await synthesize_one(i, sp, tx)

    results = await asyncio.gather(*(run_guarded(i, sp, tx) for i, sp, tx in jobs))
    for k, v in results:
        manifest[k] = v

    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    total_kb = sum(p.stat().st_size for p in OUT_DIR.glob("*.mp3")) / 1024.0
    print(f"\nGenerated {len(results)} voice clip(s) ({len(manifest)} total in manifest, {total_kb:.1f} KB total) -> {manifest_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate neural voice-acting MP3 clips via edge-tts.")
    parser.add_argument(
        "--speaker",
        action="append",
        help="Regenerate only the named speaker (repeatable, e.g. --speaker \"havildar thapa\").",
    )
    args = parser.parse_args()
    asyncio.run(main(args.speaker))
