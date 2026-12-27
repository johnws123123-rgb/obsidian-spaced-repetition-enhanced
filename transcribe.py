import sys
import os
import json
import wave
import subprocess
import tempfile
import traceback
import numpy as np
import imageio_ffmpeg
from http.server import HTTPServer, BaseHTTPRequestHandler
from faster_whisper import WhisperModel

if sys.stdout:
    sys.stdout.reconfigure(encoding='utf-8')
if sys.stderr:
    sys.stderr.reconfigure(encoding='utf-8')

PORT = 58921
FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()

# 有 NVIDIA 獨顯（大電腦）自動用高精度 medium 模型；純 CPU（筆電）自動用輕量 small 模型


has_nvidia_gpu = False
try:
    subprocess.run(["nvidia-smi"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    has_nvidia_gpu = True
except Exception:
    has_nvidia_gpu = False

if has_nvidia_gpu:
    print("NVIDIA GPU detected! Loading Whisper medium model...", flush=True)
    model = WhisperModel("medium", device="cuda", compute_type="float16")
    print("Loaded Whisper medium on GPU!", flush=True)
else:
    print("No NVIDIA GPU detected. Loading Whisper small model on CPU...", flush=True)
    model = WhisperModel("small", device="cpu", compute_type="int8")
    print("Loaded Whisper small on CPU!", flush=True)


print(f"Whisper server ready on port {PORT}", flush=True)

def load_audio_array(input_path):
    wav_path = tempfile.mktemp(suffix=".wav")
    try:
        subprocess.run(
            [FFMPEG_EXE, "-y", "-i", input_path, "-ar", "16000", "-ac", "1", "-af", "loudnorm", "-c:a", "pcm_s16le", wav_path],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True
        )
        with wave.open(wav_path, "rb") as wf:
            frames = wf.readframes(wf.getnframes())
            audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        return audio
    finally:
        if os.path.exists(wav_path):
            try:
                os.remove(wav_path)
            except Exception:
                pass

class TranscribeHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/ping":
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"pong")

    def do_POST(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            data = json.loads(body)

            audio_path = data.get("audio_path")
            lang = data.get("lang")
            if lang == "auto":
                lang = None

            if not audio_path or not os.path.exists(audio_path):
                raise FileNotFoundError(f"找不到音訊檔: {audio_path}")

            audio_array = load_audio_array(audio_path)

            segments, _ = model.transcribe(
                audio_array,
                language=lang,
                beam_size=5,
                vad_filter=True,
                vad_parameters=dict(min_silence_duration_ms=500),
                condition_on_previous_text=False,
                no_speech_threshold=0.6,
                repetition_penalty=1.2,
                initial_prompt="Hong Kong medical OSCE: SPEP, immunofixation, sFLC, kappa lambda ratio, CBP, RFT, calcium, creatinine, Lupus Nephritis, ANA, anti-dsDNA, Decompensated Cirrhosis, Diagnostic Paracentesis, SAAG, SBP."
            )
            text = " ".join([seg.text.strip() for seg in segments]).strip()

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"text": text}, ensure_ascii=False).encode('utf-8'))

        except Exception as e:
            err_msg = str(e)
            traceback.print_exc()
            self.send_response(500)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"error": err_msg}, ensure_ascii=False).encode('utf-8'))

    def log_message(self, format, *args):
        pass

if __name__ == "__main__":
    HTTPServer(("127.0.0.1", PORT), TranscribeHandler).serve_forever()
