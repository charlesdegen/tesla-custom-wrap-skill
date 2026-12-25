# Wrap Studio features and verification

[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) · [Step-by-step editing](../references/workflows.md#create-a-wrap-in-wrap-studio) · [Gallery submissions](../community/README.md)

## Try a design

Choose **AI design** and enter “midnight blue mountains with copper and teal accents.” Compare the three patterns on your Tesla. Add one, select **Text**, type a number and choose **Both sides · readable**. Try another trim with **Convert design**. Use **Inspect**, then check both doors and the rear view before downloading.

| Tool | What you control | What to review |
| --- | --- | --- |
| Layers | Order, visibility, lock, duplicate, opacity, placement, rotation and scale for up to 12 image, text and pattern layers | Glass, wheel wells, hidden artwork and overlap |
| Projects | Save and reopen a versioned local file with vehicle, editable type, recipes, images and original cutout sources | Save before refreshing. Undo history and camera settings are session-only. Fonts can differ across devices. |
| Remove background | Local U²-Net cutout, erase and restore brushes, light and dark inspection, reset and original recovery | Fine hair, translucent edges and low contrast |
| AI design | Prompt, palette, three generated options and a 3D preview before adding a layer | The model interprets a pattern brief. Use a photo or logo layer for a specific subject. |
| AI variations | Reuse the selected layer’s colors, edit the prompt and compare options without changing the current design | Adding a pattern can cover earlier patterns. Adjust opacity or reorder them. |
| Inspect | Mask coverage, projection, likely seam discontinuities, mirrored or inverted lettering and view shortcuts | Deliberate stripes can trigger warnings. Some meshes lack suitable paired seam edges. Readability inside photos requires visual review. |
| Gallery | Remix reviewed public designs on the selected vehicle. Undo returns to the preceding design within the history budget. | Nine originals ship with the studio. New submissions require public GitHub issue review. |
| Convert | Reproject editable layers or estimate a flattened PNG on a different vehicle | The match rate measures surface correspondence. Closely inspect any inferred areas, especially between body styles. |

## Local AI

The browser uses [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) to compare prompt meaning with design and color descriptions. The pattern renderer combines those matches with explicit colors, a palette and a seed. The 14 families cover racing stripes, mountains, contours, florals, waves, lightning, pixel art, skylines, animal markings, space, camouflage, geometry, flames and circuits. This approach supports reproducible pattern recipes. Free-form photographic generation is outside its scope.

[U²-Net](https://github.com/xuebinqin/U-2-Net) predicts a foreground mask on a 320 × 320 working copy. The studio scales this mask onto the artwork, preserving existing transparency. Restore the working original at any point after applying a cutout.

Both models run in dedicated workers with ONNX Runtime Web, using a single WebAssembly thread. The first prompt needs about 38 MB and the first cutout about 20 MB including a shared runtime of roughly 15 MB. Actual transfers depend on browser caching. If a device lacks support or cannot fetch the weights, use the gallery, lettering and local image tools. Rendering gallery recipes and opening saved projects require no model inference.

The build checks asset sizes and SHA-256 digests before publishing the [prompt model](https://github.com/charlesdegen/tesla-custom-wrap-skill/blob/main/pages/designer_build.py), [cutout model and shared runtime](https://github.com/charlesdegen/tesla-custom-wrap-skill/blob/main/pages/cutout_build.py). Model files are served from the same GitHub Pages site. [MiniLM notices](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/designer/NOTICE.txt) and [U²-Net and runtime notices](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/CUTOUT-NOTICES.txt) accompany them.

## What leaves the browser

Opening the site requests static assets, samples and the selected vehicle mesh. An AI action requests the required runtime and weights. There are no accounts, analytics events or remote inference calls. A vehicle link contains the trim selection. Prompts, images and filenames stay local during editing.

| File | Contents | Use |
| --- | --- | --- |
| `wrap-*.wrap.json` | Editable project, including hidden layers, filenames and working originals | Keep private. Save a copy before leaving. Limit 64 MiB. |
| `remix-*.wrap.json` | Visible lettering and pattern recipes with colors and placement | Inspect before pasting into a **public** GitHub issue. Hide imported photos first. |
| `*.png` from Download wrap PNG | Flat texture with the target vehicle’s exact alpha mask | Transfer to Paint Shop. |
| `*-preview.png` | Snapshot of the rendered car | Share a view with another person. |

## Release checks

[Browser and CLI test commands](../references/workflows.md#test-the-package) exercise real model workers, cutout recovery, project replay, gallery undo, network destinations, camera controls, surface transfer and actual downloads. The full browser cycle visits each of the 12 vehicles as a source and a destination. The surface matrix checks all 132 ordered pairs of different templates. The independent validator compares native dimensions and every alpha byte to the pinned Tesla template. CI runs representative end-to-end browser cases alongside the 12-template mask and mesh checks.

Keep exports within 980,000 bytes and filenames within 30 characters including the extension. See [Tesla’s official image requirements](https://github.com/teslamotors/custom-wraps#image-requirements). The vehicle remains the final test for Paint Shop acceptance, orientation and panel fit.

## Next evidence to collect

With owner consent, measure time to the first accepted export, reversed lettering caught before transfer and how often designers keep a generated option. Record trim, software version and any visible panel offset when reporting an in-car mismatch. Keep private artwork out of public reports.
