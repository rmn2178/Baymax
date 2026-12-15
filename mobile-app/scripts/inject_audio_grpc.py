#!/usr/bin/env python3
"""
Inject audio into the Android emulator's microphone via gRPC.
Uses the emulator_controller.proto injectAudio RPC.

Usage: python3 inject_audio_grpc.py <wav_file_or_text>
  If argument ends with .wav, injects the WAV file directly.
  Otherwise, generates TTS from the text and injects it.
"""
import sys
import os
import struct
import time
import wave
import subprocess
import grpc

# Generate Python gRPC stubs from emulator proto
EMULATOR_DIR = os.path.expanduser("~/Library/Android/sdk/emulator/lib")
PROTO_FILE = os.path.join(EMULATOR_DIR, "emulator_controller.proto")

# Generate stubs if needed
STUB_DIR = "/tmp/emu_grpc_stubs"
os.makedirs(STUB_DIR, exist_ok=True)
sys.path.insert(0, STUB_DIR)

try:
    import emulator_controller_pb2
    import emulator_controller_pb2_grpc
except ImportError:
    print("Generating gRPC stubs...")
    import grpc_tools
    GRPC_PROTO_DIR = os.path.join(os.path.dirname(grpc_tools.__file__), "_proto")
    from grpc_tools import protoc
    protoc.main([
        "grpc_tools.protoc",
        f"--proto_path={EMULATOR_DIR}",
        f"--proto_path={GRPC_PROTO_DIR}",
        f"--python_out={STUB_DIR}",
        f"--grpc_python_out={STUB_DIR}",
        PROTO_FILE,
    ])
    import emulator_controller_pb2
    import emulator_controller_pb2_grpc
    print("Stubs generated OK")

GRPC_PORT = 8554  # Default emulator gRPC port

class _AuthInterceptor(grpc.UnaryUnaryClientInterceptor, grpc.StreamUnaryClientInterceptor):
    def __init__(self, metadata):
        self._metadata = metadata
    
    def _add_metadata(self, client_call_details):
        metadata = list(client_call_details.metadata or []) + self._metadata
        return grpc._interceptor._ClientCallDetails(
            client_call_details.method, client_call_details.timeout,
            metadata, client_call_details.credentials,
            client_call_details.wait_for_ready, client_call_details.compression
        )
    
    def intercept_unary_unary(self, continuation, client_call_details, request):
        return continuation(self._add_metadata(client_call_details), request)
    
    def intercept_stream_unary(self, continuation, client_call_details, request_iterator):
        return continuation(self._add_metadata(client_call_details), request_iterator)

def text_to_wav(text: str, output_path: str):
    """Generate WAV from text using gTTS + ffmpeg."""
    mp3_path = output_path.replace(".wav", ".mp3")
    from gtts import gTTS
    tts = gTTS(text=text, lang='en')
    tts.save(mp3_path)
    # Convert to 16kHz mono 16-bit WAV
    subprocess.run([
        "ffmpeg", "-y", "-i", mp3_path,
        "-ar", "16000", "-ac", "1", "-sample_fmt", "s16",
        output_path
    ], capture_output=True)
    os.unlink(mp3_path)
    return output_path

def inject_audio(wav_path: str):
    """Inject WAV audio into emulator microphone via gRPC."""
    # Read auth token
    token_path = os.path.expanduser("~/.emulator_console_auth_token")
    token = ""
    if os.path.exists(token_path):
        with open(token_path) as f:
            token = f.read().strip()
    
    # Set up channel with auth metadata
    channel = grpc.insecure_channel(f"localhost:{GRPC_PORT}")
    if token:
        # Add auth interceptor
        metadata = [("authorization", f"android {token}")]
        channel = grpc.intercept_channel(channel, _AuthInterceptor(metadata))
    stub = emulator_controller_pb2_grpc.EmulatorControllerStub(channel)

    with wave.open(wav_path, 'rb') as wf:
        sample_rate = wf.getframerate()
        channels = wf.getnchannels()
        sample_width = wf.getsampwidth()
        n_frames = wf.getnframes()
        audio_data = wf.readframes(n_frames)
    
    print(f"Audio: {sample_rate}Hz, {channels}ch, {sample_width*8}bit, {n_frames} frames, {len(audio_data)} bytes")
    
    # Create audio format
    fmt = emulator_controller_pb2.AudioFormat()
    fmt.samplingRate = sample_rate
    fmt.format = emulator_controller_pb2.AudioFormat.AUD_FMT_S16
    fmt.channels = emulator_controller_pb2.AudioFormat.Mono if channels == 1 else emulator_controller_pb2.AudioFormat.Stereo
    
    # Send audio in chunks (~30ms each)
    chunk_size = int(sample_rate * channels * sample_width * 0.03)  # 30ms
    
    def audio_stream():
        # First packet with format
        pkt = emulator_controller_pb2.AudioPacket()
        pkt.format.CopyFrom(fmt)
        pkt.timestamp = int(time.time() * 1_000_000)
        pkt.audio = audio_data[:chunk_size]
        yield pkt
        
        offset = chunk_size
        while offset < len(audio_data):
            pkt = emulator_controller_pb2.AudioPacket()
            pkt.timestamp = int(time.time() * 1_000_000)
            end = min(offset + chunk_size, len(audio_data))
            pkt.audio = audio_data[offset:end]
            yield pkt
            offset = end
            time.sleep(0.025)  # ~30ms pacing
        
        print(f"Sent {offset} bytes in {offset // chunk_size} packets")
    
    try:
        result = stub.injectAudio(audio_stream())
        print("Audio injection complete!")
    except grpc.RpcError as e:
        print(f"gRPC error: {e.code()} — {e.details()}")
    
    channel.close()

def main():
    if len(sys.argv) < 2:
        print("Usage: python3 inject_audio_grpc.py <text_or_wav_file>")
        sys.exit(1)
    
    arg = sys.argv[1]
    
    if arg.endswith(".wav") and os.path.exists(arg):
        wav_path = arg
    else:
        wav_path = "/tmp/emu_inject_audio.wav"
        print(f"Generating TTS for: '{arg}'")
        text_to_wav(arg, wav_path)
    
    print(f"Injecting audio: {wav_path}")
    inject_audio(wav_path)

if __name__ == "__main__":
    main()
