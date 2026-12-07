"""Reels de los destacados aprobados en el panel: uno por envío, en la rama «reels» (sale en planikaapp.com/ig/).

    python3 tools/reels_destacados.py --reels /tmp/reels_wt [--events data/events.json] [--today AAAA-MM-DD]

Lee la agenda recién generada (data/events.json), busca los planes de organizadores destacados que todavía no tienen
reel (reels.json, campo «sub») y, para cada uno, graba la página de planes/reel_destacado.py fotograma a fotograma
con Playwright, le pone un sonido sintetizado (sin música con derechos) y lo junta con ffmpeg en un MP4 vertical de
1080×1920 con su portada en JPEG. Añade la entrada a reels.json en cuanto termina cada uno: si algo falla, lo ya hecho
se queda y el resto se intenta en la siguiente actualización. El workflow sube los cambios a la rama «reels».

Necesita Playwright con Chromium, numpy y ffmpeg.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import wave
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from planes import reel_destacado as R  # noqa: E402
from planes.util import today as _today  # noqa: E402

SR = 44100


# ---------------------------------------------------------------- sonido (sintetizado, como el de los otros reels)

def soundtrack(cfg, path):
    import numpy as np
    rng = np.random.default_rng(7)

    def env(n, a=0.002, d=0.05):
        t = np.arange(n) / SR
        return np.minimum(1, t / a) * np.exp(-t / d)

    def tone(f, dur, d=0.3, harm=((1, 1),)):
        n = int(SR * dur)
        t = np.arange(n) / SR
        return sum(g * np.sin(2 * np.pi * f * m * t) for m, g in harm) * env(n, 0.004, d)

    def noise(dur, d=0.01, lp=1):
        n = int(SR * dur)
        z = rng.standard_normal(n)
        if lp > 1:
            z = np.convolve(z, np.ones(lp) / lp, "same")
        return z * env(n, 0.0005, d)

    def thud(f0=120, dur=0.35):
        t = np.arange(int(SR * dur)) / SR
        return np.sin(2 * np.pi * (f0 * np.exp(-t * 10) + 40) * t) * np.exp(-t * 9)

    def whoosh(dur=0.45):
        n = int(SR * dur)
        t = np.arange(n) / SR
        z = rng.standard_normal(n)
        z = np.convolve(z, np.ones(30) / 30, "same") - np.convolve(z, np.ones(300) / 300, "same")
        return z * np.sin(np.pi * t / dur) ** 2 * 2.5

    def click(pitch=1.0):
        n = int(SR * 0.03)
        t = np.arange(n) / SR
        out = np.sin(2 * np.pi * 420 * pitch * t) * env(n, 0.0005, 0.006) * 0.8
        hi = noise(0.02, 0.003) - noise(0.02, 0.003, 6) * 0.6
        out[:len(hi)] += hi * 0.7
        return out

    def glock(f, dur=1.0):
        return tone(f, dur, 0.38, ((1, 1), (2.76, 0.32), (5.4, 0.12), (8.93, 0.05)))

    total = cfg["total"]
    x = np.zeros(int(SR * total))

    def add(t, sig, g=1.0):
        i = int(t * SR)
        if 0 <= i < len(x):
            j = min(len(x), i + len(sig))
            x[i:j] += g * sig[:j - i]

    notes = [523.25, 659.25, 783.99, 1046.5]
    chords = [(261.63, 329.63, 392.0, 523.25), (220.0, 261.63, 329.63, 440.0), (174.61, 220.0, 261.63, 349.23),
              (196.0, 246.94, 293.66, 392.0)]
    for t0 in (0.0, 0.42):  # gancho: dos golpes
        add(t0, thud(70, 0.45), 0.9)
        add(t0, noise(0.12, 0.03), 0.25)
    for k, t0 in enumerate(cfg["words"]):
        add(t0, click(1.0 + 0.1 * k), 0.35)
    step, t, k = 60 / 104, 0.84, 0
    while t < cfg["tEnd"]:  # base a 104 bpm
        add(t, thud(90, 0.25), 0.26 * (1 if k % 2 == 0 else 0.6))
        add(t + step / 2, noise(0.05, 0.012) - noise(0.05, 0.012, 4), 0.09)
        t += step
        k += 1
    t, k = cfg["tCard"] + 0.3, 0
    while t < cfg["tEnd"] - 0.2:  # campanillas en arpegio mientras se ve la ficha
        ch = chords[(k // 8) % 4]
        add(t, glock(ch[[0, 1, 2, 3, 2, 1, 2, 3][k % 8]] * 2, 0.7), 0.13 if k % 2 == 0 else 0.09)
        t += step / 2
        k += 1
    for t0 in (cfg["tCard"] - 0.25, cfg["tEnd"] - 0.1):
        add(t0, whoosh(0.6), 0.55)
    for i, n in enumerate(notes):  # pegatina «Destacado»
        add(cfg["tCard"] + 0.6 + i * 0.06, glock(n * 2, 0.8), 0.2)
    for r in cfg["rows"]:
        add(r["t"], click(1.4), 0.45)
        add(r["t"] + 0.25, thud(110, 0.2), 0.3)
    for i, n in enumerate(notes):  # cierre
        add(cfg["tEnd"] + 0.7 + i * 0.09, glock(n, 1.4), 0.3)
    add(cfg["tEnd"] + 1.2, tone(130.8, 1.4, 0.9, ((1, 1), (2, 0.4), (3, 0.2))), 0.4)
    tt = np.arange(len(x)) / SR
    x = x / max(1e-9, np.abs(x).max()) * 0.88 * np.minimum(1, (total - tt) / 0.4)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())


# ---------------------------------------------------------------- vídeo

def render(page, cfg, mp4, jpg, work):
    """Graba los fotogramas, el sonido y los junta. Escribe a un nombre temporal y renombra al terminar."""
    doc = os.path.join(work, "reel.html")
    with open(doc, "w", encoding="utf-8") as fh:
        fh.write(R.page(cfg))
    page.goto("file://" + doc)
    page.evaluate("document.fonts.ready")
    frames = os.path.join(work, "f")
    shutil.rmtree(frames, ignore_errors=True)
    os.makedirs(frames)
    n = int(round(cfg["total"] * R.FPS))
    for k in range(n):
        page.evaluate("t => setT(t)", k / R.FPS + 1e-4)
        page.screenshot(path=os.path.join(frames, "%04d.jpg" % k), type="jpeg", quality=92)
    page.evaluate("t => setT(t)", R.poster_time(cfg))
    page.screenshot(path=jpg + ".tmp.jpg", type="jpeg", quality=90)
    wav = os.path.join(work, "a.wav")
    soundtrack(cfg, wav)
    tmp = mp4 + ".tmp.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(R.FPS), "-i", os.path.join(frames, "%04d.jpg"),
                    "-i", wav, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", tmp], check=True)
    os.replace(tmp, mp4)
    os.replace(jpg + ".tmp.jpg", jpg)


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def main(reels_dir, events_path, today):
    data = load_json(events_path, {})
    events = data.get("events") if isinstance(data, dict) else data
    index_path = os.path.join(reels_dir, "reels.json")
    index = load_json(index_path, {"reels": []})
    todo = R.pending(events or [], index.get("reels") or [], today)
    if not todo:
        print("Reels de destacados: no hay destacados nuevos sin reel.")
        return 0
    from playwright.sync_api import sync_playwright
    made = 0
    with tempfile.TemporaryDirectory() as work, sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": R.W, "height": R.H}, device_scale_factor=1)
        for e in todo:
            base = R.file_base(e)
            try:
                render(page, R.config(e, today), os.path.join(reels_dir, base + ".mp4"), os.path.join(reels_dir, base + ".jpg"), work)
            except Exception as exc:  # noqa: BLE001 - uno que falle no para los demás
                print("Reels de destacados: no se pudo hacer %s (%s)" % (base, exc))
                continue
            index["reels"] = [R.entry(e, today, base)] + [r for r in index.get("reels") or [] if r.get("file") != base + ".mp4"]
            with open(index_path, "w", encoding="utf-8") as fh:
                json.dump(index, fh, ensure_ascii=False, indent=1)
                fh.write("\n")
            made += 1
            print("Reels de destacados: %s.mp4 (%s)" % (base, e.get("title")))
        browser.close()
    print("Reels de destacados: %d nuevos de %d pendientes." % (made, len(todo)))
    return made


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--reels", required=True, help="carpeta de la rama «reels» (reels.json y los vídeos)")
    ap.add_argument("--events", default=os.path.join(ROOT, "data", "events.json"))
    ap.add_argument("--today", default="", help="AAAA-MM-DD (por defecto, hoy en Madrid)")
    args = ap.parse_args()
    main(args.reels, args.events, date.fromisoformat(args.today) if args.today else _today())
