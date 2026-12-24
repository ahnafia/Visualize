"""Synthesises test speech (tests/fixtures/speech/*.wav + manifest.json).
Needs: pip install "sherpa-onnx<2" numpy ; scripts/fetch-models.sh voices
These are synthetic voices: they test the pipeline, not real classrooms."""
import json, os, wave, sys
import numpy as np, sherpa_onnx as s
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(R, "tests/fixtures/speech"); os.makedirs(OUT, exist_ok=True)
LINES = [
 ("integral", "lessac", 0, "Take the integral from zero to infinity of e to the negative x squared dx."),
 ("matrix", "lessac", 0, "Apply the matrix with rows two one and zero one."),
 ("paging", "lessac", 0, "Imagine a process with a 64 byte virtual address space and 16 byte pages."),
 ("relu", "lessac", 0, "What happens if we replace ReLU with sigmoid?"),
 ("map", "alan", 0, "Map virtual page zero to frame four, page one to frame seven, and page two to frame one."),
 ("vector", "alan", 0, "Draw a two dimensional coordinate system. Add the vector three comma two."),
 ("raft", "alan", 0, "We have five servers using Raft. Server A is the leader."),
 ("matrix_noisy", "lessac", 15, "Apply the matrix with rows two one and zero one."),
 ("map_noisy", "alan", 10, "Map virtual page zero to frame four, page one to frame seven, and page two to frame one."),
]
V = {}
def voice(n):
    if n not in V:
        f = {"lessac": "en_US-lessac-medium", "alan": "en_GB-alan-medium"}[n]; d = f"{R}/models/vits-piper-{f}"
        V[n] = s.OfflineTts(s.OfflineTtsConfig(model=s.OfflineTtsModelConfig(vits=s.OfflineTtsVitsModelConfig(model=f"{d}/{f}.onnx", tokens=f"{d}/tokens.txt", data_dir=f"{d}/espeak-ng-data"), num_threads=2)))
    return V[n]
man = []; rng = np.random.default_rng(7)
for key, v, snr, text in LINES:
    a = voice(v).generate(text, sid=0, speed=1.0); x = np.array(a.samples, dtype=np.float32)
    n = int(len(x) * 16000 / a.sample_rate); y = np.interp(np.arange(n) * a.sample_rate / 16000, np.arange(len(x)), x)
    y = np.concatenate([np.zeros(4800), y, np.zeros(16000)])
    if snr:  # low-passed noise at the given SNR in dB, a rough stand-in for a fan / room
        z = np.convolve(rng.standard_normal(len(y)), np.ones(6) / 6, "same"); p = np.mean(y[4800:-16000] ** 2)
        y = y + z * np.sqrt(p / 10 ** (snr / 10) / np.mean(z ** 2))
    with wave.open(f"{OUT}/{key}.wav", "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes((np.clip(y, -1, 1) * 32767).astype("<i2").tobytes())
    man.append({"key": key, "voice": v, "snr": snr, "text": text, "speechMs": round(n / 16)})
json.dump(man, open(f"{OUT}/manifest.json", "w"), indent=1); print(len(man), "clips")
