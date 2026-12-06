"""Render classgyeol's prepared Korean dialogue with Supertonic 3.

Pass the downloaded Supertonic 3 assets directory. Install the official
Supertonic py/helper.py on PYTHONPATH, onnxruntime and numpy, and ffmpeg on PATH.
Only the dialogue authored in public/classgyeol/data.js is synthesized.
"""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from helper import load_text_to_speech, load_voice_style


ROOT = Path(__file__).resolve().parent.parent
PROFILES = {
    "hamster": ("F1", 1.02), "elephant": ("M1", 0.98),
    "rabbit": ("F2", 1.04), "dog": ("M2", 1.04), "cat": ("F3", 1.0),
    "penguin": ("M3", 1.0), "fox": ("F4", 1.03), "panda": ("M4", 1.0),
    "bear": ("M5", 0.98), "chick": ("F5", 1.04),
}
SOFT_LINES = {"leftOut", "upset", "listen", "listening", "takeTime", "unsure", "skip", "voiceHelp"}
DIALOGUE = """
globalThis.window = globalThis;
await import('./public/classgyeol/data.js');
const { topics, voiceLines } = window.ClassGyeolData;
console.log(JSON.stringify(Object.fromEntries(topics.map(t => [t.id, voiceLines(t)]))));
"""


def phrasing(friend, key, line):
    if key in ("listen", "leftOut") or (friend == "hamster" and key == "opening"):
        return line.replace(". ", ". <breath> ", 1)
    return line


def render(args):
    lines = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", DIALOGUE], text=True, cwd=ROOT
    ))
    tts = load_text_to_speech(str(args.assets / "onnx"))
    np.random.seed(42)
    for friend in args.friends or lines:
        preset, pace = PROFILES[friend]
        style = load_voice_style([str(args.assets / "voice_styles" / (preset + ".json"))])
        output = ROOT / "public/classgyeol/assets/voices" / friend
        output.mkdir(parents=True, exist_ok=True)
        for key, line in lines[friend].items():
            if args.lines and key not in args.lines:
                continue
            speed = pace - (0.035 if key in SOFT_LINES else 0)
            wav, duration = tts(phrasing(friend, key, line), "ko", style, 10, speed)
            samples = wav[0, :int(tts.sample_rate * duration[0].item())]
            if len(samples) < tts.sample_rate * 0.3 or np.max(np.abs(samples)) < 0.035:
                raise ValueError(f"No audible speech in {friend}/{key}")
            # Keep a working clip available if rendering or encoding is interrupted.
            with tempfile.TemporaryDirectory(dir=output) as tmp:
                encoded = Path(tmp) / (key + ".mp3")
                subprocess.run([
                    args.ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "f32le",
                    "-ar", str(tts.sample_rate), "-ac", "1", "-i", "pipe:0",
                    "-map_metadata", "-1", "-af", "equalizer=f=3200:t=q:w=0.9:g=-1.3,loudnorm=I=-19:TP=-2:LRA=8",
                    "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", str(encoded),
                ], input=samples.astype("<f4").tobytes(), check=True)
                encoded.replace(output / encoded.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assets", type=Path)
    parser.add_argument("--friends", nargs="+", choices=PROFILES)
    parser.add_argument("--lines", nargs="+", help="Render only the named dialogue lines")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    render(parser.parse_args())
