#!/usr/bin/env python3
"""
Generate speech audio via gTTS and play it through the system's audio output.
When BlackHole 2ch is set as system output, this routes to the emulator's virtual mic.

Usage: python3 generate_and_play.py "Hello world this is a test"
"""
import sys
import platform
import subprocess
import os

def main():
    if len(sys.argv) < 2:
        print("Usage: python3 generate_and_play.py 'text to speak'")
        sys.exit(1)

    text = sys.argv[1]
    output_file = "/tmp/baymax_tts_test.mp3"
    
    print(f"[TTS] Generating speech: '{text}'")
    
    from gtts import gTTS
    tts = gTTS(text=text, lang='en')
    tts.save(output_file)
    print(f"[TTS] Saved to {output_file}")
    
    # Play through system audio output (should be BlackHole 2ch)
    if platform.system() == "Darwin":
        print("[TTS] Playing via afplay (macOS)...")
        # Play in foreground so we know when it finishes
        proc = subprocess.Popen(["afplay", output_file])
        proc.wait()
        print("[TTS] Playback complete")
    elif platform.system() == "Windows":
        os.system(f"start /B ffplay -nodisp -autoexit {output_file}")
    else:
        subprocess.Popen(["aplay", output_file])
    
if __name__ == "__main__":
    main()
