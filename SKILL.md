---
name: tesla-custom-wraps
description: Create, convert, validate and preview Tesla Paint Shop PNGs for the vehicle’s on-screen 3D view. Use for custom digital wraps, template selection, panel artwork, decal and plate backgrounds, or app and USB transfer guidance. Exclude physical vinyl and paint work.
---

# Tesla Custom Wraps

Work in the user's output workspace. Keep the full skill folder intact. It contains the Python package, viewer and supporting references. Use the installed `tesla-wrap` command, or run `python -m tesla_wrap` from the skill folder with the runtime dependencies installed. See [setup and agent installation](README.md#install) if needed.

## Match the request

- **Instructions only** — answer from [Tesla requirements and transfer steps](references/tesla-wrap-specs.md). No download is needed.
- **Ready-made wrap** — use the [download gallery](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/). Link a known trim with `?vehicle=<slug>` and optionally append `&design=<id>` from the [original designs](community/gallery.json) or the [team and tech catalog](https://charlesdegen.github.io/tesla-custom-wrap-skill/collections-v2.json). Append `&edition=race` for Racing or omit it for Signature. Choose the PNG for Paint Shop or the matching trim ZIP for 64 [NHL](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?gallery=nhl) wraps, 204 MLB, NBA, NFL and tech wraps, or 15 Studio and SpaceX designs. **Edit in Studio** opens the selected design.
- **Browser editor and preview** — link to [Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/). For a known trim, append `?vehicle=<slug>` using the [vehicle table](references/tesla-wrap-specs.md#vehicle-templates). Use **Image** and **Text** for raw artwork. For a free-form subject, use **AI artwork → Generate wrap**. Flag the opt-in model download of about 911 MB and the model terms. **Live preview** redraws after a typing pause. Use **Explore 10** for compositions and **Try 10 styles** for art directions. New gallery, AI and image layers start in **Full-body artwork → Full body → Seamless wrap**. Use **Fit subject** for automatic framing, **Panels** for regional placement or **One placement** for a single decal. Keep saved layouts unless the user wants to change them. **Review all six views** creates a preview sheet. Transfer only the masked PNG. Use **Text** for exact lettering. **AI patterns** matches a brief to editable patterns with a smaller download. **Remove background** creates a reversible cutout. **Projects** saves an editable private file. Use **Inspect** before **Download wrap PNG**. For an existing PNG use **Check wrap**. Prefer the original layered project for cross-model conversion and flag inferred colors when transferring a flattened PNG. Confirm the trim first. Share only vehicle slugs and public gallery IDs in URLs.
- **Existing wrap** — validate the original first. Converting an already masked file as raw art can destroy alignment.
- **Artwork or a design brief** — resolve the exact model, year and trim using `tesla-wrap fetch --list` or the [vehicle table](references/tesla-wrap-specs.md#vehicle-templates). Ask only for details that distinguish plausible templates. A newer Model Y can have multiple layouts. Never infer a trim from an image or a filename alone.
- **Decal or plate only** — use the matching validation mode. The accessory checks are project defaults. Keep each accessory separate from a full wrap.

## Create the PNG

Prefer a supplied official template or an existing local copy. Otherwise fetch the model by its exact slug. Substitute the chosen slug and output name throughout. The examples use a POSIX shell.

```bash
template="$(tesla-wrap fetch --model modely-2025-premium)"
wrap="output/Contour.png"
```

Select **one** creation path. Write to a new output path so previous designs remain available.

| Brief | Recommended approach |
| --- | --- |
| Full-bleed image | `tesla-wrap convert --input artwork.jpg --template "$template" --mode cover -o "$wrap"` |
| Repeating pattern | Use `--mode tile --tile-scale 0.2`. Only mirror artwork that can be reversed. |
| Logo, text or a specific door | Inspect the labeled UV map first. Use [panel placement](references/workflows.md#place-a-logo) and check orientation. The transparent center can hide a logo centered on the entire canvas. |
| Procedural concept | `tesla-wrap data topo --template "$template" --seed 7 -o "$wrap"` or adapt the [design recipes](references/workflows.md). |
| Coordinated wrap, decal and plate | Follow the [holiday pack workflow](references/workflows.md#make-a-coordinated-pack). Use each file's own validator. |

Use personal routes, locations, artwork or audio only when the user chose them for this task. Avoid personal information in output names. A route can remain identifiable in the pixels.

## Check and deliver

```bash
tesla-wrap validate "$wrap" --template "$template"
tesla-wrap preview "$wrap" --template "$template" -o output/Sheet.png
```

1. Resolve failures before delivery. Read warnings even on a pass. Without the correct template, report that panel coverage is unverified. For ambiguous 512 × 512 files, set the asset type explicitly.
2. Inspect the sheet for clipped motifs, reversed text, missing panels, seams and lost detail after color reduction. If unable to inspect, say which checks actually ran. For an interactive view, see [3D preview](references/workflows.md#inspect-the-3d-preview). Use the exact trim’s original template. Check both sides, the front, rear and top using the numbered grid. The Model Y L center hatch is rotated 180° on the flat PNG. Use the [vehicle references](references/vehicle-profiles.md) and distinguish mesh checks from in-car confirmation. If a mask is unrecognized, fetch the correct template before producing a 3D review.
3. Provide the **original wrap PNG** as a downloadable file, its model slug, dimensions, byte count and validation result. Label review images and HTML separately. Explain [phone or USB transfer](references/tesla-wrap-specs.md#transfer-a-wrap). Only the user or a real vehicle test can confirm Paint Shop acceptance.
