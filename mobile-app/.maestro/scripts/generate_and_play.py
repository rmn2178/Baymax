#!/usr/bin/env python3
"""
Generate TTS audio and play through system output → BlackHole → emulator mic.

Usage:
  python3 generate_and_play.py "Hello BAYMAX what time is it"
  python3 generate_and_play.py "I love this" --delay 2

Prerequisites:
  - pip install gTTS
  - BlackHole 2ch installed
  - System output set to Multi-Output Device (BlackHole + speakers)
  - Emulator: Virtual microphone uses host audio input = ON
"""
import sys
import os
import subprocess
import tempfile
import time

def main():
    if len(sys.argv) < 2:
        print("Usage: python3 generate_and_play.py 'text' [--delay seconds]")
        sys.exit(1)

    text = sys.argv[1]
    delay = 0

    if "--delay" in sys.argv:
        idx = sys.argv.index("--delay")
        if idx + 1 < len(sys.argv):
            delay = float(sys.argv[idx + 1])

    if delay > 0:
        time.sleep(delay)

    # Try gTTS first (better quality), fall back to macOS `say`
    tmp_dir = tempfile.mkdtemp()

    try:
        from gtts import gTTS
        mp3_path = os.path.join(tmp_dir, "speech.mp3")
        tts = gTTS(text=text, lang='en', slow=False)
        tts.save(mp3_path)
        # Play in background via afplay
        proc = subprocess.Popen(
            ["afplay", mp3_path],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL
        )
        print(f"[gTTS] Playing: '{text}' (pid={proc.pid})")
    except ImportError:
        # Fallback to macOS say
        aiff_path = os.path.join(tmp_dir, "speech.aiff")
        subprocess.run(
            ["say", "-o", aiff_path, "--data-format=LEF32@22050", text],
            check=True,
            timeout=10
        )
        proc = subprocess.Popen(
            ["afplay", aiff_path],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL
        )
        print(f"[say] Playing: '{text}' (pid={proc.pid})")

if __name__ == "__main__":
    main()
