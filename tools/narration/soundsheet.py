"""One page to look at and listen to every sound effect: one WAV with all of them, and a spectrogram for each."""
import html
import json
import struct
import zlib
from pathlib import Path

import numpy as np
import soundfile as sf

import checks
import foley
from acoustics import RATE, loudness

WIDTH, HEIGHT = 560, 168
LOW, HIGH, DEEP = 30.0, 20000.0, 78.0   # The frequencies of a picture, and its decibels from the loudest point down.
LOUD, GAP = -21.0, 0.4                  # The loudness of each sound in the WAV, and the silence between two, in seconds.
COLORS = np.array(((4, 5, 12), (40, 17, 89), (114, 31, 129), (183, 55, 121), (241, 96, 93), (254, 176, 120), (252, 253, 191)), dtype=float)
GROUPS = ("Air", "Blows, and what leads to one", "Things that are pressed", "Paper, pen and chalk", "Small things on a table", "Wood, metal, glass, stone", "Machines that a hand moves", "Water and fire", "People", "Machines and places", "Tones")
FIRST = ("whoosh", "impact", "click", "paper-slide", "coin", "knock", "gears", "drip", "heartbeat", "station-bell", "success")


def spectrogram(x):
    """The picture of a sound, as rows of colors from high to low. The frequencies are on a scale of octaves."""
    mono = x.mean(axis=1)
    size = 1024 if len(mono) < RATE else 2048 if len(mono) < 4 * RATE else 4096
    padded = np.pad(mono, size // 2)
    at = np.linspace(0, len(padded) - size, WIDTH).astype(int)
    window = np.hanning(size)
    power = np.abs(np.fft.rfft(np.stack([padded[a:a + size] for a in at]) * window, axis=1)) ** 2
    bins = np.geomspace(LOW, HIGH, HEIGHT + 1) / (RATE / size)
    total = np.concatenate([np.zeros((WIDTH, 1)), np.cumsum(power, axis=1)], axis=1)
    # A row is the mean of the bins that it covers, and the nearest bin where it covers less than one.
    spots = np.arange(total.shape[1])
    edges = np.stack([np.interp(bins, spots, row) for row in total])
    level = np.diff(edges, axis=1) / np.diff(bins)
    shown = np.clip(1 + (10 * np.log10(level + 1e-20) - 10 * np.log10(level.max() + 1e-20)) / DEEP, 0, 1).T[::-1]
    place = shown * (len(COLORS) - 1)
    k = np.minimum(place.astype(int), len(COLORS) - 2)
    return (COLORS[k] + (COLORS[k + 1] - COLORS[k]) * (place - k)[..., None]).astype(np.uint8)


def png(rows):
    """The bytes of a PNG of rows of colors."""
    def part(kind, content):
        return struct.pack(">I", len(content)) + kind + content + struct.pack(">I", zlib.crc32(kind + content))
    raw = b"".join(b"\0" + row.tobytes() for row in rows)
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", rows.shape[1], rows.shape[0], 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(raw, 9)) + part(b"IEND", b"")


def numbers(x, falls):
    """What an engineer reads: the crest, the center of the spectrum, and how long it takes to fall by 30 dB from its peak."""
    mono = x.mean(axis=1)
    power = np.abs(np.fft.rfft(mono)) ** 2
    center = float((power * np.fft.rfftfreq(len(mono), 1 / RATE)).sum() / power.sum())
    hop = RATE // 200
    level = np.sqrt(np.square(x[:len(x) // hop * hop]).reshape(-1, hop, 2).mean(axis=(1, 2))) + 1e-9
    top = int(level.argmax())
    under = np.flatnonzero(level[top:] < level[top] * 10 ** -1.5)
    crest = 20 * np.log10(np.abs(x).max() / np.sqrt(np.square(x).mean()))
    return f"{len(x) / RATE:.2f} s, center {center:.0f} Hz, crest {crest:.0f} dB" + (f", -30\u00a0dB in\u00a0{under[0] * hop / RATE:.2f}\u00a0s" if falls and len(under) else "")


def entries():
    """Each sound, and each other material of it."""
    for name, about in checks.SOUND_EFFECTS.items():
        for material in about.get("materials", (None,)):
            yield name, about, material


def write(folder):
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    cues, cards, at, group = [], [], 0.0, None
    with sf.SoundFile(folder / "sounds.wav", "w", RATE, 2, subtype="PCM_16") as wav:
        for name, about, material in entries():
            if "kind" in about:
                x, moment = foley.render(name, material=material)
                x = x if x.ndim == 2 else np.stack([x, x], axis=1)
            else:
                import soundbed
                mono = soundbed.sound_effect(name, RATE).astype(np.float64)
                x, moment = np.stack([mono, mono], axis=1), 0.0
            x = x * min(10 ** ((LOUD - loudness(x)) / 20), 0.89 / np.abs(x).max())
            title = name if material in (None, about.get("materials", (None,))[0]) else f"{name}, {material}"
            file = f"{title.replace(', ', '-')}.png"
            (folder / file).write_bytes(png(spectrogram(x)))
            wav.write(x)
            wav.write(np.zeros((int(GAP * RATE), 2)))
            cues.append([round(at, 4), round(at + len(x) / RATE, 4)])
            at += (len(x) + int(GAP * RATE)) / RATE
            if name in FIRST and material in (None, about.get("materials", (None,))[0]):
                group = GROUPS[FIRST.index(name)]
                cards.append(f"<h2>{group}</h2>")
            elif group is None:
                group = "The first five"
                cards.append(f"<h2>{group}</h2>")
            said = about["description"] if material is None else f"{about['description']} Here: {material}."
            mark = f'<i class="moment" style="left:{100 * moment / (len(x) / RATE):.2f}%"></i>' if moment > 0.01 else ""
            cards.append(f'<button class="card" data-cue="{len(cues) - 1}"><span class="picture"><img src="{file}" width="{WIDTH}" height="{HEIGHT}" alt="Spectrogram of {html.escape(title)}">{mark}<i class="head"></i></span>'
                         f'<b>{html.escape(title)}</b><span>{html.escape(said)}</span><small>{numbers(x, about.get("lasts", "hit") == "hit")}</small></button>')
    (folder / "index.html").write_text(PAGE.replace("{{cards}}", "\n".join(cards)).replace("{{cues}}", json.dumps(cues)), encoding="utf-8")
    return len(cues), at


PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sound effects</title>
<style>
:root { color-scheme: dark; --ink: #e9ebf2; --dim: #9aa0b4; --card: #14161f; --line: #262a38; --hot: #ffb078; }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px max(24px, 4vw) 96px; background: #0c0d13; color: var(--ink); font: 16px/1.45 system-ui, sans-serif; }
h1 { font-size: 30px; margin: 0 0 6px; } h2 { grid-column: 1 / -1; margin: 28px 0 0; font-size: 19px; color: var(--hot); }
p { color: var(--dim); max-width: 74ch; margin: 0 0 8px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 16px; }
.card { display: flex; flex-direction: column; gap: 4px; padding: 0 0 12px; text-align: left; font: inherit; color: inherit; background: var(--card); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; cursor: pointer; }
.card:hover, .card:focus-visible, .card.on { border-color: var(--hot); outline: none; }
.card b { font-size: 17px; } .card > :not(.picture) { padding: 0 14px; } .card span:not(.picture) { color: var(--dim); } .card small { color: #747a90; font-variant-numeric: tabular-nums; }
.picture { position: relative; display: block; margin-bottom: 6px; background: #04050c; } .picture img { display: block; width: 100%; height: auto; }
.picture::after { content: "10 kHz"; position: absolute; left: 6px; top: 6%; font-size: 10px; color: #ffffff88; } .picture::before { content: "100 Hz"; position: absolute; left: 6px; bottom: 14%; font-size: 10px; color: #ffffff88; }
audio { vertical-align: middle; }
.moment, .head { position: absolute; top: 0; bottom: 0; width: 1px; } .moment { background: repeating-linear-gradient(#ffffffaa 0 3px, transparent 3px 7px); } .head { left: 0; width: 2px; background: #fff; opacity: 0; }
</style></head><body>
<h1>Sound effects</h1>
<p>Click a card to play it. The picture is the spectrogram of the sound, from 30 Hz to 20 kHz on a scale of octaves. A dashed line is the moment that a film puts on its picture. All the sounds have one loudness here. In a film, each kind has its own.</p>
<p>All of them, one after another: <audio src="sounds.wav" controls preload="auto"></audio></p>
<div class="grid">
{{cards}}
</div>
<script>
const cues = {{cues}}, audio = document.querySelector('audio')
let card = null
function stop() { if (card) { card.classList.remove('on'); card.querySelector('.head').style.opacity = 0 } card = null }
function follow() {
  if (!card) return
  const [from, to] = cues[card.dataset.cue]
  if (audio.currentTime >= to || audio.paused) { audio.pause(); stop(); return }
  const head = card.querySelector('.head'); head.style.opacity = 1; head.style.left = Math.max(0, 100 * (audio.currentTime - from) / (to - from)) + '%'
  requestAnimationFrame(follow)
}
for (const one of document.querySelectorAll('.card')) one.addEventListener('click', async () => {
  const again = card === one
  audio.pause(); stop()
  if (again) return
  card = one; one.classList.add('on'); audio.currentTime = cues[one.dataset.cue][0]
  await audio.play(); follow()
})
</script></body></html>
"""
