"""Record the spoken lines with Google Cloud's Indian English voices (Chirp 3: HD).

The lines come from LINES in generate-voices.py and the people from voice-cast.json.
Writes assets/voice/*.mp3 and manifest.json. Lines that are already recorded are skipped,
so running it again only records what is new or changed.

Needs:  pip install numpy scipy soundfile
Key:    ~/google-tts-key.txt, else .secrets/keys.txt, or --key-file. The home folder is safer:
        a local web server also serves what is in the game folder.
Run:    python scripts/generate-voices-google.py --dry-run
        python scripts/generate-voices-google.py
        python scripts/generate-voices-google.py --who thapa --limit 3 --out some/folder

Google gives 1,000,000 characters a month free for these voices and charges after that.
The script stops long before: see MONTHLY_CAP.
"""
import argparse
import base64
import hashlib
import importlib.util
import io
import json
import re
import sys
import threading
import time
import types
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from math import gcd
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parent.parent
VOICE_DIR = ROOT / "assets" / "voice"
URL = "https://texttospeech.googleapis.com/v1/text:synthesize"
RATE = 24000
LONGEST_PAUSE = 0.9

# A fifth of the free million. Counted in USAGE_FILE before each request, failed ones included.
MONTHLY_CAP = 200_000
HOME_KEY = Path.home() / "google-tts-key.txt"
USAGE_FILE = Path.home() / "google-tts-usage.json"

ACCENT = "en-IN"

# who (from voice-cast.json): Google voice, pace, pitch.
# Everybody sounds different. Pace and pitch stay at 1: changing them makes a voice less natural.
CAST = {
    "thapa": ("Algenib", 1.0, 1.0),
    "arjun": ("Iapetus", 1.0, 1.0),
    "rao": ("Charon", 1.0, 1.0),
    "imran": ("Puck", 1.0, 1.0),
    "joseph": ("Umbriel", 1.0, 1.0),
    "negi": ("Orus", 1.0, 1.0),
    "sen": ("Algieba", 1.0, 1.0),
    "khanna": ("Sadaltager", 1.0, 1.0),
    "hq": ("Schedar", 1.0, 1.0),
    "shepherd": ("Enceladus", 1.0, 1.0),
    "cheetah": ("Zubenelgenubi", 1.0, 1.0),
    "rawat": ("Achird", 1.0, 1.0),
    "guns": ("Fenrir", 1.0, 1.0),
    "stanzin": ("Alnilam", 1.0, 1.0),
    "enemyDoorGuard": ("Rasalgethi", 1.0, 1.0),
    "enemyBrother": ("Sadachbia", 1.0, 1.0),
    "priya": ("Sulafat", 1.0, 1.0),
    # Google has 16 Indian men and the game 24. These eight say ten lines between them, so each is made
    # from a voice of another mission, set higher or lower.
    "driver": ("Rasalgethi", 1.0, 0.92),
    "porter": ("Enceladus", 1.0, 0.92),
    "chetak": ("Sadachbia", 1.0, 1.07),
    "enemySoldier": ("Fenrir", 1.0, 0.93),
    "enemyOperator": ("Achird", 1.0, 1.08),
    "enemySentry": ("Umbriel", 1.0, 1.06),
    "enemyHq": ("Schedar", 1.0, 0.9),
    "enemyObserver": ("Orus", 1.0, 1.08),
}

# Written one way on screen, said another way.
SAY = [
    (r"O\+", "O positive"),
    (r"\bMi-17\b", "M.I. seventeen"),
    (r"\b5140\b", "fifty-one forty"),
    (r"\b4875\b", "forty-eight seventy-five"),
    (r"\b13 JAK\b", "Thirteen Jack"),
    (r"\b4 Jat\b", "Four Jaat"),
    (r"\b18 Grenadiers\b", "Eighteen Grenadiers"),
    (r"\b8 Sikh\b", "Eight Sikh"),
    (r"[—…]\s*$", "..."),
]

# How people say it. Only what is spoken changes; the subtitle keeps the written words.
SHORT = [
    (r"\b(I) am(?= [a-z])", r"\1'm"),
    (r"\b(You|We|They|you|we|they) are(?= [a-z])", r"\1're"),
    (r"\b(He|She|It|That|There|What|Where|he|she|it) is(?= (?!it\b|he\b|she\b)[a-z])", r"\1's"),
    (r"\b(I|You|We|They|you|we|they) will(?= [a-z])", r"\1'll"),
    (r"\b(He|She|It|he|she|it) will(?= [a-z])", r"\1'll"),
    (r"\b(I|You|We|They|you|we|they) have(?= (?:been|got|seen|put|never|forgotten|come|done|made|heard|found|lost)\b)", r"\1've"),
    (r"\b([Dd]o|[Dd]oes|[Dd]id|[Ii]s|[Aa]re|[Ww]as|[Ww]ere|[Hh]as|[Hh]ave|[Cc]ould|[Ww]ould|[Ss]hould) not(?= [a-z])", r"\1n't"),
    (r"\b([Cc])annot(?= [a-z])", r"\1an't"),
    (r"\b([Ww])ill not(?= [a-z])", r"\1on't"),
]

# Names and words the voices would guess at, in IPA as the American voices take it.
# British ones drop the r at the end of a syllable. The Indian voices know these words and refuse this spelling.
IPA = {
    "ustad": "ʊsˈtɑːd", "sahib": "ˈsɑːb", "bhai": "ˈbɑːiː", "Arjun": "ˈɑːrdʒʊn", "Thapa": "ˈtɑːpə",
    "Havildar": "ˈhʌvɪldɑːr", "Naik": "ˈnaɪk", "Imran": "ɪmˈrɑːn", "Negi": "ˈneɪɡi", "Rawat": "ˈrɑːwət",
    "Khanna": "ˈkɑːnə", "Batra": "ˈbɑːtrə", "Rashid": "rəˈʃiːd", "Garhwal": "ɡərˈwɑːl", "Kargil": "ˈkɑːrɡɪl",
    "Dras": "ˈdrɑːs", "Tololing": "ˈtoʊloʊlɪŋ", "Kaksar": "ˈkɑːksər", "Jubbar": "ˈdʒʊbər", "Jaat": "ˈdʒɑːt",
    "Rajputana": "ˌrɑːdʒpʊˈtɑːnə", "Punjab": "pʌnˈdʒɑːb", "Chetak": "ˈtʃeɪtək", "Bofors": "ˈboʊfɔːrz",
}


def ipa_for(word, accent):
    ipa = IPA[word]
    if accent == "en-GB":
        ipa = re.sub(r"(ɑː|ɔː|ə)r(?=[^aeiouɑɔəɪʊʌː]|$)", r"\1", ipa)
        ipa = re.sub(r"i$", "iː", ipa.replace("r", "ɹ").replace("oʊ", "əʊ"))
    return ipa


def speakable(text, tts_text):
    """The written line, as it should be said: numbers, short forms and pauses."""
    hurried = "!" in text
    for pattern, said in SAY:
        text = re.sub(pattern, said, text)
    if not hurried:
        text = re.sub(r"\s*[—…]\s*(?=\w)", " [pause] ", text)
    text = tts_text(text.replace("’", "'"))
    for pattern, said in SHORT:
        text = re.sub(pattern, said, text)
    if not hurried:
        # A breath after a full sentence, not after one or two words ("Yes, sir. ...").
        text = re.sub(r"((?:\S+ ){3,}\S+[.?]) (?=[A-Z])", r"\1 [pause short] ", text)
    return re.sub(r"\s+", " ", text).strip()


def load_lines():
    # That script imports edge_tts at the top; it is not needed to read the lines.
    sys.modules.setdefault("edge_tts", types.ModuleType("edge_tts"))
    spec = importlib.util.spec_from_file_location("edge_voices", ROOT / "scripts" / "generate-voices.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_people():
    """(speaker, text) -> who. Lines named in the cast file go first, the rest to the other person."""
    voices = json.loads((ROOT / "scripts" / "voice-cast.json").read_text(encoding="utf-8"))["voices"]
    by_line, by_name = {}, {}
    for who, v in voices.items():
        for speaker in v["speakers"]:
            if v.get("lines"):
                by_line.update({(speaker, text): who for text in v["lines"]})
            else:
                by_name[speaker] = who
    return lambda speaker, text: by_line.get((speaker, text)) or by_name[speaker]


class Budget:
    def __init__(self):
        self.lock = threading.Lock()
        self.month = datetime.now(timezone.utc).strftime("%Y-%m")
        self.used = json.loads(USAGE_FILE.read_text()) if USAGE_FILE.exists() else {}

    @property
    def spent(self):
        return self.used.get(self.month, 0)

    def take(self, chars):
        with self.lock:
            if self.spent + chars > MONTHLY_CAP:
                raise SystemExit(f"Stopped: {MONTHLY_CAP:,} characters this month is the limit set in this script.")
            self.used[self.month] = self.spent + chars
            USAGE_FILE.write_text(json.dumps(self.used))


def request_audio(key, budget, text, voice, rate, accent):
    said = [{"phrase": w, "phoneticEncoding": "PHONETIC_ENCODING_IPA", "pronunciation": ipa_for(w, accent)}
            for w in IPA if accent != "en-IN" and re.search(rf"\b{w}\b", text)]
    sound = {"audioEncoding": "LINEAR16", "sampleRateHertz": RATE}
    if abs(rate - 1) > 0.005:
        sound["speakingRate"] = round(rate, 3)
    body = json.dumps({
        "input": {"markup": text, **({"customPronunciations": {"pronunciations": said}} if said else {})},
        "voice": {"languageCode": accent, "name": f"{accent}-Chirp3-HD-{voice}"},
        "audioConfig": sound,
    }).encode("utf-8")
    for attempt in range(5):
        budget.take(len(text))
        req = urllib.request.Request(URL, body, {"Content-Type": "application/json", "X-Goog-Api-Key": key})
        try:
            with urllib.request.urlopen(req, timeout=90) as res:
                wav = base64.b64decode(json.load(res)["audioContent"])
            return sf.read(io.BytesIO(wav), dtype="float32")[0]
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503) or attempt == 4:
                raise RuntimeError(f"{e.code}: {e.read().decode('utf-8', 'replace')[:400]}") from None
        except (urllib.error.URLError, TimeoutError):
            if attempt == 4:
                raise
        time.sleep(4 * 2 ** attempt)


def finish(x, pitch):
    """Change the pitch, cut the silence at both ends and bring every voice to the same loudness."""
    if pitch != 1.0:
        # Fewer samples = higher voice. It also gets shorter, which the requested pace allowed for.
        up, down = 100, round(100 * pitch)
        x = resample_poly(x, up // gcd(up, down), down // gcd(up, down))
    loud = np.flatnonzero(np.abs(x) > 0.01)
    if not len(loud):
        raise RuntimeError("the clip is silent")
    x = x[max(0, loud[0] - int(0.05 * RATE)):loud[-1] + int(0.18 * RATE)]
    # Now and then a voice stops for much too long in the middle of a line.
    loud = np.flatnonzero(np.abs(x) > 0.01)
    for i in np.flatnonzero(np.diff(loud) > LONGEST_PAUSE * RATE)[::-1]:
        keep = int(LONGEST_PAUSE * RATE / 2)
        x = np.concatenate([x[:loud[i] + keep], x[loud[i + 1] - keep:]])
    frames = x[:len(x) // 480 * 480].reshape(-1, 480)
    level = np.sqrt((frames ** 2).mean(axis=1))
    speech = np.sqrt((level[level > level.max() * 0.1] ** 2).mean())
    x = x * min(0.11 / speech, 0.95 / np.abs(x).max())
    fade = min(len(x), int(0.01 * RATE))
    x[-fade:] *= np.linspace(1, 0, fade)
    return x.astype("float32")


def main():
    p = argparse.ArgumentParser(description="Record the spoken lines with Google Cloud voices.")
    p.add_argument("--key-file", type=Path, 
                   default=HOME_KEY if HOME_KEY.exists() else ROOT / ".secrets" / "keys.txt")
    p.add_argument("--who", action="append", choices=sorted(CAST), help="only this person (can be repeated)")
    p.add_argument("--accent", default=ACCENT, choices=["en-US", "en-GB", "en-IN"])
    p.add_argument("--limit", type=int, help="only the first N lines of each person")
    p.add_argument("--out", type=Path, default=VOICE_DIR, help="another folder, to listen before using them")
    p.add_argument("--dry-run", action="store_true", help="show what would be recorded, send nothing")
    args = p.parse_args()

    source, who_says = load_lines(), load_people()
    args.out.mkdir(parents=True, exist_ok=True)
    jobs, wanted, count = [], {}, {}
    for speaker, text in source.LINES:
        who = who_says(speaker, text)
        if args.who and who not in args.who:
            continue
        count[who] = count.get(who, 0) + 1
        if args.limit and count[who] > args.limit:
            continue
        spoken = speakable(text, source.tts_text)
        voice, pace, pitch = CAST[who]
        tag = hashlib.sha1(f"{speaker}|{spoken}|{voice}|{pace}|{pitch}|{args.accent}".encode("utf-8")).hexdigest()[:10]
        path = args.out / f"{who.lower()}_{tag}.mp3"
        wanted[source.norm_key(speaker, text)] = path
        if not path.exists():
            jobs.append((path, spoken, voice, pace, pitch))

    budget = Budget()
    chars = sum(len(j[1]) for j in jobs)
    print(f"{len(wanted)} lines, {len(jobs)} to record, {chars:,} characters. "
          f"This month so far: {budget.spent:,} of {MONTHLY_CAP:,} (free: 1,000,000).")
    if args.dry_run or not wanted:
        return
    if budget.spent + chars > MONTHLY_CAP:
        raise SystemExit("That is over the limit set in this script. Nothing was sent.")

    if jobs:
        found = re.search(r"AIza[\w-]{35}", args.key_file.read_text(encoding="utf-8-sig"))
        if not found:
            raise SystemExit(f"No Google API key in {args.key_file}")
        key = found.group(0)

    def record(job):
        path, spoken, voice, pace, pitch = job
        try:
            audio = finish(request_audio(key, budget, spoken, voice, pace / pitch, args.accent), pitch)
            part = path.with_suffix(".part")
            sf.write(part, audio, RATE, format="MP3", subtype="MPEG_LAYER_III",
                     bitrate_mode="VARIABLE", compression_level=0.6)
            part.replace(path)
            return None
        except Exception as e:
            return f"{path.name}: {spoken[:60]} -> {e}"

    with ThreadPoolExecutor(8) as pool:
        errors = [e for e in pool.map(record, jobs) if e]
    for e in errors:
        print("FAILED", e)

    # The manifest keeps the old clip of a line until the new one exists.
    manifest_path = args.out / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    manifest.update({k: f"assets/voice/{f.name}" for k, f in wanted.items() if f.exists()})
    if args.out.resolve() == VOICE_DIR and not args.who and not args.limit:
        lines = {source.norm_key(s, t) for s, t in source.LINES}
        manifest = {k: v for k, v in manifest.items() if k in lines}
        if not errors:
            used = {Path(v).name for v in manifest.values()}
            for old in VOICE_DIR.glob("*.mp3"):
                if old.name not in used:
                    old.unlink()
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    size = sum(f.stat().st_size for f in args.out.glob("*.mp3")) / 1e6
    print(f"Recorded {len(jobs) - len(errors)}, failed {len(errors)}. {len(manifest)} lines in the manifest, "
          f"{size:.1f} MB. This month: {budget.spent:,} characters.")
    if errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
