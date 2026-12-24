"""Narration with Kokoro 82M (Apache-2.0), one file per beat, silence trimmed. Model files are read from KOKORO."""
import json, os, sys
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
d = os.environ["KOKORO"]; k = Kokoro(f"{d}/kokoro-v1.0.onnx", f"{d}/voices-v1.0.bin"); s = json.load(open("script.json")); os.makedirs("audio/voice", exist_ok=True); out = {}
for b in s["beats"]:
    if not b["say"]: continue
    a, sr = k.create(b["say"], voice=s["voice"], speed=s.get("speed", 1.0), lang="en-us")
    on = np.flatnonzero(np.abs(a) > 0.01); a = a[max(0, on[0] - 1200):on[-1] + 2400]
    sf.write(f"audio/voice/{b['id']}.wav", a, sr); out[b["id"]] = round(len(a) / sr, 2)
json.dump(out, open("audio/voice.json", "w")); print(out, "total", round(sum(out.values()), 1))
