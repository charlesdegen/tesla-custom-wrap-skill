#!/usr/bin/env python3
"""Generate Paint Shop wraps from data: topographic maps, star charts, waveforms.

Each subcommand draws on the template canvas, applies the template mask, saves
a PNG under 1 MB, and validates nothing by itself; run validate_wrap.py after.

Examples:
  python3 scripts/generate_data_wrap.py topo --template T.png --output output/Topo.png \
      --seed 7 --levels 14 --base-color "#101418" --accent-color "#7fd1c8"
  python3 scripts/generate_data_wrap.py topo --template T.png --output output/Route.png --gpx route.gpx
  python3 scripts/generate_data_wrap.py starmap --template T.png --output output/Stars.png \
      --date 2026-12-24 --lat 34.0 --lon -118.0
  python3 scripts/generate_data_wrap.py waveform --template T.png --output output/Wave.png --wav song.wav
  python3 scripts/generate_data_wrap.py waveform --template T.png --output output/Pulse.png --seed 3
"""

from __future__ import annotations

import argparse
import math
import wave
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

from tesla_wrap.common import (
    apply_template_mask,
    load_template,
    output_size_for,
    parse_color,
    protect_inputs,
    require_file,
    resolve_output_path,
    save_png_under_limit,
    template_alpha_for,
)
from tesla_wrap.effects import FINISHES, apply_finish
from tesla_wrap.utils import Layer, find_font, mirror_left, noise, over, smooth01

SS = 3  # supersampling for crisp lines


def mix(c1, c2, t):
    return tuple(int(round(a + (b - a) * t)) for a, b in zip(c1, c2, strict=False))


# ---------------------------------------------------------------- topo


def fractal_terrain(h: int, w: int, seed: int) -> np.ndarray:
    field = np.zeros((h, w), np.float32)
    amp = 1.0
    sigma = max(h, w) / 9
    for octave in range(6):
        field += amp * noise(seed + octave * 17, sigma, (h, w))
        amp *= 0.5
        sigma /= 2.1
    field -= float(field.min())
    return field / max(float(field.max()), 1e-6)


def read_gpx(path: Path) -> list[tuple[float, float, float | None]]:
    try:
        root = ET.parse(path).getroot()
    except ET.ParseError as exc:
        raise SystemExit(f"malformed GPX {path}: {exc}") from exc
    except OSError as exc:
        raise SystemExit(f"cannot read GPX {path}: {exc}") from exc
    pts: list[tuple[float, float, float | None]] = []
    for el in root.iter():
        if el.tag.rsplit("}", 1)[-1] in ("trkpt", "rtept"):
            try:
                lat = float(el.attrib["lat"])
                lon = float(el.attrib["lon"])
                if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    raise ValueError
                ele = None
                for child in el:
                    if child.tag.rsplit("}", 1)[-1] == "ele" and child.text:
                        ele = float(child.text)
                        if not math.isfinite(ele):
                            raise ValueError
            except (ValueError, KeyError) as exc:
                raise SystemExit(
                    f"invalid GPX point {len(pts) + 1} in {path}. Check lat, lon and elevation."
                ) from exc
            pts.append((lat, lon, ele))
    if len(pts) < 2:
        raise SystemExit(f"no track points found in {path}")
    return pts


def gpx_terrain(path: Path, h: int, w: int, seed: int) -> tuple[np.ndarray, list[tuple[float, float]]]:
    """Terrain shaped by a GPX track: elevation profile (if present) spread across the map.

    Returns (field 0..1, track polyline in template pixels).
    """
    pts = read_gpx(path)
    lat = np.array([p[0] for p in pts])
    lon = np.unwrap([p[1] for p in pts], period=360)
    # Local equirectangular projection in km-like units; used only for shape.
    x = (lon - lon.mean()) * math.cos(math.radians(float(lat.mean())))
    y = -(lat - lat.mean())
    # One scale preserves the route geometry on rectangular templates.
    pixels_per_degree = 0.8 / max(np.ptp(x) / w, np.ptp(y) / h, 1e-12)
    px = (x - (x.max() + x.min()) / 2) * pixels_per_degree + w / 2
    py = (y - (y.max() + y.min()) / 2) * pixels_per_degree + h / 2
    track = list(zip(px.tolist(), py.tolist(), strict=False))

    eles = [p[2] for p in pts]
    known = [e for e in eles if e is not None]
    if len(known) == len(eles) and max(known) - min(known) > 1:
        prof = np.array(known, np.float32)
    else:
        # No elevation data: derive a smooth pseudo-profile from the route shape.
        d = np.concatenate([[0], np.cumsum(np.hypot(np.diff(px), np.diff(py)))])
        prof = np.sin(d / max(d[-1], 1) * 6 * np.pi) + 0.5 * np.cos(d / max(d[-1], 1) * 2.3 * np.pi)
        print("GPX elevations are missing, incomplete or flat. Using a profile derived from the route shape.")
    prof = (prof - float(prof.min())) / max(float(prof.max() - prof.min()), 1e-6)

    # Distance from every pixel to the nearest track segment, plus elevation of that point.
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    best: np.ndarray = np.full((h, w), np.inf, np.float32)
    elev: np.ndarray = np.zeros((h, w), np.float32)
    step = max(1, len(track) // 600)
    idx = list(range(0, len(track), step))
    if idx[-1] != len(track) - 1:
        idx.append(len(track) - 1)
    for a, b in zip(idx[:-1], idx[1:], strict=False):
        x1, y1 = track[a]
        x2, y2 = track[b]
        dx, dy = x2 - x1, y2 - y1
        L2 = dx * dx + dy * dy
        t = np.clip(((xx - x1) * dx + (yy - y1) * dy) / L2, 0, 1) if L2 > 0 else np.zeros_like(xx)
        dist = np.hypot(xx - (x1 + t * dx), yy - (y1 + t * dy))
        closer = dist < best
        best = np.asarray(np.where(closer, dist, best), dtype=np.float32)
        elev = np.asarray(np.where(closer, prof[a] + t * (prof[b] - prof[a]), elev), dtype=np.float32)
    scale = max(h, w) / 6
    ridge = elev * np.exp(-((best / scale) ** 2)) + 0.35 * np.exp(-((best / (scale * 2.2)) ** 2))
    terrain = fractal_terrain(h, w, seed) * 0.35
    field = ridge + terrain
    field -= float(field.min())
    return field / max(float(field.max()), 1e-6), track


def contour_segments(field: np.ndarray, level: float) -> list[list[tuple[float, float]]]:
    """Marching squares. Returns polylines of (x, y) points."""
    h, w = field.shape
    f = field
    segs = []
    # cell corners: a b / d c  (a=top-left)
    a = f[:-1, :-1]
    b = f[:-1, 1:]
    c = f[1:, 1:]
    d = f[1:, :-1]
    idx = (
        (a > level).astype(np.uint8)
        | ((b > level).astype(np.uint8) << 1)
        | ((c > level).astype(np.uint8) << 2)
        | ((d > level).astype(np.uint8) << 3)
    )
    ys, xs = np.nonzero((idx > 0) & (idx < 15))

    def interp(v1, v2):
        dv = v2 - v1
        return 0.5 if abs(dv) < 1e-9 else (level - v1) / dv

    for y, x in zip(ys.tolist(), xs.tolist(), strict=False):
        va, vb, vc, vd = f[y, x], f[y, x + 1], f[y + 1, x + 1], f[y + 1, x]
        top = (x + interp(va, vb), y)
        right = (x + 1, y + interp(vb, vc))
        bottom = (x + interp(vd, vc), y + 1)
        left = (x, y + interp(va, vd))
        case = idx[y, x]
        table = {
            1: [(left, top)],
            2: [(top, right)],
            3: [(left, right)],
            4: [(right, bottom)],
            6: [(top, bottom)],
            7: [(left, bottom)],
            8: [(bottom, left)],
            9: [(bottom, top)],
            11: [(bottom, right)],
            12: [(right, left)],
            13: [(right, top)],
            14: [(top, left)],
        }
        if case in (5, 10):
            center = (va + vb + vc + vd) / 4
            if case == 5:
                if center > level:
                    segs += [(left, bottom), (top, right)]
                else:
                    segs += [(left, top), (bottom, right)]
            else:
                if center > level:
                    segs += [(top, left), (right, bottom)]
                else:
                    segs += [(top, right), (left, bottom)]
        else:
            segs += table.get(case, [])
    return stitch(segs)


def stitch(segs) -> list[list[tuple[float, float]]]:
    """Join segments into polylines."""
    from collections import defaultdict

    def key(p):
        return (round(p[0], 3), round(p[1], 3))

    adj = defaultdict(list)
    for i, (p, q) in enumerate(segs):
        adj[key(p)].append(i)
        adj[key(q)].append(i)
    used = [False] * len(segs)
    lines = []
    for i, (p, q) in enumerate(segs):
        if used[i]:
            continue
        used[i] = True
        line = [p, q]
        for end in (1, 0):
            while True:
                tip = line[-1] if end == 1 else line[0]
                nxt = None
                for j in adj[key(tip)]:
                    if not used[j]:
                        nxt = j
                        break
                if nxt is None:
                    break
                used[nxt] = True
                a, b = segs[nxt]
                other = b if key(a) == key(tip) else a
                if end == 1:
                    line.append(other)
                else:
                    line.insert(0, other)
        lines.append(line)
    return lines


def gen_topo(args, w, h) -> np.ndarray:
    base_col = parse_color(args.base_color)
    accent = parse_color(args.accent_color)
    track = None
    if args.gpx:
        require_file(args.gpx, "GPX file")
        field, track = gpx_terrain(args.gpx, h, w, args.seed)
    else:
        field = fractal_terrain(h, w, args.seed)
    levels = max(2, args.levels)
    # Smooth slightly so contours are clean.
    field = ndi.gaussian_filter(field, 1.5)

    # Elevation tint: base color to a lighter tone with height.
    tint = np.zeros((h, w, 3), np.float32)
    hi = mix(base_col, accent, 0.28)
    for c in range(3):
        tint[..., c] = base_col[c] + (hi[c] - base_col[c]) * field
    # Stepped tint bands between contour levels.
    band = np.floor(field * levels) / levels
    for c in range(3):
        tint[..., c] = 0.5 * tint[..., c] + 0.5 * (base_col[c] + (hi[c] - base_col[c]) * band)

    cv = Layer((w, h), supersample=SS)
    thresholds = np.linspace(field.min(), field.max(), levels + 2)[1:-1]
    for i, lv in enumerate(thresholds):
        major = i % 5 == 4
        col = mix(accent, (255, 255, 255), 0.25) if major else accent
        for line in contour_segments(field, float(lv)):
            cv.line(line, col, w=2.2 if major else 1.1, a=235 if major else 175)
    if track:
        cv.line(track, mix(accent, (255, 255, 255), 0.6), w=4.0, a=240)
    return over(tint, cv.arr())


# ---------------------------------------------------------------- starmap

# Bright stars: (name, right ascension hours, declination degrees, visual magnitude)
BRIGHT_STARS = [
    ("Sirius", 6.7525, -16.7161, -1.46),
    ("Canopus", 6.3992, -52.6957, -0.74),
    ("Arcturus", 14.2610, 19.1825, -0.05),
    ("Vega", 18.6156, 38.7837, 0.03),
    ("Capella", 5.2782, 45.9980, 0.08),
    ("Rigel", 5.2423, -8.2016, 0.13),
    ("Procyon", 7.6550, 5.2250, 0.34),
    ("Betelgeuse", 5.9195, 7.4070, 0.42),
    ("Achernar", 1.6286, -57.2367, 0.46),
    ("Hadar", 14.0637, -60.3730, 0.61),
    ("Altair", 19.8464, 8.8683, 0.77),
    ("Acrux", 12.4433, -63.0991, 0.76),
    ("Aldebaran", 4.5987, 16.5093, 0.85),
    ("Antares", 16.4901, -26.4319, 0.96),
    ("Spica", 13.4199, -11.1614, 0.97),
    ("Pollux", 7.7553, 28.0262, 1.14),
    ("Fomalhaut", 22.9608, -29.6222, 1.16),
    ("Deneb", 20.6905, 45.2803, 1.25),
    ("Mimosa", 12.7953, -59.6888, 1.25),
    ("Regulus", 10.1395, 11.9672, 1.35),
    ("Adhara", 6.9771, -28.9721, 1.50),
    ("Castor", 7.5766, 31.8883, 1.58),
    ("Gacrux", 12.5194, -57.1132, 1.63),
    ("Delta Cru", 12.2524, -58.7489, 2.79),  # HIP 59747, FK6 star 455
    ("Shaula", 17.5601, -37.1038, 1.62),
    ("Bellatrix", 5.4189, 6.3497, 1.64),
    ("Elnath", 5.4382, 28.6074, 1.65),
    ("Miaplacidus", 9.2200, -69.7172, 1.67),
    ("Alnilam", 5.6036, -1.2019, 1.69),
    ("Alnair", 22.1372, -46.9610, 1.74),
    ("Alnitak", 5.6793, -1.9426, 1.77),
    ("Alioth", 12.9005, 55.9598, 1.77),
    ("Dubhe", 11.0621, 61.7510, 1.79),
    ("Mirfak", 3.4054, 49.8612, 1.79),
    ("Regor", 8.1589, -47.3366, 1.83),
    ("Kaus Australis", 18.4029, -34.3846, 1.85),
    ("Wezen", 7.1399, -26.3932, 1.84),
    ("Alkaid", 13.7923, 49.3133, 1.86),
    ("Sargas", 17.6219, -42.9978, 1.87),
    ("Avior", 8.3752, -59.5095, 1.86),
    ("Menkalinan", 5.9921, 44.9474, 1.90),
    ("Atria", 16.8111, -69.0277, 1.91),
    ("Alhena", 6.6285, 16.3993, 1.92),
    ("Peacock", 20.4275, -56.7351, 1.94),
    ("Polaris", 2.5303, 89.2641, 1.98),
    ("Mirzam", 6.3783, -17.9559, 1.98),
    ("Alphard", 9.4598, -8.6586, 1.98),
    ("Hamal", 2.1195, 23.4624, 2.00),
    ("Algieba", 10.3329, 19.8415, 2.08),
    ("Diphda", 0.7265, -17.9866, 2.04),
    ("Nunki", 18.9211, -26.2967, 2.05),
    ("Mizar", 13.3987, 54.9254, 2.04),
    ("Menkent", 14.1114, -36.3700, 2.06),
    ("Saiph", 5.7959, -9.6696, 2.09),
    ("Alpheratz", 0.1398, 29.0904, 2.06),
    ("Mirach", 1.1622, 35.6206, 2.05),
    ("Rasalhague", 17.5822, 12.5600, 2.08),
    ("Kochab", 14.8451, 74.1555, 2.08),
    ("Algol", 3.1361, 40.9556, 2.12),
    ("Almach", 2.0650, 42.3297, 2.10),
    ("Denebola", 11.8177, 14.5720, 2.14),
    ("Muhlifain", 12.6919, -48.9599, 2.20),
    ("Naos", 8.0597, -40.0031, 2.25),
    ("Aspidiske", 9.2848, -59.2752, 2.21),
    ("Suhail", 9.1333, -43.4326, 2.23),
    ("Alphecca", 15.5781, 26.7147, 2.23),
    ("Sadr", 20.3705, 40.2567, 2.23),
    ("Eltanin", 17.9434, 51.4889, 2.23),
    ("Schedar", 0.6751, 56.5373, 2.24),
    ("Mintaka", 5.5334, -0.2991, 2.23),
    ("Caph", 0.1529, 59.1498, 2.28),
    ("Epsilon Cen", 13.6648, -53.4664, 2.30),
    ("Dschubba", 16.0056, -22.6217, 2.29),
    ("Larawag", 16.8361, -34.2932, 2.29),
    ("Eta Cen", 14.5918, -42.1578, 2.31),
    ("Merak", 11.0307, 56.3824, 2.37),
    ("Izar", 14.7498, 27.0742, 2.37),
    ("Enif", 21.7364, 9.8750, 2.39),
    ("Ankaa", 0.4381, -42.3059, 2.40),
    ("Girtab", 17.7081, -39.0300, 2.41),
    ("Scheat", 23.0629, 28.0828, 2.42),
    ("Sabik", 17.1729, -15.7249, 2.43),
    ("Phecda", 11.8972, 53.6948, 2.44),
    ("Alderamin", 21.3097, 62.5856, 2.45),
    ("Aludra", 7.4016, -29.3031, 2.45),
    ("Markeb", 9.3686, -55.0107, 2.47),
    ("Markab", 23.0793, 15.2053, 2.49),
    ("Menkar", 3.0380, 4.0897, 2.54),
    ("Zeta Oph", 16.6193, -10.5671, 2.56),
    ("Zeta Cen", 13.9257, -47.2884, 2.55),
    ("Zosma", 11.2351, 20.5237, 2.56),
    ("Arneb", 5.5455, -17.8223, 2.58),
    ("Gienah", 20.7702, 33.9703, 2.48),
    ("Ascella", 19.0435, -29.8801, 2.60),
    ("Zubeneschamali", 15.2834, -9.3829, 2.61),
    ("Unukalhai", 15.7378, 6.4256, 2.63),
    ("Sheratan", 1.9107, 20.8080, 2.64),
    ("Kraz", 12.5731, -23.3968, 2.65),
    ("Phact", 5.6608, -34.0741, 2.65),
    ("Ruchbah", 1.4303, 60.2353, 2.68),
    ("Muphrid", 13.9114, 18.3977, 2.68),
    ("Hassaleh", 4.9499, 33.1661, 2.69),
    ("Lesath", 17.5127, -37.2958, 2.69),
    ("Kaus Media", 18.3499, -29.8281, 2.70),
    ("Tarazed", 19.7710, 10.6133, 2.69),
    ("Yed Prior", 16.2391, -3.6943, 2.74),
    ("Cebalrai", 17.7245, 4.5673, 2.77),
    ("Nihal", 5.4707, -20.7594, 2.84),
    ("Porrima", 12.6943, -1.4494, 2.74),
    ("Zubenelgenubi", 14.8479, -16.0418, 2.75),
    ("Vindemiatrix", 13.0362, 10.9591, 2.83),
    ("Rastaban", 17.5072, 52.3014, 2.79),
    ("Algenib", 0.2206, 15.1836, 2.83),
    ("Albireo", 19.5120, 27.9597, 3.08),
    ("Megrez", 12.2570, 57.0326, 3.31),
    ("Pherkad", 15.3455, 71.8340, 3.00),
    ("Thuban", 14.0732, 64.3758, 3.65),
    ("Alcor", 13.4204, 54.9879, 3.99),
    ("Segin", 1.9066, 63.6701, 3.35),
    ("Navi", 0.9451, 60.7167, 2.47),
    ("Tsih", 0.6751, 56.5373, 2.24),
    ("Kaus Borealis", 18.4662, -25.4217, 2.81),
    ("Altais", 19.2092, 67.6615, 3.07),
    ("Aldhibah", 17.1464, 65.7147, 3.17),
    ("Edasich", 15.4155, 58.9661, 3.29),
    ("Aljanah", 20.7702, 33.9703, 2.48),
    ("Fawaris", 19.7495, 45.1308, 2.87),
    ("Rukbat", 19.3981, -40.6159, 3.97),
    ("Alnasl", 18.0968, -30.4241, 2.99),
    ("Nash", 18.4029, -34.3846, 1.85),
    ("Acrab", 16.0906, -19.8055, 2.62),
    ("Pi Sco", 15.9809, -26.1141, 2.89),
    ("Tau Sco", 16.5980, -28.2160, 2.82),
    ("Wei", 16.9097, -42.3613, 2.29),
    ("Sargas2", 17.7931, -40.1270, 3.03),
    ("Eta Sco", 17.2025, -43.2392, 3.33),
]

CONSTELLATIONS = [
    # Orion
    ["Betelgeuse", "Bellatrix"],
    ["Bellatrix", "Mintaka"],
    ["Mintaka", "Alnilam"],
    ["Alnilam", "Alnitak"],
    ["Alnitak", "Saiph"],
    ["Saiph", "Rigel"],
    ["Rigel", "Mintaka"],
    ["Betelgeuse", "Alnitak"],
    # Big Dipper
    ["Dubhe", "Merak"],
    ["Merak", "Phecda"],
    ["Phecda", "Megrez"],
    ["Megrez", "Dubhe"],
    ["Megrez", "Alioth"],
    ["Alioth", "Mizar"],
    ["Mizar", "Alkaid"],
    # Cassiopeia
    ["Caph", "Schedar"],
    ["Schedar", "Navi"],
    ["Navi", "Ruchbah"],
    ["Ruchbah", "Segin"],
    # Southern Cross
    ["Acrux", "Gacrux"],
    ["Mimosa", "Delta Cru"],
    # Scorpius
    ["Antares", "Dschubba"],
    ["Dschubba", "Acrab"],
    ["Antares", "Larawag"],
    ["Larawag", "Wei"],
    ["Wei", "Shaula"],
    ["Shaula", "Lesath"],
    # Summer triangle and Cygnus
    ["Vega", "Deneb"],
    ["Deneb", "Altair"],
    ["Altair", "Vega"],
    ["Deneb", "Sadr"],
    ["Sadr", "Albireo"],
    ["Sadr", "Gienah"],
    ["Sadr", "Fawaris"],
    # Leo
    ["Regulus", "Algieba"],
    ["Algieba", "Zosma"],
    ["Zosma", "Denebola"],
    ["Denebola", "Regulus"],
    # Gemini
    ["Castor", "Pollux"],
    ["Pollux", "Alhena"],
    # Canis Major
    ["Sirius", "Mirzam"],
    ["Sirius", "Adhara"],
    ["Adhara", "Wezen"],
    ["Wezen", "Aludra"],
    # Taurus
    ["Aldebaran", "Elnath"],
    # Pegasus square
    ["Markab", "Scheat"],
    ["Scheat", "Alpheratz"],
    ["Alpheratz", "Algenib"],
    ["Algenib", "Markab"],
    # Ursa Minor area
    ["Polaris", "Kochab"],
    ["Kochab", "Pherkad"],
    # Sagittarius teapot
    ["Kaus Australis", "Kaus Media"],
    ["Kaus Media", "Kaus Borealis"],
    ["Kaus Borealis", "Nunki"],
    ["Nunki", "Ascella"],
    ["Ascella", "Kaus Australis"],
    ["Kaus Media", "Alnasl"],
]


def julian_date(dt: datetime) -> float:
    y, m = dt.year, dt.month
    d = dt.day + (dt.hour + dt.minute / 60 + dt.second / 3600) / 24
    if m <= 2:
        y -= 1
        m += 12
    a = y // 100
    b = 2 - a + a // 4
    return math.floor(365.25 * (y + 4716)) + math.floor(30.6001 * (m + 1)) + d + b - 1524.5


def gmst_hours(jd: float) -> float:
    t = (jd - 2451545.0) / 36525.0
    g = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * t * t
    return (g % 360) / 15.0


def radec_to_altaz(ra_h, dec_d, lst_h, lat_d):
    ha = math.radians((lst_h - ra_h) * 15.0)
    dec = math.radians(dec_d)
    lat = math.radians(lat_d)
    sin_alt = math.sin(dec) * math.sin(lat) + math.cos(dec) * math.cos(lat) * math.cos(ha)
    alt = math.asin(max(-1, min(1, sin_alt)))
    # Project onto east and north directly to avoid division by cos(latitude) at the poles.
    east = -math.cos(dec) * math.sin(ha)
    north = math.sin(dec) * math.cos(lat) - math.cos(dec) * math.cos(ha) * math.sin(lat)
    return math.degrees(alt), math.degrees(math.atan2(east, north)) % 360


def gen_starmap(args, w, h) -> np.ndarray:
    if not -90 <= args.lat <= 90:
        raise SystemExit("--lat must be between -90 and 90 degrees")
    if not -180 <= args.lon <= 180:
        raise SystemExit("--lon must be between -180 and 180 degrees")
    base_col = parse_color(args.base_color)
    accent = parse_color(args.accent_color)
    try:
        date = datetime.strptime(args.date, "%Y-%m-%d")
    except ValueError as exc:
        raise SystemExit(f"invalid --date {args.date!r}; use YYYY-MM-DD") from exc
    try:
        hh, mm = (int(v) for v in args.time.split(":"))
        if not (0 <= hh <= 23 and 0 <= mm <= 59):
            raise ValueError
    except ValueError as exc:
        raise SystemExit(f"invalid --time {args.time!r}; use HH:MM") from exc
    # Interpret --time as local mean solar time; convert to UTC with longitude.
    local = date.replace(hour=hh, minute=mm, tzinfo=timezone.utc)
    jd = julian_date(local) - args.lon / 15.0 / 24.0
    lst = (gmst_hours(jd) + args.lon / 15.0) % 24

    rng = np.random.default_rng(args.seed)
    img = np.zeros((h, w, 3), np.float32)
    img[...] = base_col
    # Faint nebula haze.
    haze = noise(args.seed, max(h, w) / 12, (h, w))
    img += smooth01(haze, 0.2, 2.0)[..., None] * np.array(mix(base_col, accent, 0.35)) * 0.25

    cx, cy = w / 2, h / 2
    radius = min(w, h) * 0.46

    def project(alt, az):
        # Zenith at center, horizon at the rim. North up, east to the left (looking up).
        r = (90 - alt) / 90 * radius
        a = math.radians(az)
        return cx - r * math.sin(a), cy - r * math.cos(a)

    cv = Layer((w, h), supersample=SS)
    grid = mix(accent, base_col, 0.45)
    # Altitude circles and azimuth spokes.
    for alt in (0, 30, 60):
        pts = [project(alt, az) for az in np.linspace(0, 360, 181)]
        cv.line(pts, grid, w=1.6 if alt == 0 else 1.0, a=230 if alt == 0 else 150)
    for az in range(0, 360, 30):
        cv.line([project(0, az), project(88, az)], grid, w=0.9, a=120)
    font = find_font(int(16 * SS), bold=True)
    for label, az in (("N", 0), ("E", 90), ("S", 180), ("W", 270)):
        x, y = project(-6, az)
        cv.text((x, y), label, font, accent, a=220)

    # Background field stars.
    for _ in range(args.field_stars):
        rr = math.sqrt(rng.random()) * radius
        th = rng.random() * 2 * math.pi
        mag = 3.5 + rng.random() * 2.5
        cv.dot(
            cx + rr * math.cos(th),
            cy + rr * math.sin(th),
            max(0.4, 1.6 - mag * 0.2),
            (225, 230, 245),
            int(90 + rng.random() * 80),
        )

    pos: dict[str, tuple[tuple[float, float], float]] = {}
    for name, ra, dec, mag in BRIGHT_STARS:
        alt, az = radec_to_altaz(ra, dec, lst, args.lat)
        if alt < -1:
            continue
        pos.setdefault(name, (project(alt, az), mag))

    line_col = mix(accent, (255, 255, 255), 0.2)
    for a, b in CONSTELLATIONS:
        if a in pos and b in pos:
            cv.line([pos[a][0], pos[b][0]], line_col, w=1.4, a=200)

    for _name, ((x, y), mag) in pos.items():
        r = max(1.8, 6.2 - mag * 1.0)
        cv.dot(x, y, r * 2.4, accent, 70)  # glow
        cv.dot(x, y, r, (245, 247, 255), 255)

    out = over(img, cv.arr())
    if args.mirror:
        out = mirror_left(out)
    return out


# ---------------------------------------------------------------- waveform


def read_wav_mono(path: Path) -> np.ndarray:
    require_file(path, "WAV file")
    try:
        with wave.open(str(path), "rb") as wf:
            n, ch, sw = wf.getnframes(), wf.getnchannels(), wf.getsampwidth()
            raw = wf.readframes(n)
    except (wave.Error, EOFError, OSError) as exc:
        raise SystemExit(f"cannot read WAV {path}: {str(exc) or 'unexpected end of file'}") from exc
    if len(raw) != n * ch * sw:
        raise SystemExit(f"truncated WAV data in {path}")
    data: np.ndarray
    if sw == 1:
        data = (np.frombuffer(raw, np.uint8).astype(np.float32) - 128) / 128
    elif sw == 2:
        data = np.frombuffer(raw, "<i2").astype(np.float32) / 32768
    elif sw == 3:
        b = np.frombuffer(raw, np.uint8).reshape(-1, 3)
        v = b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16)
        v = np.where(v >= 1 << 23, v - (1 << 24), v)
        data = v.astype(np.float32) / float(1 << 23)
    elif sw == 4:
        data = np.frombuffer(raw, "<i4").astype(np.float32) / float(1 << 31)
    else:
        raise SystemExit(f"unsupported WAV sample width: {sw} bytes")
    if ch > 1:
        data = data.reshape(-1, ch).mean(axis=1)
    if data.size == 0:
        raise SystemExit(f"{path} contains no samples")
    return data


def synthetic_wave(seed: int, n: int = 44100 * 4) -> np.ndarray:
    rng = np.random.default_rng(seed)
    t = np.linspace(0, 4, n, endpoint=False)
    sig = np.zeros(n)
    for k in range(5):
        f = rng.uniform(1.5, 9) * (k + 1)
        sig += rng.uniform(0.3, 1.0) / (k + 1) * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28))
    envelope = 0.35 + 0.65 * np.abs(np.sin(2 * np.pi * rng.uniform(0.4, 1.6) * t)) ** 1.5
    pulse = np.exp(-(((t % rng.uniform(0.4, 0.9)) / 0.08) ** 2))
    sig = sig * envelope + 0.6 * pulse * np.sin(2 * np.pi * 40 * t)
    return (sig / np.max(np.abs(sig))).astype(np.float32)


def envelope_columns(samples: np.ndarray, cols: int) -> tuple[np.ndarray, np.ndarray]:
    edges = np.linspace(0, len(samples), cols + 1).astype(int)
    lo = np.zeros(cols, np.float32)
    hi = np.zeros(cols, np.float32)
    for i in range(cols):
        chunk = samples[edges[i] : max(edges[i + 1], edges[i] + 1)]
        lo[i] = chunk.min()
        hi[i] = chunk.max()
    peak = max(float(np.abs(lo).max()), float(np.abs(hi).max()), 1e-6)
    return lo / peak, hi / peak


def gen_waveform(args, w, h) -> np.ndarray:
    base_col = parse_color(args.base_color)
    accent = parse_color(args.accent_color)
    samples = read_wav_mono(args.wav) if args.wav else synthetic_wave(args.seed)

    img = np.zeros((h, w, 3), np.float32)
    img[...] = base_col
    # Subtle vertical gradient.
    g = np.linspace(0.0, 0.12, h, dtype=np.float32)[:, None, None]
    img = img * (1 - g) + np.array(mix(base_col, accent, 0.5), np.float32) * g

    cv = Layer((w, h), supersample=SS)
    # Mirror mode draws the left half and reflects it; --no-mirror spans the full width.
    cols = w if args.no_mirror else w // 2
    lo, hi = envelope_columns(samples, cols)
    amp = h * args.amplitude

    bands = max(1, args.bands)
    for b in range(bands):
        yc = h * (b + 0.5) / bands
        a_b = amp / bands
        top = [(i + 0.5, yc - max(hi[i], 0.02) * a_b) for i in range(cols)]
        bot = [(i + 0.5, yc - min(lo[i], -0.02) * a_b) for i in range(cols)]
        cv.polygon(top + bot[::-1], accent, a=225)
        cv.line([(0, yc), (cols, yc)], mix(accent, (255, 255, 255), 0.5), w=1.0, a=120)

    out = over(img, cv.arr())
    if not args.no_mirror:
        out = mirror_left(out)
    return out


# ---------------------------------------------------------------- CLI


def add_common(p):
    p.add_argument("--template", required=True, type=Path, help="official template.png")
    p.add_argument("--output", "-o", required=True, type=Path, help="output wrap PNG")
    p.add_argument(
        "--size",
        type=int,
        default=None,
        help="longer side, 512..1024 (Cybertruck 682..1024), default: native template size",
    )
    p.add_argument("--finish", choices=FINISHES, default="none", help="optional baked finish")
    p.add_argument("--finish-strength", type=float, default=0.6)
    p.add_argument(
        "--sanitize-filename",
        action="store_true",
        help="rewrite the output filename if it breaks Tesla's naming rule",
    )


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="kind", required=True)

    t = sub.add_parser("topo", help="topographic contour map")
    add_common(t)
    t.add_argument("--gpx", type=Path, help="GPX track; shapes the terrain and draws the route")
    t.add_argument("--seed", type=int, default=7)
    t.add_argument("--levels", type=int, default=14, help="number of contour levels")
    t.add_argument("--base-color", default="#101418")
    t.add_argument("--accent-color", default="#7fd1c8")

    s = sub.add_parser("starmap", help="night-sky star chart")
    add_common(s)
    s.add_argument("--date", required=True, help="YYYY-MM-DD")
    s.add_argument(
        "--time", default="22:00", help="local mean solar time HH:MM (default 22:00), derived from longitude"
    )
    s.add_argument("--lat", type=float, required=True, help="latitude in degrees, north positive")
    s.add_argument("--lon", type=float, required=True, help="longitude in degrees, east positive")
    s.add_argument("--seed", type=int, default=1)
    s.add_argument("--field-stars", type=int, default=700)
    s.add_argument("--mirror", action="store_true", help="mirror left to right")
    s.add_argument("--base-color", default="#050814")
    s.add_argument("--accent-color", default="#8fb4ff")

    wv = sub.add_parser("waveform", help="audio waveform")
    add_common(wv)
    wv.add_argument("--wav", type=Path, help="input .wav file (PCM)")
    wv.add_argument("--seed", type=int, default=3, help="seed for the synthetic pulse when no --wav is given")
    wv.add_argument("--bands", type=int, default=3, help="horizontal waveform bands (default 3)")
    wv.add_argument(
        "--amplitude", type=float, default=0.42, help="total waveform height as a fraction of the canvas"
    )
    wv.add_argument("--no-mirror", action="store_true", help="do not mirror left to right")
    wv.add_argument("--base-color", default="#0b0d12")
    wv.add_argument("--accent-color", default="#f2c14e")
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    out_path = resolve_output_path(args.output, args.sanitize_filename)
    protect_inputs(out_path, args.template, getattr(args, "gpx", None), getattr(args, "wav", None))
    tpl_im, tpl_alpha = load_template(args.template)
    try:
        size = output_size_for(tpl_im.size, args.size)
    except ValueError as e:
        raise SystemExit(str(e)) from e
    # Draw once in template coordinates. Resizing a seeded design should
    # preserve the terrain, stars, waveform and finish across output sizes.
    w, h = tpl_im.size

    try:
        if args.kind == "topo":
            rgb = gen_topo(args, w, h)
        elif args.kind == "starmap":
            rgb = gen_starmap(args, w, h)
        else:
            rgb = gen_waveform(args, w, h)
    except ValueError as e:
        raise SystemExit(str(e)) from e

    if args.finish != "none":
        if not (0.0 <= args.finish_strength <= 1.0):
            raise SystemExit("--finish-strength must be between 0.0 and 1.0")
        try:
            rgb = apply_finish(rgb, args.finish, args.finish_strength)
        except ValueError as e:
            raise SystemExit(str(e)) from e

    if size != tpl_im.size:
        art = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
        rgb = np.asarray(art.resize(size, Image.Resampling.LANCZOS))
    w, h = size
    alpha = template_alpha_for(tpl_alpha, size)
    out = apply_template_mask(rgb, alpha)
    nbytes, desc = save_png_under_limit(out, out_path)
    print(f"Wrote {out_path} ({w}x{h}, {nbytes} bytes, {desc})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
