"""Builds the Veil demo video frames, ffmpeg concat list and English subtitles.

Inputs: s01..s11 screenshots of the live app, vo01..vo11 voiceover clips, lines.txt (narration).
Outputs: cards/*.png, list.txt (ffmpeg concat), veil-demo.srt.
"""
import os
import re
import subprocess

from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
BAR = 76  # header bar for the scene label
F = "/System/Library/Fonts/Supplemental/Arial.ttf"
FB = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"


def font(path, size):
    return ImageFont.truetype(path, size)


lines = [l.strip() for l in open("lines.txt") if l.strip()]
frames = ["s01-landing", "s02-veiling", "s03-review", "s04-unveil", "s05-answer", "s06-answer2",
          "s07-cloudwrote", "s08-receipt", "s09-bank", "s10-local", "s11-localreceipt"]
labels = [
    "Veil · ask the cloud without telling it who you are",
    "Step 1 · On device · Gemini Nano · InferenceMode.ONLY_ON_DEVICE",
    "Step 2 · You see exactly what leaves your device",
    "Step 2 · You stay in control",
    "Step 3 · Gemini in the cloud (ONLY_IN_CLOUD)  ·  Step 4 · details restored on device",
    "Step 3 · The answer, with your details restored",
    "What the cloud actually saw: placeholders only",
    "Privacy receipt · saved to Firestore (veiled text only)",
    "Short task? Stay on device",
    "InferenceMode.PREFER_ON_DEVICE · nothing sent to the cloud",
    "Three inference modes · one Firebase AI Logic SDK",
]


def duration(path):
    return float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]))


def wrap(draw, text, f, maxw):
    out, cur = [], ""
    for w in text.split():
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=f) <= maxw:
            cur = t
        else:
            out.append(cur)
            cur = w
    out.append(cur)
    return out


def scene_card(base, label, caption, path):
    c = Image.new("RGB", (W, H), "#0f0b18")
    d = ImageDraw.Draw(c, "RGBA")
    # header bar with the scene label
    d.rectangle([0, 0, W, BAR], fill="#241a3a")
    fl = font(FB, 32)
    d.text((40, (BAR - 36) // 2), label, font=fl, fill="#f4f0ff")
    # the screenshot, fitted under the bar
    im = Image.open(base).convert("RGB")
    h = H - BAR
    w = int(im.width * h / im.height)
    im = im.resize((w, h), Image.LANCZOS)
    c.paste(im, ((W - w) // 2, BAR))
    # caption
    fc = font(FB, 38)
    ls = wrap(d, caption, fc, 1600)
    lh = 50
    bh = len(ls) * lh + 36
    y0 = H - bh - 36
    d.rounded_rectangle([(W - 1680) // 2, y0, (W + 1680) // 2, y0 + bh], radius=18, fill=(10, 8, 20, 220))
    for i, l in enumerate(ls):
        d.text(((W - d.textlength(l, font=fc)) / 2, y0 + 18 + i * lh), l, font=fc, fill="#fff7e0")
    c.save(path)


def title_card(path, big, sub, small):
    c = Image.new("RGB", (W, H), "#241a3a")
    d = ImageDraw.Draw(c)
    for txt, f, y, col in [(big, font(FB, 150), 320, "#f4f0ff"), (sub, font(F, 56), 520, "#c9bfef"),
                           (small, font(F, 36), 640, "#9d8fd6")]:
        d.text(((W - d.textlength(txt, font=f)) / 2, y), txt, font=f, fill=col)
    c.save(path)


def ts(x):
    ms = int(round(x * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


os.makedirs("cards", exist_ok=True)
for f in os.listdir("cards"):
    os.remove(os.path.join("cards", f))
title_card("cards/title.png", "Veil", "Ask the cloud without telling it who you are.",
           "Firebase AI Logic hybrid inference · Gemini Nano on device + Gemini in the cloud")
title_card("cards/end.png", "Veil", "veil-hybrid-3b8d.web.app",
           "github.com/shineyrbl-byte/veil  ·  #BuildHybridAI 2026")

TITLE, END, GAP = 3.0, 4.0, 0.6
segs, srt, t = [("cards/title.png", TITLE)], [], TITLE
for i, (fr, lab, line) in enumerate(zip(frames, labels, lines), 1):
    scene = duration(f"vo{i:02}.aiff") + GAP
    # The voiceover spells out acronyms ("A.I.") so the voice reads them right; captions use normal text
    display = line.replace("A.I.", "AI").replace("I.D.", "ID").replace("S.D.K.", "SDK")
    parts = [p.strip() for p in re.split(r"(?<=[.:!?])\s+", display) if p.strip()]
    merged = []
    for p in parts:
        if merged and len(merged[-1]) < 45:
            merged[-1] += " " + p
        else:
            merged.append(p)
    total = sum(len(p) for p in merged)
    for j, p in enumerate(merged):
        sec = scene * len(p) / total
        path = f"cards/{i:02}_{j}.png"
        scene_card(f"{fr}.jpg", lab, p, path)
        segs.append((path, sec))
        srt.append((t, t + sec, p))
        t += sec
segs.append(("cards/end.png", END))
t += END

with open("list.txt", "w") as f:
    for p, s in segs:
        f.write(f"file '{p}'\nduration {s:.3f}\n")
    f.write(f"file '{segs[-1][0]}'\n")
with open("veil-demo.srt", "w") as f:
    for k, (a, b, p) in enumerate(srt, 1):
        f.write(f"{k}\n{ts(a)} --> {ts(b)}\n{p}\n\n")
print(f"total {t:.1f}s, {len(segs)} cards")
