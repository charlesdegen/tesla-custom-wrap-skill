---
name: Tesla Custom Wraps
description: Create or convert custom Tesla Paint Shop wrap PNGs from a concept or image using Tesla's official vehicle templates. Use when the user wants a custom Tesla 3D visualization wrap, wants to convert an image/artwork into a Tesla wrap, or needs Tesla Paint Shop template and upload steps.
---

# Tesla Custom Wraps

Create Tesla Paint Shop wraps (the custom skins shown on the car's 3D visualization) from a user's image or from a design brief. Every wrap is built on Tesla's official UV template for the exact vehicle, masked to that template, checked against Tesla's file rules, and previewed before delivery.

All paths below are relative to this skill's folder. Full specifications are in [references/tesla-wrap-specs.md](references/tesla-wrap-specs.md).

## Setup

```bash
python3 -m pip install -e .
```

Requires Python 3.10+, Pillow, NumPy and SciPy. `git` is needed only to download the templates. After install, the unified `tesla-wrap` CLI is available. Every `scripts/*.py` file remains a runnable wrapper, so the commands below keep working.

## Supported models

Use the folder slug from [teslamotors/custom-wraps](https://github.com/teslamotors/custom-wraps). Templates differ between trims, so match the trim, not just the model.

| Slug | Vehicle |
| --- | --- |
| `cybertruck` | Cybertruck (template is 1024x768) |
| `model3` | Model 3 (2017-2023) |
| `model3-2024-base` | Model 3 (2024+) Standard & Premium |
| `model3-2024-performance` | Model 3 (2024+) Performance |
| `modely` | Model Y (2020-2024) |
| `modely-2025-base` | Model Y (2025+) Standard |
| `modely-2025-premium` | Model Y (2025+) Premium |
| `modely-2025-performance` | Model Y (2025+) Performance |
| `modely-l` | Model Y L |
| `models-2021` | Model S (2021+) |
| `models-2025-plaid` | Model S (2025+) Plaid |
| `modelx-2021` | Model X (2021+) |

## Tesla file rules

- PNG format.
- 512x512 to 1024x1024 pixels. Use the template size for best results (1024x1024; Cybertruck's template is 1024x768, and Tesla's own Cybertruck examples include both 1024x768 and 1024x1024).
- No larger than 1 MB.
- File name: letters, digits, underscores, dashes and spaces only. The 30-character limit includes the `.png` extension, so keep the stem at most 26 characters. `--sanitize-filename` rewrites a bad name to fit.
- Up to 10 wraps from the mobile app and up to 10 from a USB drive.
- The template's alpha channel is the UV mask: transparent pixels are outside the car's panels. Keep those pixels transparent and paint the visible areas.

## Step 1: Identify the vehicle and get the template

1. Ask which Tesla model, model year and trim, unless the user already said. Pick the slug from the table. If the year or trim is unclear, list the candidates and ask.
2. Fetch the templates (clones the official repo into `templates/`, or reuses the clone if it is already there):

```bash
python3 scripts/fetch_templates.py --list
python3 scripts/fetch_templates.py --model modely-2025-premium
# equivalent: tesla-wrap fetch --list
```

The second command prints the path to that model's `template.png`. To reuse a clone that already exists elsewhere, add `--source /path/to/custom-wraps`. Use `--update` to pull the latest templates.

3. Look at the template once so you know where the panels are. The white areas are the paintable panels; the transparent areas are unused.

## Step 2A: Convert an image into a wrap

Use this when the user supplies a photo, artwork, logo, texture, or an AI-generated image.

```bash
python3 scripts/convert_image_to_wrap.py \
  --input path/to/image.jpg \
  --template templates/modely-2025-premium/template.png \
  --output output/My_Wrap.png \
  --mode cover
```

Options:

| Option | Meaning |
| --- | --- |
| `--mode cover` | Scale the image to fill the whole template and crop the overflow (default). Best for photos and full-bleed art. |
| `--mode contain` | Fit the whole image inside the template and fill the rest with `--bg-color`. Best for logos. |
| `--mode tile` | Repeat the image as a pattern. `--tile-scale` sets the tile width as a fraction of the canvas (default 0.25). |
| `--mirror` | Copy the left half onto the right half, mirrored, for a symmetrical design. |
| `--bg-color "#000000"` | Background for `contain` and for transparent pixels in the source. |
| `--size 1024` | Longer side of the output, 512 to 1024. Default keeps the template's native size. The template's aspect ratio is kept. |
| `--resample nearest` | Keep pixel art crisp. Default is `lanczos`. |
| `--sanitize-filename` | Rewrite the output name if it breaks Tesla's naming rule. Without it, a bad name only prints a warning. |

The script always:

- corrects EXIF rotation and flattens transparency in the source onto the background color;
- copies the template's alpha channel onto the result and clears the color of fully transparent pixels;
- saves an optimized PNG, and if the file is over 980,000 bytes, reduces the colors while keeping the alpha channel exactly, so the file stays under 1 MB.

If the user wants a specific part of the image on a specific panel, crop the source first, or use `contain` with a background color, then check the preview.

## Step 2B: Design a wrap from a concept

Use this when the user describes a theme, colors or mood instead of supplying an image.

1. Turn the brief into a short design spec: base color, accent colors, motifs, symmetry, and how bold it should be. Dark designs read well on dark cars; keep fine detail large enough to see on the car.
2. Choose one of two approaches:
   - **Generate artwork, then convert it.** Generate a square image of the design (a texture or pattern works best, since the template splits the car into separate panels), then run Step 2A on it.
   - **Draw it procedurally** with `tesla_wrap.utils`. This gives precise control over lines, stripes, text and symmetry.

Procedural example (save as a script and run it from the skill folder after `pip install -e .`):

```python
import numpy as np
from tesla_wrap.utils import WrapTemplate, Layer, over, smooth01, noise, save_wrap

tpl = WrapTemplate("templates/modely-2025-premium/template.png")
base = tpl.blank((16, 18, 22))  # dark base coat

# Soft organic shading
n = noise(seed=7, sigma=40, shape=(tpl.height, tpl.width))
base = base + smooth01(n, -0.2, 0.8)[..., None] * np.array([30, 60, 90])

# Vector accents, drawn at 2x for smooth edges
lines = Layer(tpl)
for y in range(80, 1000, 90):
    lines.line([(0, y), (1024, y)], (70, 190, 230), w=1.2, a=90)
lines.circle((512, 300), 120, (80, 160, 255), w=3, a=200)
base = over(base, lines.arr())

base = tpl.mirror_left(base)  # optional symmetry
save_wrap(base, tpl, "output/Concept_Wrap.png")
```

`tesla_wrap.utils` reference (also re-exported from `scripts/wrap_utils.py`):

- `WrapTemplate(path)`: `width`, `height`, `alpha` (template mask), `mask` (paintable pixels), `labels` and `island_count` (connected UV panels), `islands_by_area()`, `island_bbox(label)`, `blank(color)`, `mirror_left(base)`, `xx`/`yy` coordinate grids.
- `Layer(template)`: `line`, `polygon`, `circle`, `arc`, `rect`, `text`, and `arr()` which returns a float RGBA array.
- `over(base, layer, fade=None)`: composite a layer onto a float RGB base.
- `smooth01(x, a, b)`, `noise(seed, sigma, shape)`, `mirror_left(base)`, `find_font(size, mono=False, bold=False)`.
- `save_wrap(rgb, template, output_path)`: applies the template mask, keeps the file under 1 MB, and warns about a bad file name.

Coordinates are template pixels. Draw across the whole canvas; the mask removes anything outside the panels.

## Step 3: Validate every output

```bash
python3 scripts/validate_wrap.py output/My_Wrap.png --template templates/modely-2025-premium/template.png
python3 scripts/validate_wrap.py output/Holiday_Decal.png --asset-type decal
python3 scripts/validate_wrap.py output/Holiday_Plate.png --asset-type plate
```

`--asset-type` is `wrap` (default), `decal`, `plate`, or `auto`. Wrap mode checks PNG format, dimensions (each side 512 to 1024, square except Cybertruck's 1024x768), file size at most 1,048,576 bytes, the file name (allowed characters; the 30-character limit includes `.png`), and, with `--template`, that the alpha channel follows the template mask. Decal mode allows transparency and practical decal dimensions. Plate mode checks 420x200, 400x200, or 420x100 and the 500 KB limit. The validator prints `PASS` or `FAIL` with reasons and exits non-zero if any file fails. Fix every failure before delivering. Warnings are advisory; read them and check the preview.

## Step 4: Preview and inspect

```bash
python3 scripts/preview.py output/*.png --template templates/modely-2025-premium/template.png --output output/preview.png
```

Open the preview image and look at it before delivering. Check that:

- the design covers the panels and nothing important is cut off at panel edges;
- text is readable and not mirrored by accident (skip text on a mirrored half, or place it before mirroring and check);
- colors match the brief and the design is visible against the dark background;
- the transparent areas match the template shown beside it.

Adjust and repeat until it looks right. The flat template is not the 3D car, so panels can be rotated or mirrored on the vehicle; mention that to the user.

## Step 5: Deliver

Give the user the final PNG file(s) and the preview, plus these instructions:

1. **Tesla app** (version 4.59.0 or later): Creations, then Wrap, then Upload.
2. **Or USB drive**: format it as exFAT or FAT32 (MS-DOS FAT on Mac; ext3 and ext4 also work; NTFS is not supported), create a folder named `Wraps` at the root, and copy the PNGs into it. The drive must not contain map or firmware updates.
3. **In the car**: Toybox, then Paint Shop, then the Wraps tab.
4. Up to 10 wraps can be loaded from the app and up to 10 from USB.

These wraps change only the car's on-screen visualization. They are not physical vinyl wraps.

## Advanced features

These are optional. Every wrap they produce still goes through Step 3 (validate) and Step 4 (preview).

### Baked finishes

Paint Shop draws wraps with a flat shader, so metallic, iridescent, carbon and satin looks must be painted into the PNG. Add a finish while converting an image:

```bash
python3 scripts/convert_image_to_wrap.py \
  --input art.jpg --template templates/modely-2025-premium/template.png \
  --output output/My_Wrap.png --finish metallic --finish-strength 0.6
```

`--finish` is one of `none`, `metallic`, `iridescent` (alias `chameleon`), `carbon`, `satin`. `--finish-strength` is 0.0 to 1.0 (default 0.6). The same finishes are available in Python:

```python
from tesla_wrap.utils import apply_finish

base = apply_finish(base, "iridescent", strength=0.6)
```

`tesla_wrap.effects` also exposes `metallic`, `iridescent`, `carbon` and `satin` directly. `generate_data_wrap.py` and `tesla-wrap data` accept the same `--finish` flags. `--sanitize-filename` is available on the generators.

### Data-driven wraps

```bash
# Topographic contours from procedural terrain
python3 scripts/generate_data_wrap.py topo --template templates/modely-2025-premium/template.png \
  --output output/Topo.png --seed 7 --levels 14 --base-color "#101418" --accent-color "#7fd1c8"

# Topographic contours shaped by a GPX route (uses <ele> when present)
python3 scripts/generate_data_wrap.py topo --template templates/modely-2025-premium/template.png \
  --output output/Route_Topo.png --gpx route.gpx

# Night-sky chart for a date and place (built-in bright-star catalog, no network)
python3 scripts/generate_data_wrap.py starmap --template templates/modely-2025-premium/template.png \
  --output output/Stars.png --date 2026-12-24 --time 22:00 --lat 34.0 --lon -118.0

# Audio waveform from a WAV file, or a synthetic pulse from a seed
python3 scripts/generate_data_wrap.py waveform --template templates/modely-2025-premium/template.png \
  --output output/Wave.png --wav song.wav
python3 scripts/generate_data_wrap.py waveform --template templates/modely-2025-premium/template.png \
  --output output/Pulse.png --seed 3
```

The star chart is a horizon view: zenith at the center, horizon at the rim, north up. Latitude is north-positive and longitude is east-positive. Use a location the user chooses; do not infer or store a private location. Waveforms are mirrored left to right by default. `--no-mirror` draws the waveform across the full canvas width. WAV input must be uncompressed PCM.

Ask the user before using a personal route file or location, and do not put coordinates in file names.

### Panel-aware placement

Island IDs `island_0`, `island_1`, ... are ordered by area, largest first. Inspect first, then place artwork on specific panels. Placement is clipped to the chosen island, so it does not bleed across UV seams.

```bash
python3 scripts/panel_composer.py --template templates/modely-2025-premium/template.png \
  --inspect --output output/islands.png

python3 scripts/panel_composer.py --template templates/modely-2025-premium/template.png \
  --output output/Logo_Wrap.png --base-color "#111318" \
  --place island_0=logo.png:mode=contain:scale=0.7 \
  --place island_2=decal.png:rot=90:mode=contain
```

`--place` options: `rot=<degrees>`, `scale=<factor>`, `mode=cover|contain`. Repeat `--place` for more panels. Use `--base-wrap existing.png` instead of `--base-color` to add artwork on top of an existing wrap. The inspect map labels each island and gives a rough position (upper center, middle left, and so on). Confirm which island is the hood, a side, or a bumper by looking at the map, because layouts differ by model.

### 2026 Holiday Update pack

```bash
python3 scripts/generate_holiday_pack.py \
  --template templates/modely-2025-premium/template.png \
  --output-dir output/holiday --plate-text "HOLIDAY" --prefix Holiday
```

Writes three coordinated PNGs:

| File | What it is | Where it goes |
| --- | --- | --- |
| `Holiday_Wrap.png` | Full wrap, masked to the template, under 1 MB | Tesla app: Creations > Wrap > Upload, or USB `Wraps/` folder. In the car: Toybox > Paint Shop > Wraps. |
| `Holiday_Decal.png` | 512x512 PNG with a transparent background | Tesla app 4.63.5+: Creations > Decals. In the car, in Park: Toybox > Paint Shop > Decals. Needs car software 2026.44.25+ and is listed for Model 3, Model Y and Cybertruck with the AMD computer. |
| `Holiday_Plate.png` | 420x200 license plate background, under 500 KB | USB folder `LicensePlate` (case-sensitive). In the car: Toybox > Paint Shop > Customize > License Plate > Background. |

Tesla has not published file rules for decals. 512x512 transparent PNG is a practical default; if the app rejects it, follow the app. Plate backgrounds are commonly 420x200 or 400x200 PNG under 500 KB for North American plates, and 420x100 for longer European plates. Use `--base-color`, `--accent-color` and `--decal-text` to change the palette or decal text. Validate the wrap with the default wrap rules, the decal with `--asset-type decal`, and the plate with `--asset-type plate`.

### Interactive 3D preview

```bash
python3 scripts/preview_3d.py --wrap output/My_Wrap.png \
  --template templates/modely-2025-premium/template.png \
  --output output/preview3d.html
```

Open the HTML file in a browser. It shows a stylized, orbitable 3D vehicle with the wrap on the hood, sides, front and rear, next to the 2D UV map. Optional flags: `--model` to pick the shell family, `--title` for the page title, and `--vendor-three` to bundle Three.js for offline viewing. The studio includes vehicle shells for Model 3, Model Y, Cybertruck, Model S and Model X, preview-only Glossy / Metallic / Satin / Matte finishes, a "Show true colors" toggle, drag-and-drop PNG wrap swap, and 2x PNG snapshot export. If Three.js or WebGL is unavailable, the page shows a flat fallback view. Glass roofs stay glass when the template center is unpainted. The 3D shell is approximate, so confirm the final look in the car's Paint Shop. The HTML embeds the wrap image, so share it only if the wrap itself is fine to share.

## Privacy

Keep outputs generic. Do not put personal names, vehicle nicknames, locations or local file paths into file names, designs or documentation unless the user asks for that text in the design itself.
