# Checking curved panels

[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) · [Download the circle grid](images/alignment.png) · [Run the checks](../references/workflows.md#test-curved-panels-and-seam-colors)

Choose the model and trim, add the circle grid as an **Image** layer and select **Full-body artwork**. Start with **Fit subject** and **Reflect image**. Open **Review all six views**.

- Follow a horizontal row over the doors and wheel openings. Check the paired edges for a step.
- Inspect the hood, bumper corners and tail from more than one angle. A round mark viewed at a grazing angle looks elliptical even on a flat panel.
- For lettering, choose **Both sides · readable**. For a repeating stripe, try **Repeat across car**. For a photo, use **Blend colors** to keep extra copies of the subject off the fenders.
- Reopen the exported PNG in **Check wrap**. Inspect sharp creases, disconnected trim and wide gaps in Tesla Paint Shop. A preview mesh cannot certify the in-car rendering.

![Asymmetric diagnostic grid with cyan and orange rings, a yellow center cross and red orientation bands](images/alignment.png)

## What changed

The previous fit compressed the outer image columns onto long stretches of bodywork. The current projection uses neighboring points and normals from the selected 3D mesh. It rotates local surface displacements into a common plane, then fits image coordinates to those distances in two passes. Separate views keep artwork upright across the doors, hood and tail. The editor caches the solution so moving, scaling or rotating the layer reuses it.

Both viewers exclude [mesh faces with zero texture area](../references/vehicle-profiles.md). A point or line of image data cannot cover a triangle. The viewer keeps these faces as fixed trim so a single paint pixel cannot color an entire wheel well. This affects preview and picking only.

The seam finder tracks individual meshes even where their flat template regions touch. A pair must be mutually nearest, have similar normals, be close in depth and lie within 0.36% of vehicle length. During the fine pass both points take the same coordinate. The PNG exporter preserves matching colors during size reduction and retains deliberate color breaks. Tesla’s original alpha bytes remain unchanged.

## Measured stretch

For each sampled triangle, the ratio of the two principal stretches measures how far a small circle departs from round on the surface. A value of 1 is round. A value of 2 means one axis is twice the length of the other. The table compares **Fit subject** on a 1536 × 768 image with [the earlier projection](https://github.com/charlesdegen/tesla-custom-wrap-skill/tree/aaf8e95f14eb4221c3bc2e3ad47a930940cb339e). The 95th percentile is the current ratio below which 95% of sampled triangles fall.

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

## Full-body flight scenes

The [SpaceX collection](../community/README.md#spacex-collection) keeps the main subject on both doors and the hood. The [projection](../pages/flight-wrap.js) follows the door surface, then uses the same body height and fore/aft distance on both sides of each fender join. It blends the panorama around the corners in vehicle coordinates. The hood and hatch continue down the painted bumpers. The rear samples the landscape beside the rocket to keep a second nose cone out of the light bar. Steering the scene moves all these views together. Each of the three logo layers has its own controls.

Only the default **Full body → Fill panels → Blend colors** configuration uses this full panorama. Other framing or edge modes let you switch back to separate panels. The paint mask excludes glass, lamps and unpainted trim. A continuous texture cannot fill those gaps.

### Comparing the two projections

The [browser suite](../tests/spacex_browser.cjs) exported six scenes on 12 vehicles. All 95,838 registered pairs matched exactly in the full-body PNGs, including 192 partially transparent pairs. The [gradient test](../tests/mural.mjs) separately checks coverage before compositing and checks for sudden jumps just inside a projection boundary.

The [junction comparison](../tests/flight_junctions.mjs) compares exported colors at the same nearby locations in the original two-layer gallery (commit `dd6a290`) and the four-layer gallery. The statistic is the largest absolute RGB channel difference on a 0–255 scale. Smaller differences indicate smoother transitions. Fine artwork detail also contributes.

| Sample locations | Comparisons | Original mean | Full-body mean | Original 95th percentile | Full-body 95th percentile |
| --- | ---: | ---: | ---: | ---: | ---: |
| Adjacent texels across projection changes | 46,338 | 64.80 | 7.83 | 194 | 32 |
| Neighboring edges on separate paint islands | 162,036 | 22.63 | 8.67 | 117 | 38 |

Samples must be within 0.5% of vehicle length and have a surface-normal dot product of at least 0.86. The second group excludes the exact registered pairs. Cybertruck has no eligible samples in the first group. Its separate-edge mean fell from 10.30 to 9.96, while its 95th percentile rose from 46 to 47. These comparisons cover the pinned preview meshes and exported PNGs. They do not measure in-car rendering or vinyl fit.
