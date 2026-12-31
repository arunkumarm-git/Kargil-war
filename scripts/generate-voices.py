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
    # Helicopter crews
    "cheetah pilot (radio)": {
        "voice": "en-CA-LiamNeural",
        "rate": "+3%",
        "pitch": "+0Hz",
        "fallback_voice": "en-CA-LiamNeural",
    },
    "chetak pilot (radio)": {
        "voice": "en-IE-ConnorNeural",
        "rate": "+4%",
        "pitch": "+2Hz",
        "fallback_voice": "en-IE-ConnorNeural",
    },
    "mi-17 pilot (radio)": {
        "voice": "en-ZA-LukeNeural",
        "rate": "+2%",
        "pitch": "-3Hz",
        "fallback_voice": "en-ZA-LukeNeural",
    },
    # Extra chapters
    "major kabir sen": {
        "voice": "en-GB-RyanNeural",
        "rate": "-2%",
        "pitch": "-4Hz",
        "fallback_voice": "en-GB-RyanNeural",
    },
    "major general khanna": {
        "voice": "en-GB-ThomasNeural",
        "rate": "-6%",
        "pitch": "-6Hz",
        "fallback_voice": "en-GB-ThomasNeural",
    },
    "imran": {
        "voice": "en-US-GuyNeural",
        "rate": "+4%",
        "pitch": "+2Hz",
        "fallback_voice": "en-US-GuyNeural",
    },
    "enemy sentry": {
        "voice": "en-US-EricNeural",
        "rate": "+0%",
        "pitch": "-4Hz",
        "fallback_voice": "en-US-EricNeural",
    },
    "enemy guard": {
        "voice": "en-US-ChristopherNeural",
        "rate": "+0%",
        "pitch": "-6Hz",
        "fallback_voice": "en-US-ChristopherNeural",
    },
    "enemy operator": {
        "voice": "en-US-RogerNeural",
        "rate": "+8%",
        "pitch": "+2Hz",
        "fallback_voice": "en-US-RogerNeural",
    },
    "enemy hq (radio)": {
        "voice": "en-US-ChristopherNeural",
        "rate": "+2%",
        "pitch": "-8Hz",
        "fallback_voice": "en-US-ChristopherNeural",
    },
    "enemy observer (radio)": {
        "voice": "en-US-EricNeural",
        "rate": "+8%",
        "pitch": "+0Hz",
        "fallback_voice": "en-US-EricNeural",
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
    ("Cheetah Pilot (Radio)", "[STATIC] Cheetah over the Jubbar ridge. I count bunkers on every crest, mile after mile. This is no raiding party. This is a whole front."),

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
    ("Naik Joseph", "There goes the Chetak with our driver. He will be in a hospital bed before dark, and he will keep that leg."),
    ("Imran (Radio)", "[STATIC] Look up! Mi-17 going in on the Tololing bunkers! Rockets away!"),
    ("Lt. Sameer Rao", "Missile! Break off, break off!"),
    ("Lt. Sameer Rao", "Four men were in that helicopter. There will be no more rocket runs on Tololing. From here, it is the infantry who climb."),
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
    ("Havildar Thapa", "Since the Mi-17 went down, no helicopter comes near this ridge. Tonight it is only us, on our own feet."),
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
    ("Cheetah Pilot (Radio)", "[STATIC] Cheetah coming in to your flag. There is hardly any air up here, so I cannot shut down. Bring him to me quickly!"),
    ("Sepoy Arjun Singh", "Fly safe, Naik sahib. I will look after your kit until you come back for it."),

    # Chapter 4 — Point 5140 (June 1999, Rope Climbing, Squad Orders, Medic Duty)
    ("Chetak Pilot (Radio)", "[STATIC] Ropes, rations and dressings are on the ground, East Base. The air is too thin to wait around. Good luck up there!"),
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
    ("Imran (Radio)", "[STATIC] Look at that! A Mi-26 with a Bofors gun slung under it! They have been flying them forward day and night!"),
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
    ("Mi-17 Pilot (Radio)", "[STATIC] Three crates on the saddle, Point 4875. That is all this thin air will let me lift. Make them last!"),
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

    # Extra 1 — The Borrowed Uniform
    ("Major Kabir Sen", "That is Depot Nine. Every shell that lands on our highway comes out of that hill."),
    ("Major Kabir Sen", "Now their radio repeats one word, day and night. Falcon. Something big is planned, and I need a man inside to find out what."),
    ("Lt. Sameer Rao", "They check every man at the gate, sir."),
    ("Havildar Thapa", "At midnight a tired guard checks the uniform, sahib. Never the face."),
    ("Major Kabir Sen", "Sepoy Arjun Singh. You keep your head when others lose theirs. Take a sentry’s uniform, find that plan, and leave nothing of the hill behind you."),
    ("Sepoy Arjun Singh", "Yes, sir. And if they catch me?"),
    ("Major Kabir Sen", "Then tonight we never met. So do not get caught."),
    ("Imran", "Arjun, one thing from a radio man. Every command room has a telephone. Find the wire, follow the wire."),
    ("Havildar Thapa", "He walks alone, down by the rocks. Stay low and come from behind."),
    ("Sepoy Arjun Singh", "His paybook says Rashid. Tonight, so do I."),
    ("Sepoy Arjun Singh", "Walk slowly. Stand straight. I live here."),
    ("Enemy Guard", "Halt! You are early, Rashid. Password."),
    ("Enemy Guard", "Chinar. Go on, the tea is still hot. Watch out for the captain, he is in a mood."),
    ("Enemy Guard", "Falcon? That word is for officers. Who told you about Falcon?"),
    ("Sepoy Arjun Singh", "Everyone is talking about it, brother. I am too cold to think."),
    ("Enemy Guard", "Get inside. But I am telling the captain about this."),
    ("Enemy Guard", "That was yesterday’s word. What is wrong with you tonight?"),
    ("Sepoy Arjun Singh", "Three hours in that wind, brother. I have forgotten my own name."),
    ("Enemy Guard", "Get inside, then. But I am writing this down."),
    ("Sepoy Arjun Singh", "That is the captain, walking his rounds. He would know I am not one of his. Keep behind him."),
    ("Enemy Guard", "Rashid! Shut the door, you are letting the cold in."),
    ("Enemy Guard", "Wait. That is my brother’s scarf. Where is my brother?"),
    ("Sepoy Arjun Singh", "Right behind you."),
    ("Enemy Guard", "You are not one of us!"),
    ("Enemy Operator", "Headquarters! There is a man in our uniform! He is inside the depot!"),
    ("Enemy HQ (Radio)", "[STATIC] Depot Nine, message received. Seal the doors. The relief company will be there in minutes."),
    ("Sepoy Arjun Singh", "Locked in. Three tunnels, and only one of them is quick. Think, Arjun. What did Imran say?"),
    ("Sepoy Arjun Singh", "Falcon is Major General Khanna. He visits our base tomorrow, and they are going to wipe it off the map to kill him."),
    ("Sepoy Arjun Singh", "Not with these shells. Time to burn the shop down."),
    ("Sepoy Arjun Singh", "The hatch behind the command room! That is my way out!"),
    ("Sepoy Arjun Singh", "Three. Two. One."),
    ("Havildar Thapa", "The Major asked for a plan, Arjun. He did not ask you to move the mountain."),
    ("Sepoy Arjun Singh", "The plan is in my pocket, Havildar sahib. Falcon is a man. It is our own general, and they know the hour he lands."),
    ("Lt. Sameer Rao", "Then we have until four o’clock tomorrow. Move!"),
    ("Enemy Sentry", "Chinar. Tonight’s password is Chinar. Three hours in the cold, guarding rocks."),
    ("Sepoy Arjun Singh", "No telephone wire on these walls. This is the long way round."),
    ("Sepoy Arjun Singh", "Red telephone wire. Good man, Imran."),
    ("Sepoy Arjun Singh", "The radio log. “Falcon lands at sixteen hundred.” So Falcon is a person."),
    ("Sepoy Arjun Singh", "Photographs of our own base. The helipad, the road, the bunker. Someone has been watching us for weeks."),
    ("Sepoy Arjun Singh", "Every gun they have, pointed at one small base."),

    # Extra 2 — The General's Cap
    ("Havildar Thapa", "There, on the ridge! Arjun, take the heavy gun!"),
    ("Lt. Sameer Rao", "They are coming again, twice as many! Short bursts, or you will melt that barrel!"),
    ("Havildar Thapa", "This is all of them! Every last one!"),
    ("Imran (Radio)", "[STATIC] The Bofors are ready, Arjun. Point at them and press Y."),
    ("Lt. Sameer Rao", "Reload! Water on that barrel! They are not finished!"),
    ("Cheetah Pilot (Radio)", "[STATIC] Forward base, your visitor is two minutes early. Please do not tell him I was speeding."),
    ("Major Kabir Sen", "Sir, you should have stayed away. One of my men stole their plan last night. This whole attack is meant for you."),
    ("Major General Khanna", "If my men can sit under those guns every day, Major, I can visit them for an hour."),
    ("Lt. Sameer Rao", "Incoming! Get that helicopter off the ground!"),
    ("Major Kabir Sen", "Arjun! Get the general to the bunker! Run!"),
    ("Major General Khanna", "Do not stand here guarding me, soldier. Go and win this!"),
    ("Imran (Radio)", "[STATIC] They are pulling back! But I hear them on the radio. Fresh men are coming, many more. We have two minutes."),
    ("Lt. Sameer Rao", "Mortars on the road, mortars on the helipad. Anything that leaves here with a general in it will be dead in a minute."),
    ("Major General Khanna", "Then leave me here with a rifle, and take your boys out. That is an order I would be proud to give."),
    ("Major Kabir Sen", "It is two hours to sunset, Arjun. We do not have ten minutes."),
    ("Lt. Sameer Rao", "They need one shell. Only one. No."),
    ("Sepoy Arjun Singh", "Last night I walked into their depot in a dead man’s uniform. Nobody looked at my face. They only saw the cloth."),
    ("Sepoy Arjun Singh", "They are looking for a staff car, a coat and a red cap. So we send them exactly that, with nobody inside."),
    ("Havildar Thapa", "And the real one? We cannot put him in our pocket."),
    ("Sepoy Arjun Singh", "The cook carries tea down that gully every single day, Havildar sahib. Has anyone ever looked at the cook?"),
    ("Major General Khanna", "Thirty-one years in uniform. Very well. Somebody find me an apron."),
    ("Havildar Thapa", "You build the general, Arjun. I will dress the cook!"),
    ("Imran (Radio)", "[STATIC] All stations, all stations! Falcon is leaving by road! I say again, Falcon is in the car! Clear the road for Falcon!"),
    ("Enemy Observer (Radio)", "[STATIC] I see the car! I see the red cap! All guns on the road! All guns!"),
    ("Enemy HQ (Radio)", "[STATIC] Falcon is dead! Cease fire! Falcon is dead!"),
    ("Major General Khanna", "So that is how I die. In a car I was not in, wearing a cap I will never get back."),
    ("Sepoy Arjun Singh", "Please slouch, sir. Cooks do not march."),
    ("Major General Khanna", "Like this? My academy instructor is turning in his grave."),
    ("Havildar Thapa", "Down the gully, slowly. If you meet anyone, you are three men and a kettle."),
    ("Cheetah Pilot (Radio)", "[STATIC] I was told to collect a general. All I can see down there is a cook with a kettle."),
    ("Major General Khanna", "The cook will do, Captain!"),
    ("Major General Khanna", "You owe me a cap, Sepoy. And I owe you a great deal more than that."),
    ("Sepoy Arjun Singh", "I will bring you one from Tiger Hill, sir."),
    ("Havildar Thapa", "Thirty-one years, that man. And he still spilled the tea."),
    ("Sepoy Arjun Singh", "Nobody salutes the cook, Havildar sahib. Today, somebody did."),
    ("Havildar Thapa", "Shell! Leave the gun, Arjun, move!"),
    ("Havildar Thapa", "Three men ahead, searching the gully. The kettle will not fool them. Smoke or bullets, Arjun?"),
    ("Enemy HQ (Radio)", "[STATIC] Straw! It was full of straw! There is no body! Find him!"),
    ("Major General Khanna", "I believe they have found my understudy."),
    ("Imran (Radio)", "[STATIC] The Cheetah is on its way! Hold that landing ground, less than a minute!"),
    ("Major General Khanna", "Be careful with that cap. My wife gave it to me."),
    ("Sepoy Arjun Singh", "Good posture. Quiet. He will go far in the army."),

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
