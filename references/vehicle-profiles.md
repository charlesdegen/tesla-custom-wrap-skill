# Vehicle proportions and trim references

Use the exact template slug when comparing the viewer with [Tesla’s 12 reference renders](https://github.com/teslamotors/custom-wraps/tree/86c7d31454caf0f20af6f6af105f577643f13bce#select-your-vehicle). Each folder contains a front three-quarter view in `vehicle_image.png` and the paint mask in `template.png`. A shared wheelbase does not imply a shared mask.

The numbers below are nominal millimetres from Tesla’s U.S. owner manuals. Width excludes mirrors. Front overhang runs from the nose to the front axle. Air suspension uses the medium setting. Wheel options, loading and regional equipment can change the stance. The last column lists features to check against Tesla’s renders.

| Template | Length × width × height | Wheelbase | Front overhang | Visual checks |
| --- | --- | ---: | ---: | --- |
| [`model3`][3-old] | 4695 × 1850 × 1445 | 2875 | 841 | Tall swept lamps, horizontal lower corner lights |
| [`model3-2024-base`][3] | 4720 × 1850 × 1440 | 2875 | 868 | Slim headlights, smooth bumper, narrow lower intake |
| [`model3-2024-performance`][3] | 4724 × 1850 × 1431 | 2875 | 872 | Recessed bumper corners, dark splitter and trunk lip |
| [`modely`][y-old] | 4751 × 1921 × 1624 | 2890 | 875 | Tall arched roof, swept lamps, black wheel arch trim |
| [`modely-2025-base`][y] | 4794 × 1920 × 1621 | 2890 | 893 | Separate slim lamps, wide lower intake |
| [`modely-2025-premium`][y] | 4790 × 1920 × 1624 | 2890 | 889 | Continuous front light strip, separate lower lamps |
| [`modely-2025-performance`][y] | 4796 × 1920 × 1611 | 2890 | 895 | Dark mirrors, triangular corner inlets, lower stance |
| [`modely-l`][y] | 4969 × 1920 × 1664 | 3040 | 889 | Extended rear doors and roofline, taller rear quarter glass |
| [`models-2021`][s] | 5021 × 1987 × 1430 | 2960 | 961 | Low, long hood with a narrow V at its leading edge |
| [`models-2025-plaid`][s] | 5046 × 1987 × 1430 | 2960 | 963 | Broad black splitter, trapezoidal corner vents |
| [`modelx-2021`][x] | 5057 × 1999 × 1680 | 2965 | 988 | Extended windshield, paired handles at the centre pillar, raised wing |
| [`cybertruck`][ct] | 5683 × 2032 × 1794 | 3635 | 878 | Sharp roof peak, open bed, angular arch cladding |

## Check a profile

1. In a side view, compare the front wheel position and axle spacing to the table. Measure both along the body from the nose. The rear axle sits at the front overhang plus the wheelbase. For example, the Model Y L adds 150 mm between axles and 29 mm behind the rear axle relative to Premium.
2. Orbit to the front corner and compare the lamps, hood edge and bumper with the corresponding Tesla render. Check the wheel arches and both sides with an asymmetric design so a flipped graphic is obvious.
3. Compare the same PNG in **Toybox → Paint Shop → Wraps** on the target car. Inspect doors, mirrors, bumper corners and panel joins at multiple angles. The public masks show paintable pixels. Exact surface coordinates and seam placement require the vehicle’s 3D mapping.

[3-old]: https://www.tesla.com/ownersmanual/2017_2023_model3/en_us/GUID-56562137-FC31-4110-A13C-9A9FC6657BF0.html
[3]: https://www.tesla.com/ownersmanual/model3/en_us/GUID-56562137-FC31-4110-A13C-9A9FC6657BF0.html
[y-old]: https://www.tesla.com/ownersmanual/2020_2024_modely/en_us/GUID-E47C4A6D-528E-419C-8C57-FD3864644C34.html
[y]: https://www.tesla.com/ownersmanual/modely/en_us/GUID-1E76B638-7B12-4D9A-8767-94B7F1E92A0E.html
[s]: https://www.tesla.com/ownersmanual/models/en_us/GUID-91E5877F-3CD2-4B3B-B2B8-B5DB4A6C0A05.html
[x]: https://www.tesla.com/ownersmanual/modelx/en_us/GUID-91E5877F-3CD2-4B3B-B2B8-B5DB4A6C0A05.html
[ct]: https://www.tesla.com/ownersmanual/cybertruck/en_us/GUID-12A976DD-EB60-431B-AFF1-5A37E95006DB.html

## Alignment checks

The viewer pairs each decoded template alpha digest with the corresponding [Wrap Factory preview GLB](https://github.com/bowiehole/wrap-factory/tree/c625ae67988e70226bfdc07feab5882939c95f01/docs/models). [The registry](../tesla_wrap/vehicles.py) pins both sources. The independent meshes use metres, +Y up and −Z forward. Each paint triangle carries its own texture coordinates in `TEXCOORD_0`. Only the `Tesla_Wrap` material takes the PNG. Its origin is the top left, so the viewer leaves Y unflipped. On all 12 meshes some nominal paint triangles have zero texture area. These include wheel wells and window trim that would otherwise stretch a single artwork pixel across an entire part. The browser and offline viewers keep them as fixed trim and exclude them from picking, even when the collapsed point lies inside the mask. The same rule applies to faces farther than four pixels from the paint mask. A four-pixel extension outside the mask reduces edge bleed during texture filtering. The original image stays intact.

| Check | What it catches |
| --- | --- |
| [Template identity](../tests/official_templates.py) | A named trim conflicting with the actual mask, a renamed reference file, wrong full masks, or a mismatched local GLB. The preview allows partial designs and up to 1.25% spill relative to the paintable area. |
| [Triangle rasterization](../tests/mesh_alignment.py) | An incorrect template, UV channel or orientation. Each mesh must land at least 99.9% of its rasterized paint pixels inside the intended mask and cover at least 80% of that mask. Every mapped pixel must be inside the mask or at most one pixel beyond it. The mask includes margins outside the painted triangles. |
| [Surface landmarks](../tests/mesh_alignment.py) | Fourteen probes per vehicle check which side, height and longitudinal position the PNG maps to after the scene transforms. This includes the [Model Y L hatch rotation](https://github.com/teslamotors/custom-wraps/blob/86c7d31454caf0f20af6f6af105f577643f13bce/modely-l/example/Divide.png). |
| [Browser rendering](../tests/preview_browser.cjs) | The red and green channels of a test image encode its column and row. Chrome samples both doors on each side in True colors mode and compares the displayed values with the coordinates picked on the car. |

These checks measure the fit of the pinned meshes to the published masks. A design can still have discontinuities if adjacent body panels use distant parts of the PNG. Wheels, trim details and lighting can differ from the target car. A final comparison in Paint Shop establishes how a specific car and software version display the design.
