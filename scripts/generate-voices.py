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
    "naik negi": {
        "voice": "en-KE-ChilembaNeural",
        "rate": "-2%",
        "pitch": "-2Hz",
        "fallback_voice": "en-KE-ChilembaNeural",
    },
    "sepoy rawat": {
        "voice": "en-NZ-MitchellNeural",
        "rate": "+3%",
        "pitch": "+2Hz",
        "fallback_voice": "en-NZ-MitchellNeural",
    },
    "porter": {
        "voice": "en-NG-AbeoNeural",
        "rate": "-6%",
        "pitch": "-4Hz",
        "fallback_voice": "en-NG-AbeoNeural",
    },
    "gun position (radio)": {
        "voice": "en-GB-RyanNeural",
        "rate": "+4%",
        "pitch": "+0Hz",
        "fallback_voice": "en-GB-RyanNeural",
    },
    "enemy soldier": {
        "voice": "en-US-EricNeural",
        "rate": "+4%",
        "pitch": "-2Hz",
        "fallback_voice": "en-US-EricNeural",
    },
}

# Exact dialogue lines (speaker, text) across Ch 0, Ch 1, chapter-manager, and squad-ai.
LINES = [
    # Chapter 1: The Shepherd's Warning
    ("Imran (Radio)", "Radio check. If you need anything, say my name. I am always listening."),
    ("Sepoy Arjun Singh", "Why do you need the name of my village, ustad?"),
    ("Havildar Thapa", "So that I know where to send the letter. Let us keep that page empty."),
    ("Havildar Thapa", "Remember this bridge. It is the only way over the Jubbar."),
    ("Sepoy Arjun Singh", "And if it goes, ustad?"),
    ("Havildar Thapa", "Then you swim. I never learned."),
    ("Sepoy Arjun Singh", "My sister is getting married on the twenty-first of July, ustad. I have asked for leave."),
    ("Havildar Thapa", "July is a long way off. Do this properly and I will put you on the bus myself."),
    ("Havildar Thapa", "Pace your breathing up the switchbacks. Keep eyes on the snow."),
    ("Sepoy Arjun Singh", "There. A stone wall, and men behind it."),
    ("Havildar Thapa", "A second one. That is more than a few men with rifles. Keep looking."),
    ("Sepoy Arjun Singh", "Another. Ustad, how many are there?"),
    ("Sepoy Arjun Singh", "Boot prints, down from the north crest. They turned west here, towards the old sheepfold. Not one set goes up from our side."),
    ("Sepoy Arjun Singh", "The tin has rusted through, and the stake has stood in old snow. They have been up here for weeks, not days."),
    ("Local Shepherd", "Sahib, I lost a yak. I climbed above the Jubbar stream to look for him, and there are men up there. Six of them, breaking stones and clearing the snow."),
    ("Local Shepherd", "They carry rifles, and they are not your men. There is not one footprint going up from our side."),
    ("Havildar Thapa", "Every winter both armies come down from the high posts. Every spring we go back up. This year somebody went up first."),
    ("Battalion HQ (Radio)", "[STATIC] Understood. Most likely four or five men who crossed over in the winter. Send a patrol to find them and count them. Do not start a fight."),
    ("Lt. Sameer Rao", "Thapa, take Arjun and go ahead. Two men are harder to see than ten. I will hold the outpost and the bridge with the rest."),
    ("Havildar Thapa", "Blood group and village, Arjun. Every man I take up goes in this notebook."),
    ("Imran", "O+ · Malerkotla, Punjab"),
    ("Havildar Thapa", "They have seen us. Down the hill, Arjun. Now!"),
    ("Havildar Thapa", "Four positions, each one covering the next. These are soldiers, not a few raiders. We go down, now."),
    ("Havildar Thapa", "Smoke, Arjun! Put it between us and the ridge, then run!"),
    ("Imran (Radio)", "I can hear the firing, ustad. Lieutenant sahib has every rifle on the bridge. Come home."),
    ("Havildar Thapa", "One man at a time on the bridge. I go first. Cover me."),
    ("Havildar Thapa", "Shell! Stay back, Arjun!"),
    ("Havildar Thapa", "My arm… Arjun! I cannot swim!"),
    ("Sepoy Arjun Singh", "Hold on, ustad! I am coming!"),
    ("Sepoy Arjun Singh", "I have you, ustad. Stop fighting me and breathe."),
    ("Sepoy Arjun Singh", "Breathe, ustad. Cough it out. We are on our side."),
    ("Havildar Thapa", "I gave you an order. I said stay back."),
    ("Lt. Sameer Rao", "Arjun! Can you carry him? We will cover you from here. Go!"),
    ("Sepoy Arjun Singh", "I did not hear it, ustad."),
    ("Havildar Thapa", "Slowly. The stones are wet. Use smoke if they find the range."),
    ("Sepoy Arjun Singh", "Not six men, sir. Four bunkers that we could see, with machine guns, and a mortar behind the crest."),
    ("Havildar Thapa", "My notebook… is it ruined?"),
    ("Sepoy Arjun Singh", "Wet through, ustad. But I can read every name."),
    ("Havildar Thapa", "Pencil. Ink runs. Remember that."),
    ("Lt. Sameer Rao", "Battalion, this is Rao. They are dug in, with machine guns and mortars. These are soldiers, sir. Check every height we left for the winter."),
    ("Cheetah Pilot (Radio)", "[STATIC] Cheetah for your wounded man, landing now. I came along the ridges. There are fresh stone walls on nearly every one."),
    ("Havildar Thapa", "Those bunkers were not built in a day."),
    ("Lt. Sameer Rao", "From the spur you can see the whole ridge across the gorge. Stay low, and mark everything you find."),
    ("Havildar Thapa", "Down behind the stones. Look for smoke, a mast, the flash of a lens."),
    ("Havildar Thapa", "Good smoke. They have lost us. Down to the bridge."),
    ("Sepoy Arjun Singh", "Hold still, ustad. I am tying the dressing."),
    ("Sepoy Arjun Singh", "You came back for me, ustad. Now it is my turn."),
    ("Havildar Thapa", "Shell! Get down!"),

    # Chapter 1: the sheepfold
    ("Havildar Thapa", "Down! They are below us, behind the sheepfold wall."),
    ("Havildar Thapa", "Off the trail! Get behind the old walls!"),
    ("Sepoy Arjun Singh", "Three of them, across our way home. So this is where the boot prints went."),
    ("Sepoy Arjun Singh", "That gully comes up beside the ruined hut. A man could reach us from there unseen."),
    ("Sepoy Arjun Singh", "One of ours, left here when the high posts closed for the winter. The magazines are still dry."),
    ("Havildar Thapa", "One man shoots, one man runs. Then we change over. Never both at once."),
    ("Havildar Thapa", "Good. Short bursts. Aim at the man who stands up."),
    ("Havildar Thapa", "You are. But your hands are steadier than mine. I run, you shoot."),
    ("Havildar Thapa", "Then one burst kills us both. No. I run, and you keep me alive."),
    ("Havildar Thapa", "No answer? Then I decide. I run, you shoot."),
    ("Havildar Thapa", "Cover me!"),
    ("Havildar Thapa", "Too close! Keep shooting!"),
    ("Sepoy Arjun Singh", "Stay down, ustad! I have him!"),
    ("Havildar Thapa", "I am in. My turn to shoot. Run, Arjun!"),
    ("Sepoy Arjun Singh", "They have seen me!"),
    ("Havildar Thapa", "Lie flat, Arjun! Wait for my shot!"),
    ("Sepoy Arjun Singh", "Go, ustad!"),
    ("Havildar Thapa", "One more run and we are at their wall. Keep them down, Arjun."),
    ("Sepoy Arjun Singh", "Thapa! The gully!"),
    ("Enemy Soldier", "Hold your fire! Take him alive!"),
    ("Havildar Thapa", "No. I will hit Arjun."),
    ("Havildar Thapa", "Breathe. Look at me. Are you cut?"),
    ("Havildar Thapa", "Cover is only stone. You are my man. I will always come back."),
    ("Havildar Thapa", "There are no debts up here. One day you will carry me."),
    ("Havildar Thapa", "You are not fine. But you are standing, and that will do."),
    ("Havildar Thapa", "Say nothing, then. I shook too, my first time."),
    ("Havildar Thapa", "They had two rifles on you and did not fire. They wanted a prisoner. Never be alone up here."),
    ("Havildar Thapa", "The others are pulling back. Down to the bridge, quickly."),

    # Chapter 2: The Road to Dras
    ("Imran (Radio)", "[STATIC] Still nothing from the 4 Jat patrol near Kaksar, ustad. Six men, and it is two weeks now."),
    ("Havildar Thapa", "Keep calling them."),
    ("Sepoy Arjun Singh", "How do their shells find us, ustad? The guns are behind the mountain."),
    ("Havildar Thapa", "Somebody up there is watching us, with a radio. Take him away and the guns are blind."),
    ("Havildar Thapa", "On the rocks to the left. The one with the radio. Stop him first."),
    ("Battalion HQ (Radio)", "[STATIC] The dump at Kargil was hit on the ninth, and the guns at Dras are nearly out of shells. Three trucks are ready. They have to reach Dras today."),
    ("Lt. Sameer Rao", "Convoys on this road move at night, with their lamps off. We cannot wait for night. Their observers on Tololing will see us, and they will call shells on to the road."),
    ("Havildar Thapa", "The doctor gave me thirty days. I took twenty. They needed the bed."),
    ("Naik Joseph", "Stay close to the concrete culverts when those shells whistle, Arjun. I will set up triage behind the trucks if anyone drops."),
    ("Havildar Thapa", "Keep to the left, close to the wall. When you hear a shell coming, get into a culvert."),
    ("Imran (Radio)", "[STATIC] First truck is hit. It is on fire."),
    ("Convoy Driver", "My leg… I cannot stand on it. Is the next truck all right? That one has the shells."),
    ("Naik Joseph", "Smoke first, Arjun. Then tie his leg and bring him to me, in the third culvert."),
    ("Sepoy Arjun Singh", "I have you, brother. Hold on to my collar."),
    ("Naik Joseph", "Good. The bleeding has stopped. He goes on the medical truck as soon as the road is open."),
    ("Havildar Thapa", "There, above the fourth culvert. A heavy machine gun. They came down from the ridge in the night."),
    ("Lt. Sameer Rao", "And the mortar that hit the truck. Nothing gets past until both are gone, and no helicopter can land for the driver."),
    ("Naik Joseph", "The road post left a rocket launcher in this culvert. Take it, Arjun. I stay with him."),
    ("Havildar Thapa", "That is the mortar. Now the machine gun."),
    ("Havildar Thapa", "The machine gun has stopped. Now the mortar."),
    ("Imran (Radio)", "[STATIC] The road is open. The trucks are moving."),
    ("Imran (Radio)", "[STATIC] The shells are off the truck. Dras has its guns back."),
    ("Naik Joseph", "There goes the Chetak with our driver. He will be in a hospital bed before dark, and he will keep that leg."),
    ("Imran (Radio)", "[STATIC] Look up. The Air Force is going in on Tololing."),
    ("Lt. Sameer Rao", "Missile! Break off, break off!"),
    ("Lt. Sameer Rao", "There were four men in that helicopter."),
    ("Lt. Sameer Rao", "The Air Force has sent the names. And no more helicopters over Tololing. From now on the infantry climbs."),
    ("Havildar Thapa", "Squadron Leader Pundir. Flight Lieutenant Muhilan. Sergeant Prasad. Sergeant Sahu."),
    ("Sepoy Arjun Singh", "They were not our men, ustad."),
    ("Havildar Thapa", "They were over that ridge because of us. That makes them ours."),
    ("Sepoy Arjun Singh", "A letter… from Chandigarh. Priya tied it with red thread."),
    ("Sepoy Arjun Singh", "Everything is ready for the wedding. Come home soon, Arjun."),
    ("Sepoy Arjun Singh", "They cannot move the date, she says. After the twenty-first there is no good day until winter."),
    ("Havildar Thapa", "Keep it dry, lad. Look up there — Tololing is next."),
    ("Havildar Thapa", "That was their observer. The next shells will come more slowly."),
    ("Havildar Thapa", "Shells! Into the culvert, Arjun. Under the concrete."),
    ("Lt. Sameer Rao", "Dras Transit Camp ahead! Get those trucks past the barrier gate!"),

    # Chapter 3: Tololing
    ("Havildar Thapa", "Slowly. Keep off the loose stones. Our guns are shelling the top, and that covers a little noise. Only a little."),
    ("Havildar Thapa", "One sentry, by the bend. Go round and get close behind him. No shot."),
    ("Sepoy Arjun Singh", "Whose pack is that, ustad?"),
    ("Havildar Thapa", "A Grenadier’s. They have been on this slope for three weeks. The path under your boots is theirs."),
    ("Battalion HQ (Radio)", "[STATIC] Daylight assaults on Tololing have failed. Move under midnight cloud cover, stay quiet, and take all three bunkers before dawn."),
    ("Lt. Sameer Rao", "The Rajputana Rifles go for the top tonight. Three machine guns on this shoulder can fire into their side. We go up first, and we put those three out of action."),
    ("Imran", "On Tuesday we beat Pakistan at cricket, and the whole camp danced. On Wednesday 4 Jat got their patrol back. Six bodies."),
    ("Havildar Thapa", "Then you can stop calling them now, Imran."),
    ("Sepoy Arjun Singh", "One of them was called Arjun, ustad. A sepoy, like me."),
    ("Naik Joseph", "I am right behind you, Arjun. If my hands are full, open the bag yourself. Press first, then tie. In that order."),
    ("Havildar Thapa", "No helicopter comes near this ridge since the Mi-17. Whoever is hit goes down on somebody’s back. So do not get hit."),
    ("Havildar Thapa", "They have seen us. Smoke first, then move. No more whispering."),
    ("Lt. Sameer Rao", "We are right behind you, Havildar. Negi, go left. Rawat, right. Nobody fires until they do."),
    ("Lt. Sameer Rao", "That was the last of the three. The Rajputana Rifles are coming through."),
    ("Havildar Thapa", "Look at them, Arjun. They can walk up there because these guns are quiet."),
    ("Lt. Sameer Rao", "Mortar! Get down!"),
    ("Naik Joseph", "Stay in cover, Arjun. This one is my work."),
    ("Sepoy Arjun Singh", "Joseph!! Hold still — I have the dressing, stay with me!"),
    ("Lt. Sameer Rao", "His friends have the rifleman. Get Joseph out of the open, Arjun."),
    ("Naik Joseph", "You remembered."),
    ("Naik Joseph", "My hands are shaking, Arjun… take my medic kit. You have to keep them alive on Point 5140."),
    ("Sepoy Arjun Singh", "I will bring you down first, Naik sahib. I promise."),
    ("Imran", "The Rajputana Rifles are on the top, sir. Zero six hundred. Tololing is ours."),
    ("Lt. Sameer Rao", "They lost Major Gupta near the top. And more men than anybody has counted yet."),
    ("Havildar Thapa", "Dawn is breaking over Dras. Get him on the litter — 5140 is next."),
    ("Cheetah Pilot (Radio)", "[STATIC] Cheetah coming in to your ledge. There is hardly any air up here, so I cannot shut down. Bring him to me quickly."),
    ("Havildar Thapa", "His blood group is B positive! Tell the doctor that before anything else!"),
    ("Sepoy Arjun Singh", "I will look after your bag until you come back for it, Joseph bhai."),
    ("Havildar Thapa", "Wounded. Alive. That is a good line to write."),
    ("Havildar Thapa", "Flare. Down, and lie still until it has burned out."),
    ("Havildar Thapa", "See that glow? A stove, behind their wall. They think nobody comes up here in the dark."),
    ("Havildar Thapa", "That is one gun. Take what they left, Arjun, and go on."),
    ("Havildar Thapa", "Two. One more, and the Rajputana Rifles can go."),
    ("Imran (Radio)", "[STATIC] The Rajputana Rifles are on their way up. They will be at your last gun before long."),
    ("Naik Joseph", "Press first. Then tie it. In that order."),

    # Chapter 4: Point 5140
    ("Chetak Pilot (Radio)", "[STATIC] Ropes, rations and dressings are off, East Base. I cannot stay in air this thin. Good luck up there."),
    ("Lt. Sameer Rao", "13 JAK Rifles go for the top tonight, two companies from two sides. One of them has to pass below this shoulder, and there are two posts on it. Those two are ours."),
    ("Lt. Sameer Rao", "They listen to our radio. They already know one company commander by his code name, Sher Shah. So up there we do not talk. Arjun goes in front, and we move on his hand signals."),
    ("Imran", "News from the hospital in Srinagar. They have operated on Joseph, and he is awake. He asks two things. Has Arjun counted the dressings, and who won the semi-final."),
    ("Sepoy Arjun Singh", "Three dressings. I counted twice. And nobody won, Imran bhai. It was a tie."),
    ("Lt. Sameer Rao", "Tololing is ours, Havildar… but I have never led a peak assault without a senior officer beside me."),
    ("Havildar Thapa", "Trust your men, sahib. We climb the east rock face on ropes — hit them from the side they never watched."),
    ("Havildar Thapa", "The sahib comes next, then Negi and Rawat. Five of us go up, Arjun. Five come down."),
    ("Havildar Thapa", "Hear that? 13 JAK Rifles have started. Now nobody is listening for us."),
    ("Lt. Sameer Rao", "You go in front, Arjun. We move when you signal."),
    ("Havildar Thapa", "Look at that gun. It is firing down the other side, at 13 JAK Rifles. Nobody watches this one."),
    ("Havildar Thapa", "They know. Now be quick, before the others wake up."),
    ("Lt. Sameer Rao", "That is the first one! Come up, all of you, come up!"),
    ("Havildar Thapa", "Down, sahib! Get down!"),
    ("Lt. Sameer Rao", "I stood up too soon. It is my leg."),
    ("Havildar Thapa", "You carry the bag, Arjun. Go to him. Keep the rocks between you and that gun."),
    ("Lt. Sameer Rao", "Good. Now listen. I can see that gun from here, and I will keep its head down. Havildar, go left with Negi. Arjun, go right. Move when I fire."),
    ("Havildar Thapa", "You heard the sahib."),
    ("Imran", "Did you hear that, sir? “Yeh dil maange more!” That is Batra sahib’s signal. Both companies are on the top, and they have not lost one man."),
    ("Lt. Sameer Rao", "Battalion, this is Rao. Both posts on the east shoulder are ours. One man wounded, and not badly. It is me."),
    ("Sepoy Arjun Singh", "There is the flag, ustad. I will put that in my letter."),
    ("Havildar Thapa", "Five went up, and five are going down. That is how I like a page."),
    ("Imran", "Look down there. The big one, with a gun hanging under it. They are bringing everything up the valley now."),
    ("Lt. Sameer Rao", "For that one. Tiger Hill. From up there they can still count every truck on our road."),
    ("Havildar Thapa", "There was no senior officer beside you last night, sahib. Nobody noticed."),
    ("Naik Negi", "The Havildar and I put the pegs in last night. If they hold me, they will hold you."),
    ("Sepoy Arjun Singh", "Press first, then tie. In that order. Hold still, sir."),
    ("Lt. Sameer Rao", "Again. Go!"),
    ("Lt. Sameer Rao", "Now! Go!"),

    # Chapter 5: Tiger Hill
    ("Imran (Radio)", "[STATIC] I have it, Arjun. Three rounds on the way. Heads down."),
    ("Imran (Radio)", "[STATIC] Passed on. They have fired. Wait for it."),
    ("Imran (Radio)", "[STATIC] Three more on the way. Count to three."),
    ("Lt. Sameer Rao", "We cannot rush that. Arjun, you have pointed out bunkers before. Do it again."),
    ("Havildar Thapa", "Take that gun from the side. The Grenadiers are hanging on the rope under it."),
    ("Imran (Radio)", "[STATIC] That is too close to you, Arjun. Find me another one."),
    ("Lt. Sameer Rao", "A frontal assault on Tiger Hill would cost half the company. We take the sheer side in this storm."),
    ("Lt. Sameer Rao", "18 Grenadiers go for the top tonight, and 8 Sikh keep the western ridge busy. Their commandos climb this cliff in the dark. We put up a second rope beside theirs."),
    ("Lt. Sameer Rao", "And do not look at my leg, all of you. The bullet only went through the flesh. It holds."),
    ("Naik Negi", "At home in Garhwal we cut grass on cliffs like this one. My mother still does, and she never had a rope."),
    ("Imran", "Your small set does not reach the guns. It reaches me, and I reach them. And ustad, if I can see our flag from here in the morning, you owe me ten rupees."),
    ("Havildar Thapa", "In this weather you will not see your own hand. Ask somebody to sit with you. Never be alone up here."),
    ("Imran", "I am not alone, ustad. I have all of you in my ear."),
    ("Sepoy Arjun Singh", "It is July, ustad. Eighteen days to the wedding."),
    ("Havildar Thapa", "I can count. A bus leaves Dras on the eighteenth, and you will be on it. Now warm your hands. The cold takes them first."),
    ("Imran (Radio)", "[STATIC] Radio check, Arjun. I am putting the tea on. It will be ready when you come down."),
    ("Naik Negi", "Stay behind the rock, Arjun. There is a machine gun at the end of the ledge, and it has the Grenadiers pinned."),
    ("Imran (Radio)", "[STATIC] I can hear a machine gun. Where is it, Arjun? You point, I pass it on."),
    ("Lt. Sameer Rao", "That is the gun gone. The Grenadiers are moving again."),
    ("Havildar Thapa", "Come to the stove, Arjun. Hands first. You cannot hold a rope with dead fingers."),
    ("Naik Negi", "There are men on the edge above us. I am not climbing into that."),
    ("Lt. Sameer Rao", "Nobody goes near the wall until that edge is quiet. Use the guns again, Arjun, or your rifle."),
    ("Imran (Radio)", "[STATIC] You are up. I am telling the guns to stop. From here on it is our own men on the top."),
    ("Naik Negi", "When the snow comes thick they cannot see us. Move then."),
    ("Naik Negi", "Your hand, Rawat. That is the last step."),
    ("Havildar Thapa", "Negi is hit! Arjun, the bag. Quickly."),
    ("Naik Negi", "The rope, Arjun. Did it hold?"),
    ("Sepoy Arjun Singh", "It held, Negi bhai. Every man came up on it."),
    ("Havildar Thapa", "You did it right, Arjun. Press first, then tie. It was not your hands."),
    ("Sepoy Rawat", "I will carry his rope, ustad."),
    ("Lt. Sameer Rao", "One bunker left, on the very top. The Grenadiers go straight at it, and we go round by the left."),
    ("Lt. Sameer Rao", "It covers all this ground. So wait behind a rock until the snow comes thick, and then run."),
    ("Lt. Sameer Rao", "That is the Grenadiers’ flag. Let the whole Dras valley see it."),
    ("Havildar Thapa", "The first man on their rope was hit again and again, and he still reached the bunker. He is nineteen years old. They have carried him down, and he is alive."),
    ("Havildar Thapa", "Naik Negi. Every man came up on his rope. That is what I will write to his mother."),
    ("Imran (Radio)", "[STATIC] I can see the tricolor through the cloud break! Tell Thapa he owes me—"),
    ("Lt. Sameer Rao", "Imran, say that again. … Imran?"),
    ("Havildar Thapa", "It is the weather. We will call him again from lower down."),
    ("Havildar Thapa", "Rao sahib. Rawat. Arjun. And me. … Four."),
    ("Sepoy Arjun Singh", "Imran bhai, we are on our way down. … You told me to say your name. I am saying it."),
    ("Lt. Sameer Rao", "See them, on the other rope? 18 Grenadiers. The man in front is nineteen years old."),
    ("Naik Negi", "Quiet enough. Give me the rope. When it jerks twice, you come."),
    ("Havildar Thapa", "Two jerks. The rope holds. Go, Arjun."),
    ("Lt. Sameer Rao", "That is the gun. Now they can come up."),
    ("Naik Negi", "Rawat, now you. Bring the rest of the ammunition."),
    ("Sepoy Arjun Singh", "Press first, then tie. In that order. Look at me, Negi bhai."),

    # Chapter 6: Point 4875
    ("Gun Position (Radio)", "[STATIC] We knew his voice. Three rounds on the way, Arjun."),
    ("Gun Position (Radio)", "[STATIC] Three rounds on the way. Heads down."),
    ("Gun Position (Radio)", "[STATIC] Three more. After these the barrels have to cool."),
    ("Gun Position (Radio)", "[STATIC] No. That is too close to your own men."),
    ("Sepoy Arjun Singh", "Guns, this is Arjun. I am on Imran’s set."),
    ("Lt. Sameer Rao", "Nobody came for them, so we have buried them. The maulvi from the battalion read the prayer."),
    ("Sepoy Arjun Singh", "Imran would have known the words."),
    ("Sepoy Arjun Singh", "Priya, do not read this to Mother. Imran was killed at his radio. The headset was still on, and the tea he had made for us was warm."),
    ("Havildar Thapa", "I owed him ten rupees. He could see the flag. … I have not put him in the book yet. My hand would not do it."),
    ("Lt. Sameer Rao", "We are four. Joseph is in hospital, and Negi and Imran are gone. I told the colonel that. He asked us for one more climb."),
    ("Lt. Sameer Rao", "13 JAK Rifles hold the top of Point 4875. The enemy wants it back, and this saddle is his way in behind them. We keep it shut tonight. At first light they clear the ledge above us."),
    ("Porter", "Three boxes, sahib. Five of us started."),
    ("Havildar Thapa", "Three supply crates on the ridge — no more coming up. Count every round, Arjun."),
    ("Havildar Thapa", "I have the lower trail, with the gun. Rawat, the right side. Rao sahib and Arjun, the slope."),
    ("Sepoy Rawat", "Nobody gets past me, ustad."),
    ("Havildar Thapa", "There they are, on the slope. Let them come close."),
    ("Lt. Sameer Rao", "This time they are on the lower trail as well. That is yours, Thapa."),
    ("Havildar Thapa", "This is the big one. Nobody leaves his place."),
    ("Sepoy Rawat", "They are on my side. I see them."),
    ("Havildar Thapa", "Breathe. Load your magazines. They will come again."),
    ("Sepoy Rawat", "When we go home I will take this rope to Negi bhai’s mother. She never had one."),
    ("Havildar Thapa", "She will be out on the cliff with it the next morning."),
    ("Havildar Thapa", "What is the date, Arjun?"),
    ("Sepoy Arjun Singh", "The seventh, ustad. Since midnight."),
    ("Havildar Thapa", "Eleven days to the bus, then."),
    ("Lt. Sameer Rao", "Thapa? Your gun has stopped."),
    ("Havildar Thapa", "It is nothing. The belt was stuck."),
    ("Havildar Thapa", "Count. Rao sahib? … Arjun?"),
    ("Sepoy Arjun Singh", "Here, ustad. Both of us."),
    ("Havildar Thapa", "Rawat? … Rawat."),
    ("Lt. Sameer Rao", "He did not leave his place."),
    ("Havildar Thapa", "Pauri, in Garhwal. A mother and two sisters. I will write to them."),
    ("Havildar Thapa", "Arjun. The last box of belts is by the stove. Bring it to me."),
    ("Havildar Thapa", "Closer. … There."),
    ("Lt. Sameer Rao", "13 JAK Rifles go along the ledge now. There are two bunkers at this end. One fires into their side, and the other one down at us. We have to be up there first."),
    ("Havildar Thapa", "More coming up the lower trail. You and Rao sahib take the ledge. I will hold the gun here."),
    ("Sepoy Arjun Singh", "Havildar sahib — come with us!"),
    ("Sepoy Arjun Singh", "You said it yourself. Never be alone up here."),
    ("Havildar Thapa", "I am not alone. They are all in the book."),
    ("Lt. Sameer Rao", "We will be back before that belt is empty."),
    ("Havildar Thapa", "Go. Somebody has to keep this saddle shut."),
    ("Lt. Sameer Rao", "Negi’s rope. Rawat carried it this far."),
    ("Lt. Sameer Rao", "Keep under the rock while I put it up. That gun cannot see us here."),
    ("Lt. Sameer Rao", "The near one is firing into the saddle, at Thapa. That one first."),
    ("Lt. Sameer Rao", "That is 13 JAK Rifles. The ledge is clear, from the top to here."),
    ("Lt. Sameer Rao", "Captain Batra led them along here. He had a fever, and he asked to go all the same. They are carrying him down now."),
    ("Sepoy Arjun Singh", "Sher Shah."),
    ("Lt. Sameer Rao", "Listen. … The gun has stopped."),
    ("Sepoy Arjun Singh", "Ustad?"),
    ("Lt. Sameer Rao", "Go to him. I will bring the stretcher."),
    ("Havildar Thapa", "Leave the bag, Arjun. Sit down."),
    ("Sepoy Arjun Singh", "You were hit before we left. The belt was never stuck."),
    ("Havildar Thapa", "You would not have gone."),
    ("Havildar Thapa", "Nobody came past me."),
    ("Havildar Thapa", "Here, Arjun… my notebook of names. Keep it going. Don't let any of them become just a number."),
    ("Havildar Thapa", "Imran is not in it yet. I could not do it. You write him."),
    ("Havildar Thapa", "The bus is on the eighteenth. You will have to find it yourself."),
    ("Sepoy Arjun Singh", "Rao sahib. Me. And you. … That is three, ustad. I count three."),
    ("Lt. Sameer Rao", "That light is ours. Use it."),
    ("Lt. Sameer Rao", "It holds. Come up, Arjun."),
    ("Lt. Sameer Rao", "Listen. Thapa is still firing. As long as we hear that gun, the saddle is shut."),
    ("Havildar Thapa", "Slowly, Arjun. There is nobody left to run from."),

    # Extra 1: The Borrowed Uniform
    ("Sepoy Arjun Singh", "A sketch of Tiger Hill. Guns on three sides, and very little above the cliff."),
    ("Sepoy Arjun Singh", "A roll of names, with numbers and villages. Northern Light Infantry. These are soldiers, all of them."),
    ("Sepoy Arjun Singh", "A fire plan. Every mortar they have, and all of them are laid on our base."),
    ("Major Kabir Sen", "On the seventeenth our aircraft burned their great store at Muntho Dhalo. Since then they keep their shells in there, where no bomb can reach them."),
    ("Major Kabir Sen", "Those are our own tunnels. We cut them years ago, for a road that was never finished. One mouth in front, and one at the back."),
    ("Lt. Sameer Rao", "They stop every man at the gate, sir. And on this leg I cannot go with him."),
    ("Major Kabir Sen", "They look at a coat, and they ask for a word. The men in there are gunners from the Punjab. Their Punjab. I need somebody who talks the way they do."),
    ("Sepoy Arjun Singh", "My grandfather came from Lahore, sir. At home we still talk like him."),
    ("Major Kabir Sen", "If they take you in that coat, the Geneva Convention will not protect you. So this is not an order. I am asking."),
    ("Sepoy Arjun Singh", "Yes, sir. What do I look for?"),
    ("Major Kabir Sen", "Names, numbers, plans. They tell the world that none of their soldiers are here. Then see to it that those shells never leave the hill."),
    ("Imran", "Arjun, one thing from a radio man. Every command room has a telephone. Find the wire, follow the wire."),
    ("Havildar Thapa", "Negi and I go round to the back. Come out on that side, and come out quickly."),
    ("Lt. Sameer Rao", "He walks alone, down by the rocks. Stay low and come from behind."),
    ("Sepoy Arjun Singh", "A pay book, sewn into the lining. Rashid."),
    ("Sepoy Arjun Singh", "They are told to carry no papers. He kept his name all the same."),
    ("Sepoy Arjun Singh", "Walk slowly. Stand straight. Do not think about him now."),
    ("Enemy Guard", "Halt. You are early, Rashid. What is the word?"),
    ("Enemy Guard", "Go in, the tea is hot. Keep away from the captain. He has not smiled since the final."),
    ("Enemy Guard", "Have you lost your tongue? What is wrong with you tonight?"),
    ("Enemy Guard", "That was yesterday’s word. What is wrong with you tonight?"),
    ("Sepoy Arjun Singh", "Three hours in that wind, brother. I have forgotten my own name."),
    ("Enemy Guard", "Get inside, then. But I am writing this down."),
    ("Sepoy Arjun Singh", "That is the captain, on his round. He knows his men, and I am not one of them. Keep behind him."),
    ("Enemy Guard", "Rashid! Shut the door, you are letting the cold in."),
    ("Enemy Guard", "Wait. That is my brother’s scarf. Where is my brother?"),
    ("Sepoy Arjun Singh", "Down by the rocks. He is not well."),
    ("Enemy Guard", "Our mother made that scarf. He does not give it to anybody."),
    ("Enemy Operator", "Headquarters! One of theirs is in here! He is wearing our uniform!"),
    ("Enemy HQ (Radio)", "[STATIC] Understood, Depot Nine. Shut the doors. A company is on its way to you."),
    ("Sepoy Arjun Singh", "Your brother is down by the rocks. … I am sorry."),
    ("Sepoy Arjun Singh", "That is enough of this coat. From here on I am myself."),
    ("Sepoy Arjun Singh", "They have shut the door behind me. Three tunnels. Follow the wire, Imran said."),
    ("Sepoy Arjun Singh", "On the thirteenth shells fell in Kargil while the Prime Minister was there. This time it is General Khanna. Our base, six in the morning."),
    ("Sepoy Arjun Singh", "Without shells it is only paper."),
    ("Sepoy Arjun Singh", "The hatch at the back. Thapa is on the other side of it."),
    ("Havildar Thapa", "Arjun! Get down!"),
    ("Havildar Thapa", "Look at me. Are you hurt?"),
    ("Sepoy Arjun Singh", "No, ustad. … There were men asleep in there."),
    ("Havildar Thapa", "I know. Do not count theirs tonight. You will do it later, by yourself."),
    ("Sepoy Arjun Singh", "They know about General Khanna. He lands at six, and everything they have is laid on our base."),
    ("Havildar Thapa", "Then be tired while you walk. Up."),
    ("Enemy Guard", "Who is that, down by the rocks?"),
    ("Enemy Sentry", "Chinar. It is only me. Three hours now."),
    ("Sepoy Arjun Singh", "No telephone wire on these walls. This is the long way round."),
    ("Sepoy Arjun Singh", "Red telephone wire. Good man, Imran."),

    # Extra 2: The General's Cap
    ("Havildar Thapa", "There, on the ridge. They come down behind their own bombs. Take the heavy gun, Arjun."),
    ("Lt. Sameer Rao", "A second company, and they have brought machine guns. Short bursts, or the barrel will not last."),
    ("Havildar Thapa", "Here they come again. Let them get close, and then do not stop."),
    ("Imran (Radio)", "[STATIC] The two Bofors behind you are ready. Show them the place, Arjun."),
    ("Lt. Sameer Rao", "Load again, and pour water on that barrel. They have not finished."),
    ("Imran (Radio)", "[STATIC] Cheetah, do not land here. They know about your passenger. Do you hear me? Do not land."),
    ("Cheetah Pilot (Radio)", "[STATIC] You are breaking up, base. I have your smoke. Coming in."),
    ("Major Kabir Sen", "They know the hour, sir, and they know it is you. Every mortar they have left is laid on this helipad."),
    ("Major General Khanna", "If my men can sit under those guns every day, Major, I can visit them for an hour."),
    ("Lt. Sameer Rao", "Mortars! Get that helicopter off the ground!"),
    ("Major Kabir Sen", "Arjun, take the general to the bunker. Go!"),
    ("Major General Khanna", "Do not stand here guarding me. Your friends need you at that wall."),
    ("Major Kabir Sen", "You burned most of their shells last night, Arjun. What is left is enough for one morning."),
    ("Imran (Radio)", "[STATIC] They are going back over the ridge. But they are still talking, sir. The next company is on its way down."),
    ("Lt. Sameer Rao", "Their observer sits up there with a radio. Whatever drives out of here, or flies out of here, he puts the mortars on it."),
    ("Major General Khanna", "Then I stay, and somebody gives me a rifle. The first helicopter that gets through is for your wounded."),
    ("Major Kabir Sen", "As long as you are here they will keep coming, sir. I cannot hold this base three more times."),
    ("Major Kabir Sen", "It is seven in the morning, Arjun. They will be here in two minutes."),
    ("Lt. Sameer Rao", "They have the range of that helipad to the metre. They need one bomb."),
    ("Sepoy Arjun Singh", "They have never seen his face, sir. Last night they looked at my coat and let me in. Nobody looked at me."),
    ("Sepoy Arjun Singh", "That man up there is waiting for a car, a flag and a cap with a red band. We could send him those, with nobody inside."),
    ("Havildar Thapa", "The road falls away straight from the gate. Let the brake off, and the car goes by itself."),
    ("Major Kabir Sen", "And the general?"),
    ("Sepoy Arjun Singh", "Down the gully, sir. The porters go up and down it all day with their loads. Nobody shoots at a load of rice from a mile away."),
    ("Major General Khanna", "Will you lend me your cap, brother? And your load."),
    ("Porter", "The load is heavy, sahib."),
    ("Major General Khanna", "Good. Then I will walk the way you do."),
    ("Lt. Sameer Rao", "I stay with the guns, sir. My leg can stand. It cannot walk that far."),
    ("Havildar Thapa", "You see to the car, Arjun. I will see to the general."),
    ("Imran (Radio)", "[STATIC] All stations, our visitor is leaving by road. I say again, by road. Keep it clear for him."),
    ("Enemy Observer (Radio)", "[STATIC] One car on the road, with a flag. A man with a red band on his cap. All mortars on the road."),
    ("Enemy Observer (Radio)", "[STATIC] The car is burning. Nobody got out. Stop firing."),
    ("Major General Khanna", "There would have been a driver in that car. … Good. Now show me how I should walk."),
    ("Sepoy Arjun Singh", "Not so straight, sir. He has carried loads since he was a boy."),
    ("Porter", "Look at your feet, sahib. We never look up."),
    ("Havildar Thapa", "Down the gully, and keep together. From far away we are two soldiers and a porter."),
    ("Cheetah Pilot (Radio)", "[STATIC] I was told to look for a general. I see two soldiers, a stretcher and two porters."),
    ("Major General Khanna", "He goes in first. I can sit on the floor."),
    ("Major General Khanna", "Your cap. Thank you. … What is your name?"),
    ("Porter", "Stanzin, sahib. From Hanu."),
    ("Major General Khanna", "Thirty-one years in uniform, Stanzin, and this morning nobody up here looked at me. Is it always like that?"),
    ("Porter", "Every day, sahib."),
    ("Major General Khanna", "Does anybody up here write down their names?"),
    ("Havildar Thapa", "I do, sahib. He is the twelfth."),
    ("Sepoy Arjun Singh", "I have walked past him every morning for a month, ustad. I never asked him his name."),
    ("Havildar Thapa", "Then ask the others. They come up again tonight."),
    ("Havildar Thapa", "Bomb! Leave the gun, Arjun, move!"),
    ("Havildar Thapa", "Three men ahead, searching the gully. They will want to see his load. Smoke or bullets, Arjun?"),
    ("Enemy HQ (Radio)", "[STATIC] There was nobody in the car. He is on foot. Search the gully, and look at every face."),
    ("Major General Khanna", "So now they look."),
    ("Imran (Radio)", "[STATIC] The Cheetah is on its way to you. Less than a minute. Keep that landing ground clear."),
    ("Major General Khanna", "There is a letter in the pocket. Give me that first."),
    ("Sepoy Arjun Singh", "Under the coat they will do for shoulders. From the ridge, at least."),

    # Epilogue
    ("Sepoy Arjun Singh", "Rest easy, Imran. Rest easy, Havildar sahib."),
    ("Priya (Note)", "Arjun. You said you would be here for the wedding, and I kept a chair for you until the end. That was five days ago."),
    ("Priya (Note)", "I live at the other house now. The sweets are for you. I told Mother they were for the neighbours, or there would be none left."),
    ("Sepoy Arjun Singh", "I had two other houses to go to first. Imran’s mother would not take the ten rupees. She made me sit down and eat."),
    ("Sepoy Arjun Singh", "And Thapa’s wife asked me only one thing. Was he alone? I told her no. He had all of them with him, in the book."),
    ("Sepoy Arjun Singh", "I promised I would be home for the wedding. At least I brought their names back."),

    # Any chapter
    ("Havildar Thapa", "That one has a radio. Stop him before he calls for more men."),
    ("Lt. Sameer Rao", "That one has a radio. Stop him before he calls for more men."),
    ("Havildar Thapa", "You are hit. Stay down, Arjun. I have put smoke in front of you."),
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
