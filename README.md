# Tesla Custom Wraps Skill

A Grok Bot / Cursor agent skill, with command-line tools, for creating custom [Tesla Paint Shop](https://github.com/teslamotors/custom-wraps) wraps. It converts an image into a valid wrap, helps design wraps from a concept, checks every file against Tesla's requirements, and builds 2D and 3D previews.

The wraps are for the car's 3D visualization in Paint Shop. They are not physical vinyl.

[![CI](https://github.com/charlesdegen/tesla-custom-wrap-skill/actions/workflows/ci.yml/badge.svg)](https://github.com/charlesdegen/tesla-custom-wrap-skill/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/python-3.10+-blue.svg)](https://www.python.org/downloads/)
[![Ruff](https://img.shields.io/badge/lint-ruff-261230.svg)](https://github.com/astral-sh/ruff)

## What it does

- Downloads Tesla's official templates for all 12 supported vehicle variants.
- Converts any image, artwork, logo, texture or generated image into a wrap: cover, contain or tiled, optional mirror symmetry, automatic masking to the template, and compression under 1 MB.
- Provides drawing utilities for procedural designs: vector layers, noise, blending, symmetry and safe saving.
- Validates wraps, holiday decals, and license-plate backgrounds.
- Renders a labeled side-by-side preview and an interactive 3D studio preview.

## Install

Clone this repository, then install the package:

```bash
git clone https://github.com/charlesdegen/tesla-custom-wrap-skill.git
cd tesla-custom-wrap-skill
python3 -m pip install -e ".[dev]"
```

Python 3.10 or newer is required. `git` is used to fetch Tesla's templates. A lighter runtime install is `python3 -m pip install -r requirements.txt` plus `python3 -m pip install -e .`.

### Use it as an agent skill

Copy the repository folder into your skills directory so that `SKILL.md` is at the top of the skill folder.

- **Grok Bot:** add the folder as a skill, or upload it where your workspace manages skills.
- **Cursor:** place the folder in `.cursor/skills/tesla-custom-wraps/` in a project, or in `~/.cursor/skills/tesla-custom-wraps/` for all projects.

Then ask the agent something like "Turn this image into a wrap for my Model Y" or "Design a carbon and blueprint wrap". The agent follows `SKILL.md`.

## Quickstart

```bash
tesla-wrap fetch --model modely-2025-premium
tesla-wrap convert --input artwork.jpg --template templates/modely-2025-premium/template.png -o output/My_Wrap.png
tesla-wrap validate output/My_Wrap.png --template templates/modely-2025-premium/template.png
tesla-wrap preview output/My_Wrap.png --template templates/modely-2025-premium/template.png -o output/preview.png
```

The same steps still work with the backwards-compatible wrappers:

```bash
python3 scripts/fetch_templates.py --model modely-2025-premium
python3 scripts/convert_image_to_wrap.py --input artwork.jpg --template templates/modely-2025-premium/template.png --output output/My_Wrap.png
python3 scripts/validate_wrap.py output/My_Wrap.png --template templates/modely-2025-premium/template.png
python3 scripts/preview.py output/My_Wrap.png --template templates/modely-2025-premium/template.png --output output/preview.png
```

## Pipeline

```mermaid
flowchart LR
  fetch[Fetch official template] --> design[Convert image or draw wrap]
  design --> validate[Validate wrap / decal / plate]
  validate --> preview[2D sheet and 3D studio]
  preview --> deliver[Upload to Paint Shop]
```

## Command-line usage

Fetch the templates and find the one for your vehicle:

```bash
tesla-wrap fetch --list
tesla-wrap fetch --model modely-2025-premium
```

Convert an image into a wrap:

```bash
tesla-wrap convert \
  --input artwork.jpg \
  --template templates/modely-2025-premium/template.png \
  --output output/My_Wrap.png \
  --mode cover
```

Other placement modes:

```bash
# Fit a logo completely, on a dark background
tesla-wrap convert --input logo.png \
  --template templates/model3-2024-performance/template.png \
  --output output/Logo_Wrap.png --mode contain --bg-color "#101010"

# Repeat a pattern, mirrored left to right
tesla-wrap convert --input pattern.png \
  --template templates/modely/template.png \
  --output output/Pattern_Wrap.png --mode tile --tile-scale 0.2 --mirror
```

Validate and preview:

```bash
tesla-wrap validate output/My_Wrap.png --template templates/modely-2025-premium/template.png
tesla-wrap preview output/*.png --template templates/modely-2025-premium/template.png --output output/preview.png
```

`validate` exits with a non-zero status if any file fails.

For procedural designs, import `tesla_wrap.utils`. See `SKILL.md` for an example.

## Supported models

| Slug | Vehicle |
| --- | --- |
| `cybertruck` | Cybertruck |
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

## Advanced features

### Baked finishes

```bash
tesla-wrap convert --input art.jpg \
  --template templates/modely-2025-premium/template.png \
  --output output/Metallic.png --finish metallic --finish-strength 0.6
```

Finishes: `none`, `metallic`, `iridescent` (alias `chameleon`), `carbon`, `satin`. Strength is 0.0 to 1.0. They are painted into the PNG because Paint Shop uses a flat shader.

![Synthetic finish contact sheet](docs/images/finishes.png)

### Data-driven wraps

```bash
tesla-wrap data topo --template templates/modely-2025-premium/template.png --output output/Topo.png --seed 7 --levels 14
tesla-wrap data topo --template templates/modely-2025-premium/template.png --output output/Route_Topo.png --gpx route.gpx
tesla-wrap data starmap --template templates/modely-2025-premium/template.png --output output/Stars.png --date 2026-12-24 --lat 34.0 --lon -118.0
tesla-wrap data waveform --template templates/modely-2025-premium/template.png --output output/Wave.png --wav song.wav
```

Waveforms mirror left to right by default. `--no-mirror` draws the waveform across the full canvas width.

![Synthetic topographic, star-chart, and waveform wraps](docs/images/data_wraps.png)

### Panel-aware placement

```bash
tesla-wrap panels --template templates/modely-2025-premium/template.png --inspect --output output/islands.png
tesla-wrap panels --template templates/modely-2025-premium/template.png --output output/Logo_Wrap.png \
  --base-color "#111318" --place island_0=logo.png:mode=contain:scale=0.7
```

![Synthetic UV island inspect map](docs/images/panel_inspect.png)

### 2026 Holiday Update pack

```bash
tesla-wrap holiday --template templates/modely-2025-premium/template.png \
  --output-dir output/holiday --plate-text "HOLIDAY"
```

| Asset | Load it here |
| --- | --- |
| Wrap | App: Creations > Wrap > Upload, or USB `Wraps/`. Car: Toybox > Paint Shop > Wraps. |
| Decal (512x512 transparent PNG) | App 4.63.5+: Creations > Decals. Car, in Park: Toybox > Paint Shop > Decals. Car software 2026.44.25+. Listed for AMD Model 3, Model Y and Cybertruck. |
| License plate background (420x200 PNG) | USB folder `LicensePlate`. Car: Toybox > Paint Shop > Customize > License Plate > Background. |

Validate the accessory files with the matching mode:

```bash
tesla-wrap validate output/holiday/Holiday_Wrap.png --template templates/modely-2025-premium/template.png
tesla-wrap validate output/holiday/Holiday_Decal.png --asset-type decal
tesla-wrap validate output/holiday/Holiday_Plate.png --asset-type plate
```

`--asset-type auto` guesses wrap, decal, or plate from the image size. Tesla has not published decal file requirements; 512x512 transparent PNG is a practical default. Plate backgrounds must be 420x200, 400x200, or 420x100 and at most 500 KB.

![Synthetic holiday wrap, decal, and plate](docs/images/holiday_pack.png)

### Interactive 3D preview

```bash
tesla-wrap preview3d --wrap output/My_Wrap.png \
  --template templates/modely-2025-premium/template.png --output output/preview3d.html
```

The HTML file embeds the wrap. Three.js loads from a pinned CDN by default; pass `--vendor-three` to bundle the library next to the HTML for offline viewing. If WebGL is unavailable, the page falls back to a flat view. The studio includes vehicle shells for Model 3, Model Y, Cybertruck, Model S, and Model X, preview-only finish presets, a true-color toggle, drag-and-drop wrap swap, and 2x PNG export. Glass roofs stay glass when the template center is unpainted.

## Tesla Paint Shop image requirements

From Tesla's official repository:

- **Format:** PNG.
- **Resolution:** 512x512 to 1024x1024 pixels. Use the template size for best results. The Cybertruck template is 1024x768.
- **File size:** no larger than 1 MB.
- **File name:** alphanumeric characters, underscores, dashes and spaces only. The 30-character limit applies to the full filename, including `.png`, so a 26-character stem is the longest safe name. `--sanitize-filename` rewrites a bad name to fit that rule.
- **Count:** up to 10 wraps from the mobile app and up to 10 from a USB drive.

## Load a wrap into your Tesla

1. **Mobile app** (version 4.59.0 or later): Creations, then Wrap, then Upload.
2. **USB drive:** format the drive as exFAT or FAT32 (MS-DOS FAT on a Mac; ext3 and ext4 are also supported; NTFS is not). Create a folder named `Wraps` at the root of the drive and put the PNG files inside it. The drive must not contain map or firmware updates.
3. **In the car:** Toybox, then Paint Shop, then the Wraps tab.

## Repository layout

```
SKILL.md                      Agent instructions
README.md                     This file
LICENSE                       MIT
pyproject.toml                Package metadata, CLI entry point, lint and test config
requirements.txt              Runtime dependency bounds
references/tesla-wrap-specs.md  Tesla's specifications, collected
tesla_wrap/                   Installable package and tesla-wrap CLI
scripts/                      Backwards-compatible wrappers around tesla_wrap
assets/preview3d.html         Viewer template used by preview3d
docs/images/                  Synthetic README showcase images
tests/                        Offline pytest suite
```

`templates/` and `output/` are created when you run the tools and are ignored by git.

Showcase images in `docs/images/` are generated synthetically with `python3 scripts/make_showcase.py`. They use a generic mask and fixed seeds.

## Credits and license

Templates and specifications come from Tesla's [custom-wraps](https://github.com/teslamotors/custom-wraps) repository and are downloaded, not redistributed, by this project. Tesla is a trademark of Tesla, Inc. This project is not affiliated with or endorsed by Tesla.

The code in this repository is released under the [MIT License](LICENSE).
