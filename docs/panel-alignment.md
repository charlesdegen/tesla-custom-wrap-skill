# Checking curved panels

[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) · [Download the circle grid](images/alignment.png) · [Run the checks](../references/workflows.md#test-curved-panels-and-seam-colors)

Choose the model and trim, add the circle grid as an **Image** layer and select **Full-body artwork**. Keep **Full body** and **Seamless wrap** selected. Try **Fit subject** if the center mark is off the panel. Open **Review all six views**.

- Follow a horizontal row over the doors and wheel openings. Check the paired edges for a step.
- Inspect the hood, bumper corners and tail from more than one angle. A round mark viewed at a grazing angle looks elliptical even on a flat panel.
- For lettering, choose **Both sides · readable**. For a repeating texture, try **Repeat across car**. For one decal, choose **One placement**.
- Reopen the exported PNG in **Check wrap**. Inspect sharp creases, disconnected trim and wide gaps in Tesla Paint Shop. A preview mesh cannot certify the in-car rendering.

![Asymmetric diagnostic grid with cyan and orange rings, a yellow center cross and red orientation bands](images/alignment.png)

## Seamless full-body artwork

All 15 gallery backgrounds, AI patterns, generated images and uploaded images start with **Seamless wrap**. To apply it to a saved layer, select **Layout → Full-body artwork**, **Panels → Full body** and **Image edges → Seamless wrap**. The setting is stored with each layer. You can also limit it to one group of panels.

The [renderer](../pages/panorama.js) uses positions on the vehicle to continue a design across disconnected pieces of the flat PNG. Photos and generated images blend side and end views over the shoulders. A repeating pattern follows a single folded path over the ends to keep stripes distinct. The renderer estimates template pixel spacing and filters fine detail before resampling. It preserves transparency, so a cutout can still show the layer below.

**Cybertruck** has a flat nose and tailgate. A side projection based on vehicle length alone stretched the last few image columns across each end. The new projection adds distance across the face as the artwork turns. A [separate matching pass](../pages/surface.js) checks the outward normals on the front bevels and almost perpendicular tailgate edges. It pairs the nearest unused pixels on different panels within 16 mm in the mesh and 4 mm along the crease. This adds 465 pairs to the truck’s 887 smooth pairs.

### What passed

The [browser test](../tests/full_body_browser.cjs) downloaded 18 designs on each of 12 templates. The 216 files comprise 180 gallery exports, 12 uploads, 12 on-device AI patterns and 12 deterministic images supplied by a test worker. A [separate WebGPU run](../tests/freeform_browser.cjs) used the real SDXS model to generate 12 more wraps. The [PNG check](../tests/export_pairs.mjs) compares the decoded RGB values at 16,438 paired locations per set of 12 vehicles.

| Downloads | Files | Paired colors checked | Mismatches |
| --- | ---: | ---: | ---: |
| Gallery, uploads, AI patterns and fixed image fixture | 216 | 295,884 | 0 |
| Real SDXS generations | 12 | 16,438 | 0 |

All 228 PNGs retained their template dimensions and exact alpha masks within the 980,000-byte export target. These checks cover registered pixels. They cannot guarantee an uninterrupted motif over every gap, an arbitrary crop or an exact match to the in-car renderer. Inspect sharp creases in Paint Shop. Glass, lights and unpainted trim interrupt the artwork by design.

## Full-body flight scenes

The [SpaceX collection](../community/README.md#spacex-collection) keeps the main subject on both doors and the hood. The trunk or tailgate samples the surrounding landscape to leave space for the rear wordmark. Each of the three logo layers moves independently.

The [independent corner test](../tests/cybertruck_corners.mjs) searches the Cybertruck mesh directly. It found 112 nose, 105 hood and 169 tailgate pairs across both sides. On the six SpaceX designs all 2,316 comparisons matched, including the 88–90° folds at the rear. The [nearby-edge test](../tests/flight_junctions.mjs) also checks locations outside the exact pairs. Both tests compare the same six exports per vehicle with the [previous panorama](https://github.com/charlesdegen/tesla-custom-wrap-skill/tree/4a395d2426cf0e6a7d34663f5b881ce07ce1c790).

| Sample locations | Comparisons | Previous mean | New mean | Previous 95th percentile | New 95th percentile |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cybertruck sharp folds | 2,316 | 5.14 | 0 | 17 | 0 |
| Cybertruck neighboring paint edges | 2,298 | 9.96 | 7.00 | 47 | 30 |
| All models, adjacent pixels across projection changes | 46,338 | 7.83 | 5.67 | 32 | 23 |
| All models, neighboring paint edges | 162,036 | 8.67 | 6.25 | 38 | 26 |

The statistic is the largest absolute RGB channel difference on a 0–255 scale. Real artwork detail contributes to it. The nearby-edge test requires a gap within 0.5% of vehicle length and a surface-normal dot product of at least 0.86. Cybertruck has no eligible projection changes under that criterion, which is why the sharp-fold test matters.

## Separate panel layouts

For **Reflect image**, **Show layer below** and ordinary **Blend colors** layouts, the editor uses neighboring points and normals from the selected 3D mesh. It rotates local surface displacements into a common plane, then fits image coordinates to those distances in two passes. Separate views keep artwork upright across the doors, hood and tail. The editor caches the solution so moving, scaling or rotating the layer reuses it.

Both viewers exclude [mesh faces with zero texture area](../references/vehicle-profiles.md). A point or line of image data cannot cover a triangle. The viewer keeps these faces as fixed trim so a single paint pixel cannot color an entire wheel well. This affects preview and picking only.

The seam finder tracks individual meshes even where their flat template regions touch. A pair must be mutually nearest, have similar normals, be close in depth and lie within 0.36% of vehicle length. During the fine pass both points take the same coordinate. The PNG exporter preserves matching colors during size reduction and retains deliberate color breaks. Tesla’s original alpha bytes remain unchanged.

### Measured stretch for separate panels

The table below measures the separately framed projection before seamless blending. For each sampled triangle, the ratio of the two principal stretches measures how far a small circle departs from round on the surface. A value of 1 is round. A value of 2 means one axis is twice the length of the other. The table compares **Fit subject** on a 1536 × 768 image with [the earlier projection](https://github.com/charlesdegen/tesla-custom-wrap-skill/tree/aaf8e95f14eb4221c3bc2e3ad47a930940cb339e). The 95th percentile is the current ratio below which 95% of sampled triangles fall.

| Template | Samples | Above 2, before | Above 2, after | 95th percentile | Matched edge pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| `cybertruck` | 130,445 | 59.96% | 0.00% | 1.226 | 887 |
| `model3` | 205,226 | 66.06% | 0.77% | 1.363 | 1,681 |
| `model3-2024-base` | 235,598 | 66.74% | 0.52% | 1.353 | 1,806 |
| `model3-2024-performance` | 231,544 | 66.78% | 0.60% | 1.341 | 1,804 |
| `modely` | 220,294 | 64.63% | 1.29% | 1.414 | 1,604 |
| `modely-2025-base` | 157,700 | 63.43% | 0.95% | 1.309 | 1,183 |
| `modely-2025-premium` | 181,114 | 65.00% | 0.44% | 1.225 | 1,002 |
| `modely-2025-performance` | 180,630 | 64.65% | 0.32% | 1.216 | 1,091 |
| `modely-l` | 205,749 | 70.38% | 0.42% | 1.227 | 656 |
| `models-2021` | 145,193 | 71.73% | 1.37% | 1.499 | 1,885 |
| `models-2025-plaid` | 136,446 | 72.11% | 1.09% | 1.344 | 1,553 |
| `modelx-2021` | 103,744 | 65.82% | 0.89% | 1.375 | 821 |

Across 2,133,683 samples, the share above 2 fell from 66.47% to 0.71% for **Fit subject** and from 52.36% to 0.71% for **Fill panels**. The counts weight native texture samples equally, so they do not represent physical panel area.

[The geometric test](../tests/distortion.mjs) compares local image gradients against the 3D surface metric before edge fill. It samples smooth, oblique paint where no absolute normal component reaches 0.965, excludes bleed and degenerate triangles, and checks matched seam pixels separately. It does not measure camera perspective or require a single panoramic image across independent views.

[The download test](../tests/export_pairs.mjs) checks the 15,973 matched pairs across five exports per vehicle. The cases cover both framings with reflection, blended borders, transparent edges and a tiled image at 27°. Each export must preserve matching RGB at paired texels and the complete native alpha mask. These checks cover the pinned preview meshes. Deep folds, separated surfaces and transitions between artwork regions can still interrupt an individual motif.
