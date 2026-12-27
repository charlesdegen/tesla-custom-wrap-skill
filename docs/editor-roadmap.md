# Wrap Studio features and verification

[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) · [Step-by-step editing](../references/workflows.md#create-a-wrap-in-wrap-studio) · [Gallery submissions](../community/README.md)

## Try a design

Choose **AI artwork** and enter “snowy peaks under a rose sunset, vintage travel poster.” Select **Generate wrap**. Preview the result on the car. Edit the description to redraw the same layer, or try the dice to change the composition. For a lighter download, choose **AI patterns** and compare three options. Select **Text**, type a number and choose **Both sides · readable**. Try another trim with **Convert design**. Use **Inspect**, then check both doors and the rear view before downloading.

| Tool | What you control | What to review |
| --- | --- | --- |
| Layers | Order, visibility, lock, duplicate, opacity, placement, rotation and scale for up to 12 image, text and pattern layers | Glass, wheel wells, hidden artwork and overlap |
| Projects | Save and reopen a versioned local file with vehicle, editable type, recipes, images and original cutout sources | Save before refreshing. Undo history and camera settings are session-only. Fonts can differ across devices. |
| Remove background | Local U²-Net cutout, erase and restore brushes, light and dark inspection, reset and original recovery | Fine hair, translucent edges and low contrast |
| AI artwork | Free-form text to image, live updates, variations, undo, source PNG and a movable full-body layer | Fine detail, subject placement, panel joins and reflections. Use Text for legible lettering. |
| AI patterns | Prompt, palette, three generated options and a 3D preview before adding a layer | The model interprets a pattern brief. Use a photo or logo layer for a specific subject. |
| AI variations | Reuse the selected layer’s colors, edit the prompt and compare options without changing the current design | Adding a pattern can cover earlier patterns. Adjust opacity or reorder them. |
| Inspect | Mask coverage, projection, likely seam discontinuities, mirrored or inverted lettering and view shortcuts | Deliberate stripes can trigger warnings. Some meshes lack suitable paired seam edges. Readability inside photos requires visual review. |
| Gallery | Remix reviewed public designs on the selected vehicle. Undo returns to the preceding design within the history budget. | The studio includes 15 starters, including [six SpaceX fan designs](../community/README.md#spacex-collection). New submissions require public GitHub issue review. |
| Convert | Reproject editable layers or estimate a flattened PNG on a different vehicle | The match rate measures surface correspondence. Closely inspect any inferred areas, especially between body styles. |

## Local AI

### Free-form images

**AI artwork** uses [SDXS-512-DreamShaper](https://huggingface.co/IDKiro/sdxs-512-dreamshaper) via a [pinned ONNX export](https://huggingface.co/skillsafeai/sdxs-512-dreamshaper-onnx-webgpu/tree/b23bf8f4f809a0beb6d095bf52b5854e0b66caef). A dedicated worker tokenizes up to 75 CLIP content tokens, encodes the text, runs one denoising step and decodes a 512 × 512 RGB image with TAESD. Short English descriptions work best. Spell out the scene and medium. Generated lettering and fine details can be unreliable.

- **First run** requires acceptance of the [SDXS](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/sdxs/SDXS-LICENSE.txt) and [DreamShaper](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/sdxs/DreamShaper-LICENSE.txt) licenses, including their use restrictions. Review [credits and licenses](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/sdxs/NOTICE.txt).
- **Storage** uses about 881 MB for weights fetched from Hugging Face and about 30 MB for the WebGPU runtime and tokenizer served by GitHub Pages. Every weight file is checked for byte length and SHA-256 before loading, including cached copies. The studio stores acceptance locally and tries to save verified weights in Cache Storage. Private browsing and eviction can prevent reuse. Model settings → **Clear model** removes those weights and acceptance while keeping artwork intact.
- **Latency** depends on the network, available memory and hardware. [WebGPU](https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html) with shader-f16 is preferred. CPU fallback uses single-threaded WebAssembly. Use a desktop if a low-memory device cannot open the model. The on-screen time measures inference. Download, initialization, the 650 ms typing pause and projection take additional time. The worker releases its sessions after five idle minutes.
- **Live preview** keeps the same random seed during edits. The dice request fresh noise. The queue retains only the latest pending prompt. Stop or collapse the panel to cancel outstanding work. Save a project to retain the resulting pixels. The prompt and seed are absent from the project.
- **Full-body artwork** measures the painted bands on the selected mesh. It places the subject upright on each side and blends the image over the shoulders, hood, painted bumpers and tail. Repeating patterns use a continuous distance around the corners so a stripe crosses a join once. Paired seam pixels share the same samples. The editor unfolds the curved paint surface once per mesh and reuses those coordinates as you move and scale the image. [Panel alignment](panel-alignment.md) explains the measurements and the remaining limits at sharp folds, gaps and transitions between views. Inspect all sides and verify the result in Paint Shop.

### Composition, placement and review

**Explore 10** runs ten seeds sequentially in the same worker. Each thumbnail uses the current vehicle, other layers and camera angle appropriate for the selected panel. **Try 10 styles** runs ten more prompts with a fixed seed and a different style prefix. The text field shows the chosen instruction after applying a result. Short prompts leave more space in the 75-token context. CPU batches can take minutes. Select an early result to stop the remaining work. Switching between completed sets reuses the previews until the dialog closes.

**Fit subject** weighs transparency, local detail and color contrast. The estimated center can miss a face or choose the stronger of two subjects. Drag to correct it, or try **Fill panels** for a centered crop. The **Panels** selector separates both sides, hood and front, and rear according to the model’s UV islands. Duplicate a layer to set different framing per region. The full-body design combines all three. Paired edge pixels share a projection and panel assignment.

**Image edges → Seamless wrap** is the default for gallery backgrounds, AI artwork, AI patterns and uploads. New opaque full-body images sit above previous backgrounds and below overlaid decals and text. A transparent source can reveal earlier layers. Reorder layers with the arrows.

**Blend colors** softens the image boundary, **Reflect image** can repeat lettering in reverse and **Show layer below** ends the artwork at its bounds. Saved projects retain their edge settings. Choose **One placement** for a decal.

**Review all six views** uses the live model, finish, lighting and grid. Save the six views as one 1992 × 2202 comparison PNG or select a camera to keep inspecting. The ten-look sheet is 1992 × 2730. Use **Download wrap PNG** to export the native texture for Paint Shop.

### Patterns and cutouts

The browser uses [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) to compare prompt meaning with design and color descriptions. The pattern renderer combines those matches with explicit colors, a palette and a seed. The 14 families cover racing stripes, mountains, contours, florals, waves, lightning, pixel art, skylines, animal markings, space, camouflage, geometry, flames and circuits. This approach supports reproducible pattern recipes.

[U²-Net](https://github.com/xuebinqin/U-2-Net) predicts a foreground mask on a 320 × 320 working copy. The studio scales this mask onto the artwork, preserving existing transparency. Restore the working original at any point after applying a cutout.

The pattern and cutout models run in dedicated workers with ONNX Runtime Web, using a single WebAssembly thread. The first pattern needs about 38 MB and the first cutout about 20 MB including a shared runtime of roughly 15 MB. Actual transfers depend on browser caching. If a device lacks support or cannot fetch the weights, use the gallery, lettering and local image tools. Rendering gallery recipes and opening saved projects require no model inference.

The build checks asset sizes and SHA-256 digests before publishing the [prompt model](https://github.com/charlesdegen/tesla-custom-wrap-skill/blob/main/pages/designer_build.py), [cutout model and shared runtime](https://github.com/charlesdegen/tesla-custom-wrap-skill/blob/main/pages/cutout_build.py). The pattern and cutout weights are served from the same GitHub Pages site. [MiniLM notices](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/designer/NOTICE.txt) and [U²-Net and runtime notices](https://charlesdegen.github.io/tesla-custom-wrap-skill/vendor/CUTOUT-NOTICES.txt) accompany them.

## What leaves the browser

GitHub Pages serves the site, sample and selected vehicle mesh. If the mesh fails to load or verify, the browser may request that same file from GitHub or jsDelivr without sending the page URL or credentials. An AI action requests the required runtime and weights. Hugging Face and its delivery network receive standard network information during an SDXS download. There are no accounts, analytics events or remote inference calls. A vehicle link contains the trim selection. Prompts, images and filenames stay local during editing.

| File | Contents | Use |
| --- | --- | --- |
| `wrap-*.wrap.json` | Editable project, including hidden layers, filenames and working originals | Keep private. Save a copy before leaving. Limit 64 MiB. |
| `remix-*.wrap.json` | Visible lettering and pattern recipes with colors and placement | Inspect before pasting into a **public** GitHub issue. Hide photos and generated images first. |
| `artwork-*.png` | Square source image from the thumbnail | Reuse the image as a layer. |
| `*.png` from Download wrap PNG | Flat texture with the target vehicle’s exact alpha mask | Transfer to Paint Shop. |
| `*-preview.png` | Snapshot of the rendered car | Share a view with another person. |

## Release checks

[Browser and CLI test commands](../references/workflows.md#test-the-package) exercise real model workers, cutout recovery, project replay, gallery undo, network destinations, camera controls, surface transfer and actual downloads. The full browser cycle visits each of the 12 vehicles as a source and a destination. The surface matrix checks all 132 ordered pairs of different templates. The independent validator compares native dimensions and every alpha byte to the pinned Tesla template. CI runs representative end-to-end browser cases alongside the 12-template mask and mesh checks.

Keep exports within 980,000 bytes and filenames within 30 characters including the extension. See [Tesla’s official image requirements](https://github.com/teslamotors/custom-wraps#image-requirements). The vehicle remains the final test for Paint Shop acceptance, orientation and panel fit.

## Next evidence to collect

With owner consent, measure time to the first accepted export, reversed lettering caught before transfer and how often designers keep a generated option. Record trim, software version and any visible panel offset when reporting an in-car mismatch. Keep private artwork out of public reports.

For free-form artwork, CI checks CLIP token IDs, framing, both projection modes across 12 meshes, consent, a corrupted download and six-view rendering from a local image. The full release suite generates and exports an image on each template with the real model. It also tests live prompt replacement, seed reuse, reroll, undo, movement, scale, saving and reopening a project. The validator compares every export with the original Tesla alpha channel.
