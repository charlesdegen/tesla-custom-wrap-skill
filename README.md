# Tesla Custom Wraps Skill

A Grok Bot / Cursor agent skill, with command-line tools, for creating custom [Tesla Paint Shop](https://github.com/teslamotors/custom-wraps) wraps. It converts an image into a valid wrap, helps design wraps from a concept, checks every file against Tesla's requirements, and builds a preview sheet.

The wraps are for the car's 3D visualization in Paint Shop. They are not physical vinyl.

## What it does

- Downloads Tesla's official templates for all 12 supported vehicle variants.
- Converts any image, artwork, logo, texture or generated image into a wrap: cover, contain or tiled, optional mirror symmetry, automatic masking to the template, and compression under 1 MB.
- Provides drawing utilities for procedural designs: vector layers, noise, blending, symmetry and safe saving.
- Validates PNG format, dimensions, file size, file name and alpha-mask alignment.
- Renders a labeled side-by-side preview so the result can be checked visually.

## Install

Clone this repository, then install the Python dependencies:

```bash
git clone https://github.com/<your-account>/tesla-custom-wrap-skill.git
cd tesla-custom-wrap-skill
python3 -m pip install -r requirements.txt
```

Python 3.10 or newer is recommended. `git` is used to fetch Tesla's templates.

### Use it as an agent skill

Copy the repository folder into your skills directory so that `SKILL.md` is at the top of the skill folder.

- **Grok Bot:** add the folder as a skill, or upload it where your workspace manages skills.
- **Cursor:** place the folder in `.cursor/skills/tesla-custom-wraps/` in a project, or in `~/.cursor/skills/tesla-custom-wraps/` for all projects.

Then ask the agent something like "Turn this image into a wrap for my Model Y" or "Design a carbon and blueprint wrap". The agent follows `SKILL.md`.

## Command-line usage

Fetch the templates and find the one for your vehicle:

```bash
python3 scripts/fetch_templates.py --list
python3 scripts/fetch_templates.py --model modely-2025-premium
```

Convert an image into a wrap:

```bash
python3 scripts/convert_image_to_wrap.py \
  --input artwork.jpg \
  --template templates/modely-2025-premium/template.png \
  --output output/My_Wrap.png \
  --mode cover
```

Other placement modes:

```bash
# Fit a logo completely, on a dark background
python3 scripts/convert_image_to_wrap.py --input logo.png \
  --template templates/model3-2024-performance/template.png \
  --output output/Logo_Wrap.png --mode contain --bg-color "#101010"

# Repeat a pattern, mirrored left to right
python3 scripts/convert_image_to_wrap.py --input pattern.png \
  --template templates/modely/template.png \
  --output output/Pattern_Wrap.png --mode tile --tile-scale 0.2 --mirror
```

Validate and preview:

```bash
python3 scripts/validate_wrap.py output/My_Wrap.png --template templates/modely-2025-premium/template.png
python3 scripts/preview.py output/*.png --template templates/modely-2025-premium/template.png --output output/preview.png
```

`validate_wrap.py` exits with a non-zero status if any file fails.

For procedural designs, import `scripts/wrap_utils.py`. See `SKILL.md` for an example.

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
python3 scripts/convert_image_to_wrap.py --input art.jpg \
  --template templates/modely-2025-premium/template.png \
  --output output/Metallic.png --finish metallic --finish-strength 0.6
```

Finishes: `none`, `metallic`, `iridescent` (alias `chameleon`), `carbon`, `satin`. Strength is 0.0 to 1.0. They are painted into the PNG because Paint Shop uses a flat shader. The same functions are importable from `scripts/effects.py` and `scripts/wrap_utils.py`.

### Data-driven wraps

```bash
python3 scripts/generate_data_wrap.py topo --template templates/modely-2025-premium/template.png --output output/Topo.png --seed 7 --levels 14
python3 scripts/generate_data_wrap.py topo --template templates/modely-2025-premium/template.png --output output/Route_Topo.png --gpx route.gpx
python3 scripts/generate_data_wrap.py starmap --template templates/modely-2025-premium/template.png --output output/Stars.png --date 2026-12-24 --lat 34.0 --lon -118.0
python3 scripts/generate_data_wrap.py waveform --template templates/modely-2025-premium/template.png --output output/Wave.png --wav song.wav
```

### Panel-aware placement

```bash
python3 scripts/panel_composer.py --template templates/modely-2025-premium/template.png --inspect --output output/islands.png
python3 scripts/panel_composer.py --template templates/modely-2025-premium/template.png --output output/Logo_Wrap.png \
  --base-color "#111318" --place island_0=logo.png:mode=contain:scale=0.7
```

### 2026 Holiday Update pack

```bash
python3 scripts/generate_holiday_pack.py --template templates/modely-2025-premium/template.png \
  --output-dir output/holiday --plate-text "HOLIDAY"
```

| Asset | Load it here |
| --- | --- |
| Wrap | App: Creations > Wrap > Upload, or USB `Wraps/`. Car: Toybox > Paint Shop > Wraps. |
| Decal (512x512 transparent PNG) | App 4.63.5+: Creations > Decals. Car, in Park: Toybox > Paint Shop > Decals. Car software 2026.44.25+. Listed for AMD Model 3, Model Y and Cybertruck. |
| License plate background (420x200 PNG) | USB folder `LicensePlate`. Car: Toybox > Paint Shop > Customize > License Plate > Background. |

Tesla has not published decal file requirements; 512x512 transparent PNG is a practical default.

### Interactive 3D preview

```bash
python3 scripts/preview_3d.py --wrap output/My_Wrap.png \
  --template templates/modely-2025-premium/template.png --output output/preview3d.html
```

The HTML file is self-contained except for Three.js, which loads from a CDN. Offline, it falls back to a flat view beside the UV map.

## Tesla Paint Shop image requirements

From Tesla's official repository:

- **Format:** PNG.
- **Resolution:** 512x512 to 1024x1024 pixels. Use the template size for best results. The Cybertruck template is 1024x768.
- **File size:** no larger than 1 MB.
- **File name:** alphanumeric characters, underscores, dashes and spaces only, max 30 characters.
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
requirements.txt              Python dependencies
references/tesla-wrap-specs.md  Tesla's specifications, collected
scripts/fetch_templates.py    Download templates and resolve a model
scripts/convert_image_to_wrap.py  Convert an image into a wrap
scripts/wrap_utils.py         Procedural drawing utilities
scripts/wrap_common.py        Shared helpers
scripts/validate_wrap.py      Check wraps against Tesla's rules
scripts/preview.py            Labeled preview sheet
scripts/effects.py            Baked metallic, iridescent, carbon and satin finishes
scripts/generate_data_wrap.py Topographic, star-chart and waveform wraps
scripts/panel_composer.py     UV island map and panel placement
scripts/generate_holiday_pack.py  Wrap, decal and license plate pack
scripts/preview_3d.py         Interactive 3D preview HTML
assets/preview3d.html         Viewer template used by preview_3d.py
```

`templates/` and `output/` are created when you run the tools and are ignored by git.

## Credits and license

Templates and specifications come from Tesla's [custom-wraps](https://github.com/teslamotors/custom-wraps) repository and are downloaded, not redistributed, by this project. Tesla is a trademark of Tesla, Inc. This project is not affiliated with or endorsed by Tesla.

The code in this repository is released under the [MIT License](LICENSE).
