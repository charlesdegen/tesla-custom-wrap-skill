# Design and verification workflows

To create or inspect a wrap in your browser, [open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/). For command-line work, start with the [installation steps](../README.md#install). Commands below use a POSIX shell and the same `$template` variable throughout. Keep designs and review files in a separate output directory. Existing outputs at the same path can be replaced.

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

If you already have the correct PNG, set `template="/path/to/template.png"` and skip Git. After setup, only template fetching and loading the 3D dependencies require network access.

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

### Create a wrap in Wrap Studio

Open [Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) and choose the exact template. For a quick start, select **Gallery** and remix a design. Save an open project first if you want a separate copy. Gallery backgrounds, AI artwork, AI patterns and raw uploads default to **Full-body artwork → Full body → Seamless wrap**. To upgrade an older design, select its background and choose those settings. Use **Check wrap** to inspect a finished template PNG.

For free-form generation, open **AI artwork** and describe the subject, background, colors and medium. Try “a golden dragon weaving through red clouds, intricate decorative ink.” Choose **Generate wrap**, review the terms, then download the local model once on an unmetered connection. With **Live preview** on, pause after an edit to update the same layer. Use the dice for a different composition or **Stop** to cancel. The small image downloads the square source. **Explore 10** varies the random seed. **Try 10 styles** keeps the original seed and adds ten different art directions. Tap a thumbnail for a larger comparison. Toggle between completed sets without another generation. **Save sheet** downloads the current set of previews. Choosing a result commits one layer edit. Cancel leaves the original project unchanged. To retain one result while experimenting, duplicate the layer and hide the copy. Save a private project before leaving.

1. **Try a pattern instead.** Choose **AI patterns**, enter a pattern and palette, and select a thumbnail. Compare the three alternatives on the car with the arrows. **Cancel** discards them. **Add design** inserts the chosen pattern above earlier patterns. **AI variations** can use a selected layer’s colors. The [AI guide](../docs/editor-roadmap.md) covers model downloads and limits.
2. **Add artwork.** Choose **Image** or drop a JPG, PNG or WebP up to 25 MiB, 50 megapixels and 16,384 pixels per side. Each layer uses a still frame at up to 2,048 pixels on the longest side. For a decal, switch **Layout** to **One placement**. **Remove background** isolates a subject. Brush in **Erase** or **Restore** mode and check against light and dark backgrounds. **Reset mask** returns to the model result. After applying, **Restore** brings back the original working image.
3. **Add lettering.** Choose **Text**, type a name or number and select a typeface and color. Select the layer and choose **Edit text** to change it later. A project supports up to 12 layers within a shared 18 × 1,024² pixel budget including restored sources. Use the arrows to reorder, the eye to show or hide and the padlock to prevent edits. Undo and redo use Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z.
4. **Position each layer.** In **Move layer**, drag on the paint and pinch or scroll to resize. **Full-body artwork** places the subject on both sets of doors, hood and rear. Choose a target with **Panels**. **Fit subject** estimates the image’s focal point and frames it in the painted band. **Fill panels** uses the centered crop. Both reset position, rotation and scale. Duplicate the layer before trying different placements on different panels. Uploads and AI artwork start at 100% scale. Pattern recipes set their own scale. Keep **Image edges → Seamless wrap** to carry a design across the corners. Alternatives include **Blend colors** for a soft border, **Reflect image** for a texture or **Show layer below** to end the layer at the image boundary. For a single decal, scale measures width as a percentage of car length. Adjust rotation and opacity, then set the base color from a swatch or picker. Switch to **Orbit car** to rotate or zoom the camera. For side panels use **Both sides · readable** for lettering and **Both sides · mirrored** for directional graphics. **Repeat across car** tiles a texture along the surface, with a mirrored return at the center of the nose and tail. Both sides of a matched seam sample the same artwork coordinates. A wide gap or sharp change in surface direction still needs visual review.
5. **Check the result.** Choose **Review all six views** for a single comparison of the current lighting, finish and graphics. Select a view to move the editor camera there, or save the preview sheet. Choose **Inspect**. Follow any view shortcuts, then review both doors, roof, wheel openings and corners by eye. The numbered grid and wrap map trace a point on the 3D surface to a pixel in the PNG. The preview mesh supplies positions and normals for each projected layer. Use the [circle grid and alignment checks](../docs/panel-alignment.md) for seams and curved panels. Review the actual result in Paint Shop.
6. **Keep an editable copy.** Choose **Projects → Save project** before closing or refreshing. Open the downloaded `wrap-*.wrap.json` with **Projects → Open project**. Keep this file private. It includes hidden layers, image names and the working originals behind cutouts. Generated pixels reopen as image layers. Prompts and the live generation session stay out of the project. For public sharing follow the [gallery guide](../community/README.md).
7. **Export.** Choose **Download wrap PNG** for a 1024 × 1024 PNG, or 1024 × 768 on Cybertruck. The native alpha channel is retained. Above 980,000 bytes, the editor tries reducing RGB precision, then averaging small groups of pixels. Reopen a detail-reduced export under **Check wrap** before transfer. Camera lighting, guides and original photo metadata stay out of the PNG.

#### Move a design to another model

- **Editable project** — Choose **Convert design** or select another model and trim. Positions scale with the body dimensions. Reposition lettering and inspect the new seams. Save the result as a separate project. This gives you the most control.
- **Flat PNG** — Open the file in **Check wrap** on its original model. Choose **Convert wrap to another Tesla**, select the target and review the direct match percentage. The editor estimates colors where no corresponding surface exists. A matching mask does not establish correct artwork alignment. Inspect all sides and choose **Download converted PNG**.

### Customize a team or tech template

Open **Gallery**, select **MLB**, **NBA**, **NFL**, **NHL** or **Tech** and search by name, city or abbreviation. Toggle **Signature** and **Racing** without losing your search. The swatches show the three design colors. Select a card to replace your current design. Undo restores the previous project.

Signature pairs the club or product name with its mark on both sides. Racing places the mark on a wider swept panel and adds checked center stripes. The hood and rear carry separate projections of the same unmirrored mark, with placement calibrated to the vehicle. Two lower stripes follow one continuous height around the painted body. They stay on the sill while you move the artwork. Choose **Full-body artwork → Full body → Seamless wrap** for this projection. Check all six angles after resizing or moving the layer, particularly near lamp cutouts. Add a separate text layer for a name or jersey number.

Open `?vehicle=cybertruck&gallery=nfl` for a collection or `?vehicle=cybertruck&design=nfl-49ers&edition=race` for a specific Racing design. Omit `edition` for Signature. URLs open a starting design. Save a project to preserve edits.

[Source records](../pages/marks/README.md) supply the local logo, colors and background for each ID. The build merges these with the original name and search metadata into `collections-v2.json`. The browser requests marks only after a collection, project or design is opened. New projects store an allowlisted `livery-v2` ID and optional Racing edition. The original [catalog](../pages/collections.json) and `livery-v1` renderer preserve the earlier artwork when loading saved projects. System fonts can affect lettering across devices.

The [download gallery](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=cybertruck&design=nfl-49ers&edition=race) accepts the same team and trim parameters. Select any shot for the enlarged six-angle review. **Download PNG** runs the shared compositor on demand, using the selected mesh and mask without a WebGL context. **Edit in Studio** carries the vehicle, design and edition into the 3D editor. The NHL pack contains 64 wraps for the chosen vehicle. The MLB, NBA, NFL and tech pack contains 204. Both include Signature and Racing. ZIP files contain the original exports used for the review. Use the ZIP if your device cannot prepare the PNG or you need the exact archived file. Each vehicle still has a separate 15-design Studio and SpaceX pack.

### Check a PNG in Wrap Studio

1. Open [Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) and choose **Model** and **Year & trim**. **Get template** links to Tesla’s layout. Changing the selection reloads that vehicle’s sample.
2. Select **Check wrap**. Drop a transparent wrap PNG (512–1024 pixels per side) onto the page or choose **Open wrap PNG**. Review mask coverage and any spill. Partial designs can pass this check. Validate the original PNG against the selected template before transfer.
3. Turn on **Numbered grid**, zoom in and point or tap on the paint on both sides of a seam. Use the highlighted pixels on the flat map to adjust your source art. Choose **Replace wrap PNG** to inspect the revision or **Use sample** to reset.
4. Use **Save view** for a screenshot. Only the original flat wrap PNG goes to the car. Confirm seams and orientation in Paint Shop.

The browser loads a sample and a verified 3D mesh for your selected trim from the same GitHub Pages site. WebGL and a connection are required for the live 3D view. Your PNG and its filename stay in the tab. A link such as [Model 3 Performance](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=model3-2024-performance) shares only the [vehicle slug](tesla-wrap-specs.md#vehicle-templates).

### Generate a standalone preview

The CLI identifies the vehicle from the template’s alpha channel. Renaming the template preserves its identity. For an offline preview, run this command while connected.

```bash
tesla-wrap preview3d --wrap output/Contour.png --template "$template" \
  --model modely-2025-premium --title "Contour · Model Y" --vendor-three -o output/Studio.html
```

With `--vendor-three`, the generator verifies and embeds the modules, license and selected mesh. Open the resulting HTML file in a WebGL browser. To reuse a downloaded mesh, add `--mesh /path/to/modely-2025-premium.glb`. The file must match the digest for the selected trim. The HTML contains artwork and third-party mesh data. Keep it private unless you have permission to share the contents.

Omit `--vendor-three` for a smaller HTML file. It embeds your artwork and loads Three.js r160 from jsDelivr and one [pinned Wrap Factory GLB](https://github.com/bowiehole/wrap-factory/tree/c625ae67988e70226bfdc07feab5882939c95f01/docs/models) from GitHub or jsDelivr when opened. The mesh download ranges from 3.3 to 24.2 MB. The viewer checks its SHA-256 before loading it. The PNG stays local.

| Symptom | Resolution |
| --- | --- |
| Flat view with “Unknown mask” | Use the original template PNG. The viewer hashes its decoded alpha channel. Renaming a file works, editing or resizing the mask changes its identity. |
| Trim mismatch | Check the folder, filename, optional `--model` and actual template. A model flag cannot override the mask. Rebuild with the target template to change vehicles. |
| PNG rejected | Choose a transparent PNG for the same template. Check dimensions and alpha with `tesla-wrap validate`. Partial artwork can pass the mask check, so inspect the source pixels as well. |
| Flat view with “3D unavailable” | Check WebGL and connectivity. Rebuild using `--vendor-three` to avoid browser network dependencies. |
| Artwork jumps at a seam | Turn on **Alignment grid**, zoom and point at both edges. Note the coordinates and edit the corresponding islands in the original art. Rebuild and validate the PNG. |

The map uses zero-based pixels from the PNG’s top left. Grid cells are 64 pixels wide and high. Column A starts at x = 0, row 1 at y = 0. The viewer follows the [vehicle’s UV coordinates](vehicle-profiles.md#alignment-checks), including the Model Y L hatch rotation. Open or drop another PNG for the same template to compare. Controls, grid and snapshots never rewrite the wrap.

## Run Wrap Studio locally

Use Node.js 24 or newer and npm for the Pages build. From the repository root with your [virtual environment](../README.md#install) active, build and serve only the static output directory.

```bash
python -m pip install -e ".[dev]"
tesla-wrap fetch
npm install --prefix build/viewer --ignore-scripts --no-audit --no-fund esbuild@0.28.2 playwright-core@1.62.1
export NODE_PATH="$PWD/build/viewer/node_modules"
python pages/build.py --output dist/pages
python -m http.server 8000 --bind 127.0.0.1 --directory dist/pages
```

Open [localhost](http://127.0.0.1:8000/) and rerun the build after edits. The build downloads verified Three.js modules, ONNX Runtime Web, both model files and licenses, copies the reviewed gallery, generates the catalog and checks each sample’s alpha against its Tesla template. Stop the server with Ctrl+C.

The build also stages all 12 [Wrap Factory preview models](https://github.com/bowiehole/wrap-factory/tree/c625ae67988e70226bfdc07feab5882939c95f01/docs/models) under `models/<source-commit>/` in the site output. To reuse verified files, set `TESLA_MESH_DIR` to a directory containing the 12 original `<vehicle-slug>.glb` files before building. CI uses a sparse checkout of that revision. Missing or mismatched local files stop the build before it updates the site. Without the variable, the build downloads about 100 MB. Use a fresh output directory when changing the source revision or pack format.

The [Pages packer](../pages/mesh_pack.py) stores differences between consecutive triangle indices, groups bytes by place value and compresses the file with Zstandard. For Cybertruck, Model Y Premium, Performance and L the packer also separates sign bits from vertex attributes. Three of those meshes group components in triples. Performance keeps interleaved runs for better compression. Both transforms preserve every bit of the original vertices, normals and UV coordinates. The browser fetches two to five parts in parallel for the selected trim while it loads the editor and Three.js as one module. It checks each part, reverses the transform and verifies the original GLB digest before parsing. Across all 12 trims the compressed payloads total 23,582,376 bytes. The original files total 101,671,256 bytes before HTTP compression. The startup script ships inside the page, with a [pinned decoder](https://www.npmjs.com/package/zstddec/v/0.3.4) and [license](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/zstddec-LICENSE.txt) on the same origin.

Each sample has a lossless WebP preview and the original PNG. The build compares all RGBA bytes. Chrome decodes the preview with straight alpha before canvas compositing. If that fails the viewer loads the original PNG. Edge padding runs while the mesh is in transit. The featured gallery waits for the first 3D frame unless a direct link or visitor requests a design sooner. The browser can retry a single failed transfer without redownloading the other parts.

If WebAssembly is unavailable, a part fails verification or the decoder fails, the viewer requests the full GLB on Pages. When browser storage is available, the viewer saves one copy per visited trim and checks its SHA-256 again before reuse. The cache holds about 100 MB if you visit every trim. Clearing site data removes it. Storage restrictions do not prevent 3D preview. If the Pages copy is missing or fails SHA-256 verification, the viewer tries GitHub raw, jsDelivr and the [GitHub contents endpoint](https://docs.github.com/en/rest/repos/contents#get-repository-content) with the same digest. Model Y Performance skips jsDelivr because of its size. If all sources fail, the viewer keeps a flat preview. **Retry** bypasses the mesh cache and restores the linked design if you have kept the same vehicle and sample.

### Measure 3D startup

With the Node settings above and `CHROME_BIN` set to your Chrome executable, run from the checkout. The first command uses the actual public connection. The second uses the local server with Chrome simulating 100 Mbps down, 20 Mbps up and 40 ms latency.

```bash
export CHROME_BIN="$(command -v google-chrome)"
PAGES_EVIDENCE_DIR=output/public node tests/startup.cjs https://charlesdegen.github.io/tesla-custom-wrap-skill/ --rounds=3
PAGES_EVIDENCE_DIR=output/local node tests/startup.cjs http://127.0.0.1:8000/ --rounds=3 --broadband --budget-ms=1000
```

The test opens a fresh browser context per navigation, waits for an enabled camera and a painted body pixel, then switches to the side view. It reports each trim’s median, every individual result and resource timings in `startup.json`. The optional budget fails the command if any trim’s median reaches the threshold. One second is the target. Network throughput, server latency and GPU startup affect the result. The heaviest trim alone requires about 36.3 megabits of mesh data on its first visit.

### Publish the download gallery

#### Team and tech downloads

The [team release](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/tag/team-gallery-v2) includes two edition ZIPs, twelve trim ZIPs, [a CSV index](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/team-gallery-v2/Gallery.csv), SHA-256 checksums and a preview bundle. The Pages build checks the bundle hash, vehicle masks, model revisions, mark catalog and expected paths. Set `WRAP_TEAM_BUNDLE` to a local copy of `Team-Tech-Views.zip` to avoid downloading it again. The gallery loads small WebP views for the selected wrap. Only individual PNG export needs the shared mesh loader. Browsing and bulk downloads work without it.

The [NHL release](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/tag/nhl-gallery-v1) is independent. Its [index](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/nhl-gallery-v1/Gallery.csv) covers 32 clubs × 2 editions × 12 templates. Set `WRAP_NHL_BUNDLE` to a local copy of `NHL-Views.zip`. The build verifies each release against its own records in the shared catalog, so adding a league leaves the other downloads intact.

To reproduce from an existing team release, use its pinned Studio build and both edition ZIPs. Put them in `$ARCHIVE` alongside the build’s `collections-v2.json`. For each edition, copy the ZIP’s `Catalog.csv` to `Signature-catalog.csv` or `Racing-catalog.csv` and copy its checksum line from `SHA256SUMS.txt` into a file with the ZIP’s basename and the extension `.sha256`. Use a fresh `$OUTPUT` directory. Serve the matching build at the URL below. The renderer uses the same Playwright and Chrome setup as the [browser checks](#test-the-package).

```bash
python pages/team_assets.py packs "$ARCHIVE" "$OUTPUT"
node scripts/render_team_gallery.cjs http://127.0.0.1:8000/ "$OUTPUT"
python pages/team_assets.py views "$OUTPUT"
```

For NHL, use a separate pair of input and output folders and append `--nhl` to **all three commands**. Use `NHL-Signature.zip` and `NHL-Racing.zip` as the source archives. Keep the CSV file names above.

The packer verifies the original PNG masks and catalog hashes, creates one ZIP per vehicle (64 files for NHL or 204 for the other groups) and writes the native PNGs for rendering. Chrome reopens each PNG on the selected vehicle and captures three-quarter, left, right, front, rear and top views as 768 × 512 WebPs. The last command checks each image against its capture log, rejects missing or duplicate angle sets and prints the bundle size and SHA-256. Repeating a render on another GPU or Chrome version can change the WebP bytes.

For a new release, use a new tag and update `RELEASE` in `pages/team_assets.py` before packaging. Use fresh verified exports for changed designs. Pin `SIZE` and `DIGEST` from the generated bundle. For hockey, update `NHL_RELEASE`, `NHL_SIZE` and `NHL_DIGEST` instead. Rebuild and test before publishing. Keep large PNG archives in Releases. Check the expanded Pages build against [GitHub’s size limit](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

```bash
WRAP_TEAM_BUNDLE="$OUTPUT/release/Team-Tech-Views.zip" python pages/build.py --output dist/pages
node tests/team_gallery.cjs http://127.0.0.1:8000/ --all
```

The full run decodes 19,296 camera images and compares 3,216 real Chrome PNG downloads with the pinned manifests. Use the original export environment for exact PNG bytes. Without `--all`, it checks 120 downloads covering both editions and all five groups on every trim. Use `--all --nhl` for 768 downloads and 4,608 views. For a focused run, `--from=0 --to=1` checks the first trim only.

#### Studio and SpaceX downloads

The Pages build reads [a pinned release archive](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/tag/gallery-v1) of the 180 PNGs and 1,080 rendered views. Set `WRAP_GALLERY_BUNDLE` to a local copy of `gallery-v1.zip` to reuse it. Both paths check the same byte count and SHA-256. The [installer](https://github.com/charlesdegen/tesla-custom-wrap-skill/blob/main/pages/gallery_assets.py) checks recipe and mask consistency, then builds one ZIP per trim and a complete collection. Only the selected six JPEGs load on a normal gallery visit. The PNGs and archives download on request.

1. For an artwork or rendering change, export the gallery designs on every trim. Check the PNGs against Tesla’s masks and capture the six views after reimporting each PNG in **Check wrap**. Save the verified files in `main/wraps/<id>/<slug>.png` and `main/angles/<id>/<slug>-<view>.jpg` under the review directory. The views are `iso`, `side`, `right`, `front`, `rear` and `top`, each 1101 × 740 pixels.
2. Include the build’s `catalog.json`, the reviewed `Tesla-Gallery.zip` and a `wrap-checksums.txt` with one SHA-256, two spaces and the in-ZIP path per line. ZIP paths follow `<slug>/<Studio or SpaceX>/Wraps/<stem>.png`. Keep private project files outside the publication bundle.
3. Update the approved IDs, stems, recipe digest and trim labels as needed. Run `python pages/gallery_assets.py "$REVIEW_DIRECTORY" gallery-v2.zip` with a fresh output name. Publish only the generated bundle under a new release tag. Pin its URL, size and digest in the installer. Rebuild the site and run the browser test below before deploying.

```bash
node tests/gallery_browser.cjs http://127.0.0.1:8000/ --all
```

Use the same Playwright and Chrome environment as the [browser checks](#test-the-package). This verifies all download links, native dimensions, six previews per design, shared URLs, keyboard navigation and the mobile layout.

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
  SKILL.md README.md LICENSE pyproject.toml requirements.txt tesla_wrap scripts references docs community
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

To test real templates, run `tesla-wrap fetch` and then `pytest tests/official_templates.py`. CI uses a [pinned upstream revision](tesla-wrap-specs.md) for these integration checks. They verify native output dimensions, size, exact alpha, mask identification and rejection of all 132 ordered pairs of different full masks. Run `pytest -s tests/mesh_alignment.py` for the 12 external vehicle meshes. This downloads about 100 MB or reads the 12 pinned GLBs from `TESLA_MESH_DIR`. Confirm exact seams and orientation in the car.

### Browser checks

CI runs the viewer with the browser network disabled at desktop and phone widths. It checks the rendered canvas, controls, PNG replacement, 2× export dimensions, network isolation and the flat fallback. With `TESLA_MESH_DIR` pointing to the directory of verified GLBs, the script also checks four rendered door pixels on each of the 12 vehicles against a coordinate-coded test wrap. Generation retrieves verified Three.js files and, without a local copy, one Model Y Premium mesh.

To reproduce from a source checkout with Node.js, Chrome, the CLI and templates already available, set `CHROME_BIN` to your Chrome executable. The example uses the Ubuntu executable name.

```bash
npm install --prefix build/viewer --ignore-scripts --no-audit --no-fund esbuild@0.28.2 playwright-core@1.62.1
export NODE_PATH="$PWD/build/viewer/node_modules"
export CHROME_BIN="$(command -v google-chrome)"
bash tests/preview_browser.sh
```

With [Wrap Studio running locally](#run-wrap-studio-locally), run `node tests/pages_browser.cjs http://127.0.0.1:8000/ --all` in a second terminal with the same Node and Chrome settings. Omit `--all` for a shorter smoke test. With `TESLA_MESH_DIR` set, the phone test simulates a failed Pages request and two unavailable mirrors before serving the verified fixture through the final fallback.

Run `node tests/hosted_meshes.cjs http://127.0.0.1:8000/` to test real site responses, including all 12 SHA-256 values, paint picking, repeat visits and the absence of third-party requests during normal use. Separate browser sessions simulate a corrupt model and a total outage, then retry the original gallery link. Substitute the public site URL with its trailing slash to verify a deployment.


To test the editor end to end, start the local site and run the following with the same browser settings. Each test generates its own image, moves it on a door, checks the rendered and exported pixels and records a real download. The Python check compares every alpha byte with Tesla’s original.

```bash
export EDITOR_OUTPUT_DIR="$PWD/output/browser-exports"
node tests/editor_browser.cjs http://127.0.0.1:8000/ --all
python tests/editor_exports.py "$EDITOR_OUTPUT_DIR" --all
```


For the full AI, project and model conversion tests, run the following from the checkout with Node 24 or newer. Each suite uses the real browser. The transfer cycle visits every template once as a source and once as a destination. The optional matrix test compares all 132 directed surface mappings in memory and writes a CSV. It holds all 12 meshes’ surface data in memory during the test. Use `--patterns` to encode and decode the 15 gallery starters and 42 prompt variations on each model. The warnings column counts inspection findings for visual review.

```bash
node tests/inspection.mjs
export EDITOR_OUTPUT_DIR="$PWD/output/studio-exports"
node tests/studio_browser.cjs http://127.0.0.1:8000/ --all
python tests/editor_exports.py "$EDITOR_OUTPUT_DIR" --all --studio
node tests/transfer_matrix.cjs http://127.0.0.1:8000/ > output/matches.csv
node tests/transfer_matrix.cjs http://127.0.0.1:8000/ --patterns > output/patterns.csv
node tests/transfer_browser.cjs http://127.0.0.1:8000/ --all
python tests/editor_exports.py "$EDITOR_OUTPUT_DIR/transfers" --all --studio
```

#### Test seamless full-body exports

Use a fresh output directory. This run downloads all 15 gallery designs, an uploaded landscape, an actual AI pattern and a repeatable image from a substitute generation worker on each of the 12 vehicles. The [free-form generation test](#test-free-form-generation) exercises the real image model separately.

```bash
export EDITOR_OUTPUT_DIR="$PWD/output/full-body"
node tests/full_body_browser.cjs http://127.0.0.1:8000/ --all
node tests/export_pairs.mjs --full-body "$EDITOR_OUTPUT_DIR"/*
for design in "$EDITOR_OUTPUT_DIR"/*; do
  python tests/editor_exports.py "$design" --all --studio
done
```

The `--full-body` switch also checks Cybertruck’s sharp folds. Omit it when testing the older, separately framed layouts.

#### Test all team and tech combinations

From the checkout, with the local site and verified meshes configured, use a fresh output directory. The smoke run exports ten PNGs. `--sample` covers one design per collection on all 12 trims. `--all` downloads 1,608 combinations per layout. Add `--nhl` for 384 per layout from hockey alone. Use `--race` for the second layout.

```bash
set -e
for edition in signature race; do
  export PAGES_EVIDENCE_DIR="output/collections/$edition"
  export EDITOR_OUTPUT_DIR="$PAGES_EVIDENCE_DIR/wraps"
  args=(--all)
  if [ "$edition" = race ]; then args+=(--race); fi
  node tests/collections_browser.cjs http://127.0.0.1:8000/ "${args[@]}"
  node tests/export_pairs.mjs --full-body "$EDITOR_OUTPUT_DIR"/*
  for folder in "$EDITOR_OUTPUT_DIR"/*; do
    python tests/editor_exports.py "$folder" --all --studio
  done
done
```

The browser checks every gallery mark, palette swatches, style switching, deep links, six camera positions per trim, edited project round trips and native downloads. Signature also reopens an original illustrated recipe. The export checks compare registered seam RGB, exact Tesla alpha, dimensions and file size. These tests cover the on-screen preview and exported pixels. Physical installation and firmware need separate validation.

#### Test the SpaceX gallery

Use the same browser and mesh settings. The test opens the collection link, switches filters, checks all six designs and checks the white pixels contributed by each of three logo layers. Restoring all three must reproduce the original design pixels. It saves and reopens the layers, imports a legacy illustrated project and downloads native PNGs. The full run splits 12 vehicles between desktop and mobile viewports and exports 72 files.

```bash
export EDITOR_OUTPUT_DIR="$PWD/output/space-exports"
node tests/spacex_browser.cjs http://127.0.0.1:8000/ --all
node tests/export_pairs.mjs --full-body "$EDITOR_OUTPUT_DIR"/spacex-*
for scene in "$EDITOR_OUTPUT_DIR"/spacex-*; do
  python tests/editor_exports.py "$scene" --all --studio
done
```

For a before-and-after comparison, keep a second export folder from the previous release and run `node tests/flight_junctions.mjs "$PREVIOUS_EXPORT_DIR" "$EDITOR_OUTPUT_DIR"`. For the sharp Cybertruck folds, run `node tests/cybertruck_corners.mjs "$PREVIOUS_EXPORT_DIR" "$EDITOR_OUTPUT_DIR"`. Both folders must contain the six `spacex-*` subdirectories. See [panel alignment](../docs/panel-alignment.md#full-body-flight-scenes) for the sampling method and limits.

#### Test curved panels and seam colors

With the local site running, set `TESLA_MESH_DIR` to the pinned GLBs described below. Run these commands from the repository root. Keep the five diagnostic download folders separate from other exports.

```bash
node tests/mural.mjs
node tests/distortion.mjs
node tests/export_seams.mjs
export PAGES_EVIDENCE_DIR="$PWD/output/alignment"
export EDITOR_OUTPUT_DIR="$PAGES_EVIDENCE_DIR/wraps"
node tests/alignment_browser.cjs http://127.0.0.1:8000/ --all
node tests/export_pairs.mjs "$EDITOR_OUTPUT_DIR"/{cover,subject,soft,clear,tile}
for mode in cover subject soft clear tile; do
  python tests/editor_exports.py "$EDITOR_OUTPUT_DIR/$mode" --all --studio
done
```

The geometry checks use the original masks and verify the mesh digests. The browser renders a 2:1 circle grid, saves six camera views per case and downloads the native PNG. The final two checks compare paired colors, dimensions and alpha bytes with independent decoders. Unset `PAGES_EVIDENCE_DIR` when finished.

#### Test free-form generation

Build the site and serve it on localhost as above. Set `TESLA_MESH_DIR` to the directory of the [12 pinned GLBs](https://github.com/bowiehole/wrap-factory/tree/c625ae67988e70226bfdc07feab5882939c95f01/docs/models) for the geometry suite. The browser tests load the selected mesh from the built site.

```bash
node tests/clip.mjs
node tests/mural.mjs
node tests/freeform_browser.cjs http://127.0.0.1:8000/
```

CI tests consent and a corrupt model response without fetching the weights. For the release matrix, review the [model terms](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/sdxs/NOTICE.txt) first. Running `--all` accepts them in an isolated test browser, downloads the model and uses 12 distinct prompts. Use Chrome via `CHROME_BIN` or a Playwright installation with the full Chromium channel. Add `--explore` for two sets of ten variations, panel coverage and the six-view sheet on all 12 templates. Use `--cpu` to exercise WebAssembly and `--clear` to verify cache removal after the final export. Use only a disposable test profile if setting `FREEFORM_PROFILE`.

```bash
export EDITOR_OUTPUT_DIR="$PWD/output/freeform-exports"
node tests/freeform_browser.cjs http://127.0.0.1:8000/ --all --explore
python tests/editor_exports.py "$EDITOR_OUTPUT_DIR" --all --studio
```
