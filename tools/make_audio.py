#!/usr/bin/env python3
"""Generates the game's sound assets (assets/audio/*.mp3) from scratch: short, dry, low-level, military / strategic feel.
No samples, no third-party material: every sound is synthesised here (numpy + scipy), then encoded to mono MP3 with ffmpeg.
Run:  python3 tools/make_audio.py <output dir>
"""
import sys, os, subprocess, numpy as np
from scipy import signal
SR = 44100
rng = np.random.default_rng(20260501)           # fixed seed: the same files every time
out = sys.argv[1] if len(sys.argv) > 1 else 'assets/audio'; os.makedirs(out, exist_ok=True)

def t(d, sr=SR): return np.arange(int(d * sr)) / sr
def noise(n): return rng.standard_normal(n)
def lp(x, fc, order=2, sr=SR): return signal.sosfilt(signal.butter(order, min(fc, sr / 2 - 100), 'low', fs=sr, output='sos'), x)
def hp(x, fc, order=2, sr=SR): return signal.sosfilt(signal.butter(order, fc, 'high', fs=sr, output='sos'), x)
def bp(x, lo, hi, order=2, sr=SR): return signal.sosfilt(signal.butter(order, [lo, hi], 'band', fs=sr, output='sos'), x)
def expenv(tt, tau, attack=0.002): return np.minimum(1, tt / attack) * np.exp(-tt / tau)
def fade(x, a=0.003, b=0.02, sr=SR):
    x = x.copy(); na, nb = int(a * sr), int(b * sr); x[:na] *= np.linspace(0, 1, na); x[-nb:] *= np.linspace(1, 0, nb); return x
def norm(x, peak): return x / (np.max(np.abs(x)) + 1e-9) * peak
def sweep(tt, f0, f1, k):                       # exponential frequency sweep (phase integrated)
    f = f1 + (f0 - f1) * np.exp(-tt / k); return np.sin(2 * np.pi * np.cumsum(f) / SR)
def save(name, x, peak, sr=SR, kbps=48, tail=0.0):
    x = norm(x, peak); wav = os.path.join(out, name + '.wav'); import wave
    with wave.open(wav, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-ar', str(sr), '-b:a', f'{kbps}k', os.path.join(out, name + '.mp3')], check=True); os.remove(wav)

# 1. click: a muted relay tick (≈ 70 ms)
tt = t(0.07); x = 0.55 * bp(noise(len(tt)), 1800, 4200) * expenv(tt, 0.004, 0.0008) + 0.8 * np.sin(2 * np.pi * 520 * tt) * expenv(tt, 0.014, 0.001) + 0.3 * np.sin(2 * np.pi * 1040 * tt) * expenv(tt, 0.008, 0.001)
save('click', fade(lp(x, 5200), 0.0008, 0.015), 0.30, kbps=40)
# 2. slider: a very soft, rounded «tock» (≈ 45 ms): low-passed sine, no noise burst (so it never sounds like a mechanical click or a beep)
tt = t(0.045); x = np.sin(2 * np.pi * 540 * tt) * expenv(tt, 0.011, 0.004) + 0.35 * np.sin(2 * np.pi * 270 * tt) * expenv(tt, 0.016, 0.004)
save('slider', fade(lp(x, 1500, 3), 0.004, 0.02), 0.16, kbps=40)
# 3. radar ping: sonar-like pulse with a faint echo (≈ 1.0 s)
tt = t(1.0); p = np.sin(2 * np.pi * 1480 * tt) * expenv(tt, 0.16, 0.004) + 0.18 * np.sin(2 * np.pi * 2960 * tt) * expenv(tt, 0.08, 0.004)
echo = np.zeros_like(tt); d = int(0.30 * SR); echo[d:] = 0.28 * p[:-d]; d2 = int(0.55 * SR); echo[d2:] += 0.10 * p[:-d2]
save('radar', fade(lp(p + echo, 4200), 0.002, 0.08), 0.42, kbps=48)
# 4. launch: ignition thump + rising rocket rush + low rumble (≈ 2.2 s)
tt = t(2.2); n = noise(len(tt)); fc = 220 + 1800 * np.clip(tt / 1.3, 0, 1) ** 1.5
rush = np.zeros_like(tt)
for lo, hi in [(80, 260), (260, 700), (700, 1800)]: rush += bp(n, lo, hi, 2) * (1.0 if hi < 800 else 0.55)
rush *= np.minimum(1, tt / 0.12) * np.exp(-np.maximum(0, tt - 0.9) / 0.55)
rum = (np.sin(2 * np.pi * 47 * tt) + 0.6 * np.sin(2 * np.pi * 71 * tt + 1)) * expenv(tt, 0.9, 0.08)
thump = sweep(tt, 160, 48, 0.05) * expenv(tt, 0.14, 0.003) * 1.4
save('launch', fade(lp(rush * 0.9 + rum * 0.7 + thump, 3200), 0.004, 0.25), 0.62, kbps=56)
# 5. impact: blast transient + sub drop + dark debris tail (≈ 2.4 s)
tt = t(2.4); n = noise(len(tt))
crack = hp(n, 400) * expenv(tt, 0.012, 0.0006) * 0.9
body = lp(n, 900) * expenv(tt, 0.35, 0.002); body2 = lp(n, 220) * expenv(tt, 0.8, 0.004)
sub = sweep(tt, 130, 36, 0.12) * expenv(tt, 0.55, 0.002) * 1.6
dbris = lp(n * (rng.random(len(tt)) > 0.9985) * 1.0, 1500); dbris = lp(np.convolve(dbris, np.hanning(200), 'same'), 700) * expenv(tt, 1.0, 0.1) * 8
save('impact', fade(lp(crack + body * 0.9 + body2 * 1.1 + sub + dbris, 5200), 0.002, 0.3), 0.75, kbps=56)
# 6. report ready: two quiet falling tones, very soft (≈ 0.7 s)
tt = t(0.7); a = np.sin(2 * np.pi * 440 * tt) * expenv(tt, 0.12, 0.01); b = np.zeros_like(tt); d = int(0.17 * SR); b[d:] = np.sin(2 * np.pi * 349.2 * tt[:-d]) * expenv(tt[:-d], 0.16, 0.01)
x = a + b; x += 0.15 * lp(np.sin(2 * np.pi * 880 * tt) * expenv(tt, 0.05, 0.01), 2000)
save('report', fade(lp(x, 2600), 0.004, 0.12), 0.26, kbps=40)
# 7. alert: two short serious pulses (≈ 0.55 s)
tt = t(0.55); x = np.zeros_like(tt)
for s in (0.0, 0.22):
    m = (tt >= s) & (tt < s + 0.13); u = tt[m] - s
    x[m] += (np.sign(np.sin(2 * np.pi * 740 * u)) * 0.5 + np.sin(2 * np.pi * 740 * u)) * np.minimum(1, u / 0.006) * np.minimum(1, (0.13 - u) / 0.03)
save('alert', lp(x, 2400, 3), 0.40, kbps=48)
# 8. music: dark, slow ambient bed (D minor drone, no beat, no melody). Seamless loop: every partial has a whole number of cycles in T seconds.
T = 28.0; MS = 22050; tt = t(T, MS); x = np.zeros_like(tt)
def cyc(f): return round(f * T) / T
for f, a, ph in [(36.71, 0.9, 0), (55.0, 0.7, 1), (73.42, 0.6, 2), (87.31, 0.35, 3), (110.0, 0.30, 4), (146.83, 0.14, 5), (174.61, 0.10, 6)]:
    for det in (-0.07, 0.0, 0.07):               # slow beating between detuned copies
        fr = cyc(f + det); lfo = 0.65 + 0.35 * np.sin(2 * np.pi * (round(0.08 * T) / T) * tt + ph + det * 10)
        x += a * np.sin(2 * np.pi * fr * tt + ph) * lfo / 3
air = noise(len(tt)); air = bp(air, 300, 1200, 2, MS); swell = 0.5 + 0.5 * np.sin(2 * np.pi * (2 / T) * tt - 1.2)
x += 0.18 * air * swell ** 2
x = lp(x, 1800, 2, MS)
save('music', x, 0.5, sr=MS, kbps=32)
print('done', sorted(os.listdir(out)))
