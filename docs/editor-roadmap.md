# Wrap Studio editor roadmap

**Build editable layers and local project files first.** An owner should be able to mirror a graphic, keep a racing number readable on both doors, then reopen the design tomorrow and change just the number. That same workflow would let owners try AI suggestions without losing their original work.

## Available today

[Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) supports all 12 vehicle templates. Add a JPG, PNG or WebP, then drag, scale and rotate the image on the car. Copy it to keep lettering readable, mirror it for directional graphics or repeat it as a texture. Pick an independent base color from the image’s extracted swatches or the color picker. Undo and redo edits, inspect the flat map and 3D preview, then export the PNG locally. The live editor uses no AI.

## What the evidence supports

In a [Model Y community discussion](https://www.reddit.com/r/TeslaModelY/comments/1pyhn75/), one commenter requested mirroring across doors and reported paint spilling outside a panel. Another wanted separate paint, artwork and dirt or gloss layers. These are individual reports about another editor. They give us specific tasks to test but no measure of demand.

[TeslaWrap.art](https://teslawrap.art/about) describes local editing with layers, shapes and text. [Tesla Wrap Studio](https://teslawrap.studio/en-GB) advertises editable designs, cloud saves and AI generation from prompts or reference images. These products demonstrate possible workflows. Whether owners want AI in this editor remains an open question.

## Proposed priorities and acceptance tests

1. **Editable image and text layers.** Reorder, hide and lock layers. Mirror a graphic independently of the number above it. Verify both doors in 3D and undo each change separately.
2. **Local save and reopen.** Download a versioned project containing the trim, original assets, colors and layer settings. Reopen it in a fresh tab on the same browser and reproduce identical pixels on the flat wrap map. Reject invalid files without replacing the open project.
3. **On-device subject cutout.** Remove the background from a photo, refine the edge over light and dark paint, then restore the original in one action. Verify that no image data leaves the browser. Keep manual editing available on unsupported devices.
4. **Optional AI variations.** Start with a selected layer, palette and short prompt. Compare three proposals on the same trim. Accept one as a new layer or discard all three. Keep locked artwork, lettering and vehicle masks unchanged. If processing requires a remote service, show the destination, exact inputs and cost before asking permission for each request.

Before prioritizing AI generation, ask owners to make a two-door design with and without suggestions. Compare time to a usable export, reversed lettering and how often owners keep a suggestion. Collect feedback by consent without retaining artwork.

## Release checks

Test every template with lettering, a stripe crossing a seam and a noisy photograph. Decode each exported PNG and compare its dimensions and every alpha byte against the selected template. Keep filenames within 30 characters including `.png` and downloads within 980,000 bytes, below [Tesla’s 1 MB limit](https://github.com/teslamotors/custom-wraps#image-requirements). Verify that grids and lighting stay out of the export. Record in-car Paint Shop results separately from browser checks.
