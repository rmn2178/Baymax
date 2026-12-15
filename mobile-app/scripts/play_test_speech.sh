#!/bin/bash
# Play test speech through system audio output (BlackHole 2ch → emulator mic)
cd "$(dirname "$0")"
python3 generate_and_play.py "Find recipes for chocolate cake" &
