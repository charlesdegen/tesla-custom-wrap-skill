# Tesla Custom Wraps

Create a custom PNG for your Tesla’s **on-screen Paint Shop visualization**. Start with a description, photo, texture or logo. Check it against the exact vehicle template, then inspect the result before copying it to your phone or USB drive.

**[Browse the six-angle gallery](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=modely-2025-performance&design=nba-lakers&edition=race)** · Choose a Tesla model and trim to review 268 team and tech wraps plus 15 Studio and SpaceX designs. No account, WebGL or AI model needed.

**[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/)** · Pick one of 12 Tesla templates. Generate original artwork from a prompt, remix a gallery design or bring your own image. Edit it directly on the car and download the masked PNG. No account or API key required.

[![CI](https://github.com/charlesdegen/tesla-custom-wrap-skill/actions/workflows/ci.yml/badge.svg)](https://github.com/charlesdegen/tesla-custom-wrap-skill/actions/workflows/ci.yml)
[![Python 3.10+](https://img.shields.io/badge/python-3.10+-blue.svg)](https://www.python.org/downloads/)
[![MIT license](https://img.shields.io/badge/license-MIT-yellow.svg)](LICENSE)

[3D editor](#design-on-the-car) · [CLI quickstart](#make-your-first-wrap) · [Custom audio](#custom-audio) · [Agent setup](#install-as-an-agent-skill) · [12 vehicle templates](references/tesla-wrap-specs.md#vehicle-templates) · [Design recipes](references/workflows.md) · [Transfer to Tesla](references/tesla-wrap-specs.md#transfer-a-wrap)

[![Full-body gallery, AI and uploaded designs on Cybertruck and Model 3](docs/images/full-body.jpg)](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=cybertruck)

*Wrap Studio previews from exported Paint Shop PNGs. Each of the [12 templates](references/vehicle-profiles.md) selects its own [Wrap Factory mesh](https://github.com/bowiehole/wrap-factory/tree/c625ae67988e70226bfdc07feab5882939c95f01/docs/models). Check final seams in Tesla Paint Shop.*

**[Open the SpaceX gallery](https://charlesdegen.github.io/tesla-custom-wrap-skill/?gallery=spacex)** to try six photorealistic fan designs, including Mechazilla catching a booster and Starship over Mars. The panorama covers the doors, hood, painted bumpers and trunk or tailgate. Choose a trim, then position or hide the front, rear and side logos independently. The [collection](community/README.md#spacex-collection) works on all 12 templates without an AI model download.

## Team and tech templates

[![Montréal Canadiens Racing on a Model Y Performance, from six angles](docs/images/nhl-review.png)](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=modely-2025-performance&design=nhl-canadiens&edition=race)

**[NHL gallery](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?gallery=nhl)** · All 32 clubs in both editions. Signature pairs a crest and team name with jersey stripes and rink markings. Racing adds swept panels, skate tracks and checks. Search by team, city or code, including **MTL** or **Montreal** for Montréal.

| Collection | Teams or brands | Open a six-angle preview |
| --- | ---: | --- |
| [MLB](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?gallery=mlb) | 30 | [New York Yankees on Model Y Premium](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=modely-2025-premium&design=mlb-yankees) |
| [NBA](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?gallery=nba) | 30 | [Los Angeles Lakers on Model Y Performance](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=modely-2025-performance&design=nba-lakers) |
| [NFL](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?gallery=nfl) | 32 | [San Francisco 49ers on Model Y L](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=modely-l&design=nfl-49ers) |
| [NHL](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?gallery=nhl) | 32 | [Utah Mammoth on Cybertruck](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=cybertruck&design=nhl-mammoth&edition=race) |
| [Tech](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?gallery=tech) | 10 | [Grok on Cybertruck](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=cybertruck&design=tech-grok) |

Choose your trim and collection. Use the dropdown or search the logo grid below the previews by team, city, abbreviation or product. Choose **Signature** for a team or brand name alongside the logo. Choose **Racing** for a larger door mark, sweeping panels and checkered stripes. Try [Racing with the Raiders](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=modely-2025-performance&design=nfl-raiders&edition=race) or [Racing with NVIDIA](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=cybertruck&design=tech-nvidia&edition=race).

Both layouts follow the doors, hood, painted bumpers and trunk or tailgate. Choose **Edit in Studio** to customize the design. Move and scale the artwork, add lettering or a jersey number, then choose **Review all six views** and **Download wrap PNG**. Save an editable copy under **Projects**. Earlier saved projects retain their original illustrated artwork.

**134 designs × 2 layouts × 12 trims = 3,216 wraps and 19,296 previews.** Tech covers NVIDIA, Palantir, Tesla, Skunk Works, Grok, Anthropic, Codex, OpenAI, Gemini and Block.

The [logo and color sources](pages/marks/README.md) document the original league and company marks, team colors, sampled brand colors and contrast backgrounds. These independent fan designs have no affiliation with or endorsement from the brands, leagues or teams. Third-party marks remain the property of their respective owners.

## Download a ready-made wrap

1. Open the [six-angle gallery](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/). Choose your **Tesla model and trim** and a design. Try [Mechazilla on Cybertruck](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=cybertruck&design=spacex-mechazilla) or [Chicane on Model 3 Performance](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?vehicle=model3-2024-performance&design=chicane).
2. Select a view to enlarge it. Swipe or use the arrow keys to check the sides, nose, rear and top. **Copy link** shares the vehicle and public design. **Edit in Studio** opens the editable layers for that trim.
3. Choose **Download PNG** for the selected wrap. Team and tech downloads use the exact trim’s geometry on your device. The first download can take a few seconds. Filenames include a trim code and **S** for Signature or **R** for Racing.
4. **NHL** offers [12 trim packs](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/tag/nhl-gallery-v1), each with 64 PNGs. Get all 768 in two archives, [Signature · 384 PNGs](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/nhl-gallery-v1/NHL-Signature.zip) and [Racing · 384 PNGs](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/nhl-gallery-v1/NHL-Racing.zip). The [NHL index](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/nhl-gallery-v1/Gallery.csv) lists every preview, Studio link, file path and SHA-256.
5. **MLB, NBA, NFL and tech** share a 204-file pack for each trim. For all trims, download [Signature · 539 MB](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/team-gallery-v2/Team-Tech-Signature.zip) or [Racing · 460 MB](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/team-gallery-v2/Team-Tech-Racing.zip). The [release](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/tag/team-gallery-v2) lists all 12 vehicle packs. The [CSV index](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/team-gallery-v2/Gallery.csv) links every combination to its review, editor and ZIP.
6. **Studio + SpaceX** retains [all 180 original PNGs](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/Tesla-Gallery.zip) and the original 15-file trim packs. Individual team and tech files use the same renderer as Studio. Fonts and PNG encoding can vary by browser. The ZIPs contain the exact files used for the published previews.

For USB, unzip your pack, choose the exact trim and copy one **Wraps** folder to the drive’s root. Keep up to 10 files per source. [Check the transfer steps](references/tesla-wrap-specs.md#transfer-a-wrap) and review the result in the car.

## Design on the car

**Seamless wrap is the default** for the [15 original designs](community/README.md), [team and tech templates](#team-and-tech-templates), **AI artwork**, **AI patterns** and **Image** uploads. The design follows the painted doors, hood, bumper corners and trunk or tailgate. Glass, lamps and bare trim stay clear. Each [Cybertruck](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=cybertruck) design now turns across the flat nose and tailgate at the sharp panel folds.

For a quick start, choose your trim and drop a JPG, PNG or WebP onto the car. Drag to move it and scroll or pinch to resize. For a finished Tesla template PNG, open **Check wrap** instead. To update a layer in an older project, choose **Full-body artwork → Full body → Seamless wrap**. Saved layouts stay as selected until you change them.

1. Choose **Model** and **Year & trim**. In **AI artwork**, try “electric blue jellyfish floating in a dark ocean, vivid neon illustration.” Select **Generate wrap** and review the model terms before downloading.
2. Keep **Live preview** on to redraw the artwork when you pause typing. Try the dice for another composition. **Explore 10** compares ten compositions on your car. **Try 10 styles** adds ten art directions. Select a favorite or save a comparison sheet. Drag on the car to move the subject, pinch or scroll to scale, and use **Orbit car** to check the hood, doors and rear. **Undo** restores the previous version.
3. In **Full-body artwork**, choose **Fit subject** to frame the focal point, or **Fill panels** for a wider graphic. Use **Panels** to target both sides, the hood and front, the rear, or the full car. Keep **Image edges → Seamless wrap** for continuous coverage. You can also blend border colors, reflect a texture or reveal the layer below.
4. For a single logo, choose **Image** and switch **Layout** to **One placement**. Add a number with **Text**. Use **Both sides · readable** for lettering. **Remove background** isolates a subject. Try **AI patterns** for a smaller download or **Gallery** for an instant starter.
5. Choose **Review all six views** to inspect every angle together. Save a preview sheet or select a view to open it on the car. Choose **Inspect** to flag likely seam breaks, reversed text and missing coverage. Try another trim with **Convert design**. Select **Projects → Save project** to keep the editable layers before leaving.
6. Choose **Download wrap PNG** for the native Tesla mask. The exporter targets ≤980,000 bytes, reducing color detail if needed. [Transfer the PNG to Paint Shop](#load-it-in-paint-shop). The small artwork thumbnail downloads the 512 × 512 source image. **Save view** captures a screenshot.

[![Compare ten art directions on a Model Y in the browser](docs/images/looks.png)](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=modely-2025-premium)

**First use** downloads about 911 MB for free-form generation. A WebGPU desktop gives the fastest live previews. CPU generation can take several seconds per image. Prompts and artwork stay on the device. The browser can cache the verified model files. Use the settings icon beside the image to clear them. [Model terms and credits](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/sdxs/NOTICE.txt) apply.

**Checking a curve?** Load the [circle grid](docs/images/alignment.png) as an image. Follow the rows over the fenders, doors and bumpers. Across 216 browser exports and 12 additional on-device generations, all 312,322 registered seam comparisons matched exactly. [See the tests, Cybertruck measurements and limits](docs/panel-alignment.md).

[Editing and conversion](references/workflows.md#create-a-wrap-in-wrap-studio) · [AI models, privacy and checks](docs/editor-roadmap.md) · [Submit a remix](community/README.md)

## Install

To create and validate wraps from the command line, use Python 3.10+ and a recent Git with sparse checkout support. These commands use a macOS or Linux shell.

```bash
git clone https://github.com/charlesdegen/tesla-custom-wrap-skill.git
cd tesla-custom-wrap-skill
python3 -m venv .venv
source .venv/bin/activate
python -m pip install .
tesla-wrap --version
```

On Windows, create the environment with `py -m venv .venv` and activate it in PowerShell with `.\.venv\Scripts\Activate.ps1`. The package installs the `tesla-wrap` command and its runtime dependencies. You can also use `python -m tesla_wrap`.

## Make your first wrap

No source artwork is required. This example targets a **2025+ Model Y Premium**. Choose the [correct model and trim](references/tesla-wrap-specs.md#vehicle-templates) before using it on a car. For PowerShell, set `$template = tesla-wrap fetch --model modely-2025-premium` in place of the first line.

```bash
template="$(tesla-wrap fetch --model modely-2025-premium)"
tesla-wrap data topo --template "$template" --seed 7 -o output/Contour.png
tesla-wrap validate output/Contour.png --template "$template"
tesla-wrap preview output/Contour.png --template "$template" -o output/Sheet.png
tesla-wrap preview3d --wrap output/Contour.png --template "$template" -o output/Studio.html
```

| File | How to use it |
| --- | --- |
| **`output/Contour.png`** | Transfer this file after validation passes and you have reviewed the warnings. |
| `output/Sheet.png` | Compare the design with Tesla’s flat template. Check for clipped logos, reversed text and missing panels. |
| `output/Studio.html` | Open in a browser to rotate the car, change lighting or try another wrap. The browser loads Three.js and one verified vehicle mesh. Add `--vendor-three` while online to build a [single offline file](references/workflows.md#inspect-the-3d-preview). |

**Use your own artwork** by replacing the `data topo` step with the following command. Put `artwork.jpg` in the working directory first and choose a fresh output name if you want to keep the previous design.

```bash
tesla-wrap convert --input artwork.jpg --template "$template" --mode cover -o output/Contour.png
```

Run validation and both previews again. The converter may reduce the color palette to fit the size budget. Check gradients and fine lines at full resolution.

## Load it in Paint Shop

Save the original wrap PNG to your phone or computer. In Tesla app 4.59.0+, choose **Creations → Wrap → Upload**. Alternatively, place the PNG in **`Wraps/`** at the root of a compatible USB drive. On the parked car, open **Toybox → Paint Shop → Wraps**. [Tesla’s instructions](https://github.com/teslamotors/custom-wraps#how-to-use-custom-wraps) cover both routes.

**If a file fails**, check the [limits and troubleshooting guide](references/tesla-wrap-specs.md). The CLI returns a nonzero exit code when validation fails. Passing without `--template` leaves panel coverage unchecked. Only the vehicle can confirm acceptance.

## Custom audio

Create a lock chime or an external Boombox sound offline. Both require a vehicle with the **Pedestrian Warning System (PWS)**. See [Tesla audio requirements, recommendations and sources](references/tesla-audio-specs.md) for model coverage and USB compatibility.

```bash
tesla-wrap audio synth --target lock --preset chime --notes D5 A5 E6 --duration 2.4 -o output/LockChime.wav
tesla-wrap audio synth --target boombox --preset horn --frequencies 349.23 440 \
  --duration 1.2 --fade-in 0.035 --fade-out 0.2 -o output/Horn.wav
tesla-wrap audio validate output/LockChime.wav --json
tesla-wrap audio validate output/Horn.wav --target boombox
```

- **Synthesize.** Use `chime` with one pitch for a bell or several for an arpeggio. `beep` and `horn` play simultaneous pitches. `sweep` takes a start and end frequency. Supply note names or Hz to `--notes` or `--frequencies`. Durations and fades are in seconds.
- **Convert.** For example, `tesla-wrap audio convert clip.m4a --start 0.5 --duration 3 --normalize --stereo --target boombox -o output/Clip.mp3`. FFmpeg reads local clips and writes MP3. Without it, Python’s `wave` module handles PCM WAV input and output with the existing NumPy and SciPy dependencies. Omit `--stereo` for mono. `--normalize` sets the PCM peak to −1 dBFS before encoding.
- **Speak.** Try `tesla-wrap audio speak "Vehicle locked" -o output/voice/LockChime.wav`. This uses macOS `say` with FFmpeg or `afconvert`. Local `espeak-ng` is a fallback when `say` is missing or fails. A specified `--voice` requires `say`. No cloud service is used.
- **Validate.** Use a file or a Boombox folder. `--json` reports errors, warnings and the folder’s first five selectable names. Errors return a nonzero exit code. Without `ffprobe` the validator warns that MP3 content and duration are unchecked.

The default target is `lock`. Use a fresh output path. The default WAV is mono, 44,100 Hz, 16-bit PCM. Set `--sample-rate` to change the rate. **`LockChime.wav` must be under 1,000,000 bytes** including its header. An oversized result fails unless you request `--auto-fit` to shorten it. The recommended 1–5 seconds is advisory. Boombox accepts WAV or MP3. In Park the horn plays only the first five seconds, even for a longer sound.

### Stage a USB export

Use a new or empty **local directory**. This example includes the wrap and template from the quickstart. Omit both `--wrap` and `--template` for audio alone. You can also omit `--lock` or supply multiple paths after `--boombox`.

```bash
tesla-wrap audio usb -o output/USB --wrap output/Contour.png --template "$template" \
  --lock output/LockChime.wav --boombox output/Horn.wav --prefix --split-boombox-usb
tesla-wrap audio validate output/USB/BoomboxUSB/Boombox --target boombox --json
```

The exporter checks inputs, sanitizes Boombox names, refuses collisions and leaves originals intact. `--prefix` numbers sounds in input order so your first five sort first. Keep `README.txt` on your computer.

| Copy these contents to a drive root | Select in the parked vehicle |
| --- | --- |
| `Main/LockChime.wav` and `Main/Wraps/` | **Toybox → Boombox → Lock Sound → USB** and **Toybox → Paint Shop → Wraps** |
| `BoomboxUSB/Boombox/` on a separate drive | **Toybox → Boombox** dropdown |

Tesla specifies only one folder on the Boombox drive. Keep Dashcam separate. Omitting `--split-boombox-usb` stages a single layout and warns when sounds share it with a wrap or lock file. Transfer files manually. The command does not format drives.

From source, use `python scripts/tesla_audio.py --help` or `python -m tesla_wrap audio --help`. Run `python -m pytest tests/test_audio.py` for offline audio tests. FFmpeg-specific tests skip when their tools are unavailable.

## Install as an agent skill

[Download the public source ZIP](https://github.com/charlesdegen/tesla-custom-wrap-skill/archive/refs/heads/main.zip), extract it and rename the top-level folder to `tesla-custom-wraps`.

For a smaller package, use the **`tesla-custom-wraps/`** folder from a successful [CI run](https://github.com/charlesdegen/tesla-custom-wrap-skill/actions/workflows/ci.yml) under **Artifacts → tesla-custom-wraps**, or [build a clean folder from Git](references/workflows.md#package-the-skill). Extract the archive first.

- **Grok Bot** — In the target bot’s skill manager, use [SKILL.md](SKILL.md) and its companion files. Preserve relative paths, including `tesla_wrap/assets/preview3d.html` and `tesla_wrap/assets/viewer.js`. A copy saved in a bot stays separate from this repository.
- **Cursor / Grok Build** — Place the folder under `.cursor/skills/` for one project or `~/.cursor/skills/` for your user. The [agent skills guide](https://docs.grok.com/build/agents-window/skills#where-each-surface-looks-for-skills) also lists `.agents/skills/`.
- **Other compatible agents** — Keep `SKILL.md` directly inside `tesla-custom-wraps/`. Install the package in the environment that executes the skill. The [script wrappers](references/workflows.md#run-from-source) also work with only the runtime dependencies.

Try asking the agent to “Make a deep teal contour wrap for my 2025 Model Y Premium. Return the validated PNG, a panel sheet and an offline 3D preview.”

## Inspect a wrap in 3D

Open [Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) in a WebGL browser. GitHub Pages hosts all 12 preview models. The browser starts loading the selected trim immediately. Each lossless download is 1.05–4.74 MB and restores the exact original geometry, textures and wrap coordinates. The viewer checks the original SHA-256 before rendering and reuses the verified model when you return. [Measure first-frame time](references/workflows.md#measure-3d-startup) on your connection. If the hosted file fails, the viewer tries [verified mirrors](references/workflows.md#run-wrap-studio-locally). If all sources fail, you can still inspect the flat PNG and select **Retry**. Copy the URL to share your vehicle selection, for example [Model 3 Performance (2024+)](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=model3-2024-performance).

1. Choose **Model** and **Year & trim**. **Get template** opens Tesla’s matching layout. In Check wrap, changing vehicles restores the sample. Choose **Convert wrap to another Tesla** to transfer a loaded PNG.
2. Select **Check wrap**, then choose **Open wrap PNG** or drop a transparent wrap onto the page. Check coverage and any pixels outside the mask. A mismatched full mask leaves the previous preview in place.
3. Check lettering from **Left** and **Right**. Turn on **Numbered grid** to follow 64-pixel cells across seams. Point or tap on paint to locate the source pixel on the flat map. **True colors** removes lighting from the paint.
4. Choose **Rear** to check the hatch. On **Model Y L**, the central hatch artwork must be upside down on the flat template to appear upright on the vehicle.

**Save view** exports a screenshot. [Transfer the validated flat wrap PNG](#load-it-in-paint-shop) and confirm final placement in Paint Shop.

[How alignment is tested](references/vehicle-profiles.md#alignment-checks) · [Offline setup and troubleshooting](references/workflows.md#inspect-the-3d-preview)

## Design options

| Goal | Start here |
| --- | --- |
| Crop, fit, repeat or mirror an image | [Convert artwork and bake finishes](references/workflows.md#convert-artwork) |
| Put a badge on a specific panel | [Inspect the UV islands and place a logo](references/workflows.md#place-a-logo) |
| Turn a route, sky chart or waveform into a pattern | [Generate a data-driven design](references/workflows.md#generate-a-pattern) |
| Create a wrap, decal and plate background together | [Build a holiday pack](references/workflows.md#make-a-coordinated-pack) |
| Draw stripes or custom shapes with Python | [Use the drawing helpers](references/workflows.md#draw-with-python) |
| Work offline or reuse templates | [Manage local templates](references/workflows.md#manage-templates) |

![Synthetic examples showing contour lines, a star chart and a waveform on a generic mask](docs/images/data_wraps.png)

## Development

The [startup benchmark](references/workflows.md#measure-3d-startup) measures the first visible, interactive frame on all 12 trims. The viewer verifies the original mesh bytes after lossless decoding.

Use `python -m pip install -e ".[dev]"` for an editable checkout. [Run Wrap Studio locally](references/workflows.md#run-wrap-studio-locally) and [run the tests](references/workflows.md#test-the-package) before contributing. CI exercises installed builds, source wrappers, all 12 masks and meshes, both AI models, project recovery and real PNG downloads in headless Chrome. The vehicle remains the final check for placement and compatibility.

This independent project is [MIT licensed](LICENSE) and has no affiliation with Tesla, Inc. Tesla supplies the [official templates](https://github.com/teslamotors/custom-wraps) separately. The Pages build includes [Wrap Factory’s preview meshes](https://github.com/bowiehole/wrap-factory/tree/c625ae67988e70226bfdc07feab5882939c95f01/docs/models) for the viewer. They stay outside the source repository, installable skill and gallery packs. Their owners retain their rights. The project’s MIT license excludes these meshes. The [Three.js license](https://github.com/mrdoob/three.js/blob/r160/LICENSE) accompanies the embedded offline viewer.
