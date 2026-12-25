# Tesla Paint Shop reference

[Tesla’s live guide](https://github.com/teslamotors/custom-wraps#how-to-use-custom-wraps) is the authority for wraps. The [revision used in integration tests](https://github.com/teslamotors/custom-wraps/tree/86c7d31454caf0f20af6f6af105f577643f13bce) contains the 12 templates below. The CLI fetches the current upstream version. If a vehicle or trim is absent, check the live catalog before substituting a different layout.

## Vehicle templates

Each slug identifies a folder containing `template.png`. The template defines where the car's panels sample the flat image, also called its UV layout. Similar-looking models can use different masks.

| Vehicle | Year or variant | Slug | Native pixels |
| --- | --- | --- | --- |
| Cybertruck | All listed | `cybertruck` | 1024 × 768 |
| Model 3 | Original, before 2024 refresh | `model3` | 1024 × 1024 |
| Model 3 | 2024+ Standard or Premium | `model3-2024-base` | 1024 × 1024 |
| Model 3 | 2024+ Performance | `model3-2024-performance` | 1024 × 1024 |
| Model Y | Original, before 2025 refresh | `modely` | 1024 × 1024 |
| Model Y | 2025+ Standard | `modely-2025-base` | 1024 × 1024 |
| Model Y | 2025+ Premium | `modely-2025-premium` | 1024 × 1024 |
| Model Y | 2025+ Performance | `modely-2025-performance` | 1024 × 1024 |
| Model Y L | Long wheelbase | `modely-l` | 1024 × 1024 |
| Model S | 2021+ | `models-2021` | 1024 × 1024 |
| Model S | 2025+ Plaid | `models-2025-plaid` | 1024 × 1024 |
| Model X | 2021+ | `modelx-2021` | 1024 × 1024 |

## Wrap limits and local checks

| [Tesla’s published requirement](https://github.com/teslamotors/custom-wraps#image-requirements) | How this project implements it |
| --- | --- |
| PNG, 512 × 512 through 1024 × 1024 | Prefer native dimensions. The validator checks both sides, decodes the PNG and rejects damaged, multi-frame or fully transparent files. |
| Maximum 1 MB | The generator targets ≤980,000 bytes. Validation warns above that target and rejects above 1,048,576 bytes. Tesla does not define the byte convention here. Stay under the generation target for delivery. |
| Maximum 30 characters, letters and numbers plus spaces, underscores and dashes | Use ASCII. The project conservatively counts `.png` toward the 30 characters, leaving 26 for the stem. Tesla does not specify extension counting. |
| Up to 10 wraps from each source | Count app and USB files separately. The CLI checks individual files, not the receiving library. |

**Mask checks.** The template's alpha channel describes coverage, including soft edges. Generated wraps copy that channel and clear hidden RGB. With `--template`, the validator checks alignment, visible paint and transparency outside the mask. A file fails if more than 2% of outside pixels exceed alpha 32/255. Smaller leaks, low coverage and large mean alpha differences can still produce warnings. These thresholds are project choices. A pass cannot confirm where a word or emblem lands on the car.

**Resizing.** `--size` sets the longer side while keeping the aspect ratio. A square layout supports 512–1024. For Cybertruck use 682–1024, so the rounded height remains at least 512. An 800 × 600 file needs the Cybertruck template for validation. A square version of that layout triggers a stretch warning.

## Transfer a wrap

1. Save the **original PNG** from the agent or output folder. If the agent ran remotely, download the file to your phone or computer first. Avoid screenshots, compressed messaging previews and format conversion. Keep sheets, HTML, decals and plate backgrounds out of the wrap folder.
2. Choose one transfer method from [Tesla’s instructions](https://github.com/teslamotors/custom-wraps#how-to-use-custom-wraps).
   - **Phone** — In Tesla app 4.59.0 or later, open **Creations → Wrap → Upload** and select the saved PNG.
   - **USB** — Use a compatible drive with a root-level `Wraps/` folder. Copy the PNG directly inside. Tesla lists exFAT, FAT32 (MS-DOS FAT on Mac), ext3 and ext4. NTFS is unsupported. Keep map and firmware updates off this drive. Back up existing files before any reformat.
3. In the parked vehicle, open **Toybox → Paint Shop → Wraps**. Select the design and check both sides, front and rear. Verify orientation on the actual car before relying on a precise placement.

If the wrap is missing, check the exact filename, file size, PNG format, app or drive count, folder nesting and drive format. Revalidate the downloaded copy against the same template. If the design is distorted, verify the trim and start from its native mask.

## Accessory checks

The cited Tesla wrap guide covers full wraps. The following are **local compatibility profiles** for optional accessories. Availability and accepted formats depend on the app and car software. Check the options visible on the target vehicle.

| Asset | Generator and validator | Where to look if available |
| --- | --- | --- |
| Decal | Generates a transparent 512 × 512 PNG. Checks sides of 64–2048 pixels and the wrap byte ceiling. Other dimensions or minimal transparency may warn. | Tesla app **Creations → Decals**, then **Paint Shop → Decals** while parked. |
| Plate background | Generates 420 × 200. Accepts 420 × 200, 400 × 200 or 420 × 100 PNGs up to 512,000 bytes. | USB `LicensePlate/`, then **Paint Shop → Customize → License Plate → Background**. |

Use `--asset-type decal` or `--asset-type plate` for these files. `auto` uses dimensions and transparency. A transparent 512 × 512 wrap can look like a decal, so `auto` favors wrap checks for that size when a template is supplied.
