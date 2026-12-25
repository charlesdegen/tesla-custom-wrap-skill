# Tesla Custom Wraps

Create a custom PNG for your Tesla’s **on-screen Paint Shop visualization**. Start from a photo, texture, logo or generated pattern. Check it against the exact vehicle template, then inspect the result before copying it to your phone or USB drive.

**[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/)** · Pick one of 12 Tesla templates. Describe a pattern, remix a gallery design or bring your own artwork. Edit it directly on the car and download the masked PNG. No account or API key required.

[![CI](https://github.com/charlesdegen/tesla-custom-wrap-skill/actions/workflows/ci.yml/badge.svg)](https://github.com/charlesdegen/tesla-custom-wrap-skill/actions/workflows/ci.yml)
[![Python 3.10+](https://img.shields.io/badge/python-3.10+-blue.svg)](https://www.python.org/downloads/)
[![MIT license](https://img.shields.io/badge/license-MIT-yellow.svg)](LICENSE)

[3D editor](#design-on-the-car) · [CLI quickstart](#make-your-first-wrap) · [Agent setup](#install-as-an-agent-skill) · [12 vehicle templates](references/tesla-wrap-specs.md#vehicle-templates) · [Design recipes](references/workflows.md) · [Transfer to Tesla](references/tesla-wrap-specs.md#transfer-a-wrap)

[![Deep Current with editable number 27 on Model 3 Performance in Wrap Studio](docs/images/studio.png)](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=model3-2024-performance)

*Deep Current from the gallery with an editable number on both doors of a Model 3 Performance. Each of the [12 templates](references/vehicle-profiles.md) selects its own [Wrap Factory mesh](https://github.com/bowiehole/wrap-factory/tree/c625ae67988e70226bfdc07feab5882939c95f01/docs/models). Check final seams in Tesla Paint Shop.*

## Design on the car

1. Choose **Model** and **Year & trim**. Open **AI design** and try “teal ocean waves with gold accents.” Compare three options on the car. Choose **Add design**, or start from **Gallery**.
2. Add a JPG, PNG or WebP with **Image**. Select **Remove background** for a cutout. Brush to erase or restore details. Add **Text** above it. Drag on a painted panel to place a layer, pinch or scroll to scale, and use **Orbit car** to change the view.
3. Set lettering to **Both sides · readable**. Choose **Inspect** to flag reversed text, likely seam breaks and missing coverage. Check both doors and the rear. Use **Convert design** to try another trim.
4. **Projects → Save project** keeps the editable layers and original backgrounds in a private file. Save before leaving the page. **Download wrap PNG** writes the native mask and targets ≤980,000 bytes, reducing color detail when needed. [Transfer the PNG to Paint Shop](#load-it-in-paint-shop). **Save view** captures a screenshot.

**How AI works** · On first use, the browser downloads a language model to match your prompt to 14 pattern families, or a segmentation model to isolate a subject. Each runs locally. Prompts and images stay on your device. A gallery submission is a separate public action.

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

## Install as an agent skill

[Download the public source ZIP](https://github.com/charlesdegen/tesla-custom-wrap-skill/archive/refs/heads/main.zip), extract it and rename the top-level folder to `tesla-custom-wraps`.

For a smaller package, use the **`tesla-custom-wraps/`** folder from a successful [CI run](https://github.com/charlesdegen/tesla-custom-wrap-skill/actions/workflows/ci.yml) under **Artifacts → tesla-custom-wraps**, or [build a clean folder from Git](references/workflows.md#package-the-skill). Extract the archive first.

- **Grok Bot** — In the target bot’s skill manager, use [SKILL.md](SKILL.md) and its companion files. Preserve relative paths, including `tesla_wrap/assets/preview3d.html` and `tesla_wrap/assets/viewer.js`. A copy saved in a bot stays separate from this repository.
- **Cursor / Grok Build** — Place the folder under `.cursor/skills/` for one project or `~/.cursor/skills/` for your user. The [agent skills guide](https://docs.grok.com/build/agents-window/skills#where-each-surface-looks-for-skills) also lists `.agents/skills/`.
- **Other compatible agents** — Keep `SKILL.md` directly inside `tesla-custom-wraps/`. Install the package in the environment that executes the skill. The [script wrappers](references/workflows.md#run-from-source) also work with only the runtime dependencies.

Try asking the agent to “Make a deep teal contour wrap for my 2025 Model Y Premium. Return the validated PNG, a panel sheet and an offline 3D preview.”

## Inspect a wrap in 3D

Open [Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) in a WebGL browser. The page downloads the selected vehicle’s sample and verified third-party mesh. Copy the URL to share your vehicle selection, for example [Model 3 Performance (2024+)](https://charlesdegen.github.io/tesla-custom-wrap-skill/?vehicle=model3-2024-performance).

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

Use `python -m pip install -e ".[dev]"` for an editable checkout. [Run Wrap Studio locally](references/workflows.md#run-wrap-studio-locally) and [run the tests](references/workflows.md#test-the-package) before contributing. CI exercises installed builds, source wrappers, all 12 masks and meshes, both AI models, project recovery and real PNG downloads in headless Chrome. The vehicle remains the final check for placement and compatibility.

This independent project is [MIT licensed](LICENSE) and has no affiliation with Tesla, Inc. Tesla supplies the [official templates](https://github.com/teslamotors/custom-wraps) separately. External preview meshes stay outside the Git repository and skill package. Their owners retain their rights. The [Three.js license](https://github.com/mrdoob/three.js/blob/r160/LICENSE) accompanies the embedded offline viewer.
