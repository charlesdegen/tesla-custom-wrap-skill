# Design and verification workflows

Start with the [installation steps](../README.md#install). Commands below use a POSIX shell and the same `$template` variable throughout. Keep designs and review files in a separate output directory. Existing outputs at the same path can be replaced.

## Manage templates

```bash
tesla-wrap fetch --list
template="$(tesla-wrap fetch --model modely-2025-premium)"
```

`--list` alone reads the built-in catalog and checks local files offline. On the first fetch, Git downloads the template PNGs and READMEs from [Tesla](https://github.com/teslamotors/custom-wraps) into `./templates/` in the calling directory. Later calls reuse this checkout. The model option prints a single absolute path unless combined with `--list`.

| Need | Command |
| --- | --- |
| Fetch into a shared directory | `tesla-wrap fetch --dest "$HOME/wrap-templates" --model cybertruck` |
| Use a directory containing model subfolders without changing it | `tesla-wrap fetch --source "$HOME/wrap-templates" --model cybertruck` |
| Update the default Git checkout | `tesla-wrap fetch --update` |
| Record the exact upstream revision | `git -C templates rev-parse HEAD` |

If you already have the correct PNG, set `template="/path/to/template.png"` and skip Git. Only fetch and the optional 3D library download need network access once dependencies are installed.

## Convert artwork

```bash
tesla-wrap convert --template "$template" --input artwork.jpg -o output/Photo.png --mode cover
tesla-wrap convert --template "$template" --input pattern.png -o output/Pattern.png \
  --mode tile --tile-scale 0.2 --mirror --finish satin --finish-strength 0.6
```

- **Cover** fills the canvas and crops overflow around the center. **Contain** fits the entire source on a background such as `--bg-color "#101418"`. The vehicle mask can still hide a centered image. Use panel placement for text and logos.
- **Tile** repeats the source. A scale of 0.2 makes a tile one fifth of the canvas width. `--mirror` copies the left half onto the right, reversing any text. Use `--resample nearest` for pixel art.
- **Finish** changes the actual PNG. Both `convert` and `data` support `none`, `metallic`, `iridescent` (also `chameleon`), `carbon` and `satin`. Strength ranges from 0 to 1.
- **Filename** warnings do not rename the output automatically. Add `--sanitize-filename` and use the printed path in subsequent commands. If the file cannot be compressed cleanly, simplify the design or try `--size 800`.

![Five baked finishes on a synthetic mask](../docs/images/finishes.png)

## Place a logo

```bash
tesla-wrap panels --template "$template" --inspect -o output/Islands.png
```

Read the labeled map before choosing a target. IDs rank connected regions by area, starting at `island_0`. They vary by template. One connected area may span several panels, particularly on Cybertruck.

![Labeled synthetic mask with connected regions sorted by area](../docs/images/panel_inspect.png)

Replace the example ID with the region you identified. The image is centered inside that region’s bounding box, then clipped to its mask.

```bash
tesla-wrap panels --template "$template" --base-color "#111318" \
  --place "island_0=logo.png:mode=contain:scale=0.7:rot=90" -o output/Badge.png
tesla-wrap validate output/Badge.png --template "$template"
tesla-wrap preview output/Badge.png --template "$template" -o output/Badge_Sheet.png
```

Repeat `--place` for other panels. Use `--base-wrap output/Contour.png` to layer over an existing design for the same template. Check the sheet and confirm the final rotation on the vehicle.

## Generate a pattern

```bash
tesla-wrap data topo --template "$template" --seed 7 --levels 14 -o output/Contour.png
tesla-wrap data starmap --template "$template" --date 2026-12-24 --time 22:00 \
  --lat 34 --lon -118 -o output/Stars.png
tesla-wrap data waveform --template "$template" --seed 3 --no-mirror -o output/Pulse.png
tesla-wrap validate output/Contour.png output/Stars.png output/Pulse.png --template "$template"
tesla-wrap preview output/Contour.png output/Stars.png output/Pulse.png -o output/Compare.png
```

All three generators accept `--base-color "#15243a" --accent-color "#e9ad59"`. Add `--size 800` to export the same design at a smaller size, keeping the template, seed and other options fixed. Art renders at native resolution before resizing and masking.

- **Topo** generates seeded terrain. Add `--gpx route.gpx` to shape it around a track or route. Missing, incomplete or nearly flat elevations produce an illustrative profile. The visible route may reveal personal locations.
- **Starmap** takes north-positive latitude, east-positive longitude and local mean solar time. Time zones and daylight saving are excluded. The built-in stars and synthetic background form an artistic chart. Use `--field-stars 0` to omit the synthetic points.
- **Waveform** uses a synthetic signal unless you supply `--wav file.wav` with uncompressed PCM audio. The default mirrors the two halves. Use `--no-mirror` for a continuous waveform.

## Draw with Python

Run this example from a workspace with the default templates checkout. Coordinates use native template pixels.

```python
from tesla_wrap.utils import Layer, WrapTemplate, over, save_wrap

tpl = WrapTemplate("templates/modely-2025-premium/template.png")
base = tpl.blank((16, 18, 22))
stripes = Layer(tpl)
for y in range(0, tpl.height, 90):
    stripes.line([(0, y), (tpl.width, y + 140)], (70, 190, 230), w=6, a=210)
save_wrap(over(base, stripes.arr()), tpl, "output/Stripes.png")
```

`save_wrap` applies the alpha mask. Validate and inspect the resulting PNG as you would a converted image. See [the drawing helpers](../tesla_wrap/utils.py) for other shapes, noise and blending functions.

## Make a coordinated pack

```bash
tesla-wrap holiday --template "$template" --output-dir output/holiday \
  --prefix Holiday --plate-text HOLIDAY --decal-text SEASON
```

This command validates each file. The shared prefix is sanitized to at most 20 characters so the three suffixes remain distinct. Keep labels short for readability. Each allows up to 32 printable characters on one line.

![Synthetic snowflake wrap, transparent decal and plate background](../docs/images/holiday_pack.png)

To recheck the files individually, use explicit asset types. See the [accessory profiles](tesla-wrap-specs.md#accessory-checks) before transfer.

```bash
tesla-wrap validate output/holiday/Holiday_Wrap.png --template "$template"
tesla-wrap validate output/holiday/Holiday_Decal.png --asset-type decal
tesla-wrap validate output/holiday/Holiday_Plate.png --asset-type plate
```

## Inspect the 3D preview

```bash
tesla-wrap preview3d --wrap output/Contour.png --template "$template" \
  --model modely-2025-premium --title "Contour · Model Y" --vendor-three -o output/Studio.html
```

- The default HTML embeds your artwork and loads pinned Three.js modules from jsDelivr when opened. For a private or disconnected review, `--vendor-three` downloads those files during generation, checks their SHA-256 digests and embeds them with the license. Open that single file offline in a WebGL-capable browser. If the modules or WebGL are unavailable, the page displays a flat view.
- Keep the original template folder name or pass the exact `--model` slug. An unrecognized square template defaults to a sedan. Changing the vehicle control changes only the shell. Rebuild from the correct template when changing vehicles.
- Drag to orbit, scroll or pinch to zoom. Drop another PNG made for the same layout to compare designs. This swaps only the preview. The finish and lighting controls and **Export 2x PNG** also affect the preview only.
- The 3D view samples approximate regions and fills gaps with an estimated color. Check the flat map for actual pixels and Paint Shop for final placement. The HTML contains the design, so share it only with intended recipients.

## Run from source

If package installation is unavailable, install the libraries from `requirements.txt` and run from the full source folder. This route does not create the `tesla-wrap` executable.

```bash
python -m pip install -r requirements.txt
python -m tesla_wrap fetch --list
python scripts/convert_image_to_wrap.py --help
python scripts/validate_wrap.py --help
python scripts/preview_3d.py --help
```

The wrappers import the adjacent `tesla_wrap/` package. Keep that directory and its `assets/` subfolder together with `scripts/`.

## Package the skill

From a Git checkout, export the committed skill without virtual environments, templates, credentials or generated designs. Review the tracked files before sharing.

```bash
git archive --format=zip --prefix=tesla-custom-wraps/ -o tesla-custom-wraps.zip HEAD \
  SKILL.md README.md LICENSE pyproject.toml requirements.txt tesla_wrap scripts references docs
```

Extract the archive and keep the `tesla-custom-wraps/` folder intact. A Python wheel installs the CLI and its viewer. Use the skill folder for agent discovery and its references.

## Test the package

From a development checkout, run the offline suite after installing development dependencies. The installed quickstart test runs in a separate directory so missing package data surfaces during CI.

```bash
python -m pip install -e ".[dev]"
ruff check
ruff format --check
mypy
pytest
```

To test real templates, run `tesla-wrap fetch` and then `pytest tests/official_templates.py`. CI uses a [pinned upstream revision](tesla-wrap-specs.md) for these integration checks. They verify native output dimensions, size, exact alpha, shell selection and occupied preview regions. Confirm exact seams and orientation in the car.

### Browser checks

CI runs the viewer with the browser network disabled at desktop and phone widths. It checks the rendered canvas, controls, PNG replacement, 2× export dimensions, network isolation and the flat fallback. The generation step requires network access to retrieve the pinned Three.js files.

To reproduce from a source checkout with Node.js, Chrome, the CLI and templates already available, set `CHROME_BIN` to your Chrome executable. The example uses the Ubuntu executable name.

```bash
npm install --prefix build/viewer --ignore-scripts --no-audit --no-fund playwright-core@1.62.1
export NODE_PATH="$PWD/build/viewer/node_modules"
export CHROME_BIN="$(command -v google-chrome)"
bash tests/preview_browser.sh
```
