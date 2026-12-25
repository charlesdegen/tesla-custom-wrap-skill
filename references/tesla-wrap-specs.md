# Tesla custom wrap specifications

Source: [teslamotors/custom-wraps](https://github.com/teslamotors/custom-wraps). This page collects the official requirements and notes observed in the official templates. If Tesla changes the repository, the official repository wins.

## What a wrap is

A custom wrap changes how the car looks in the 3D vehicle visualization in Paint Shop. It is an image laid out on the vehicle's UV template. It does not change the physical paint.

## Models and template folders

| Folder slug | Vehicle | Template size |
| --- | --- | --- |
| `cybertruck` | Cybertruck | 1024x768 |
| `model3` | Model 3 | 1024x1024 |
| `model3-2024-base` | Model 3 (2024+) Standard & Premium | 1024x1024 |
| `model3-2024-performance` | Model 3 (2024+) Performance | 1024x1024 |
| `modely` | Model Y | 1024x1024 |
| `modely-2025-base` | Model Y (2025+) Standard | 1024x1024 |
| `modely-2025-premium` | Model Y (2025+) Premium | 1024x1024 |
| `modely-2025-performance` | Model Y (2025+) Performance | 1024x1024 |
| `modely-l` | Model Y L | 1024x1024 |
| `models-2021` | Model S (2021+) | 1024x1024 |
| `models-2025-plaid` | Model S (2025+) Plaid | 1024x1024 |
| `modelx-2021` | Model X (2021+) | 1024x1024 |

Each folder contains `template.png`, `vehicle_image.png`, a short README and an `example/` folder of sample wraps.

## Official workflow

1. Download the template for the specific vehicle model.
2. Edit the template with the custom design, filling in the white areas.
3. Save the design as a PNG file (512x512 to 1024x1024 pixels, max 1 MB).
4. Transfer the wraps to the vehicle with the mobile app or a USB drive:
   - Mobile app (requires v4.59.0 or later): Creations, then Wrap, then Upload.
   - USB drive: place the wraps in a folder called `Wraps`.
5. Apply in the Tesla: Toybox, then Paint Shop, then the Wraps tab.

## Image requirements

- **Resolution:** 512x512 to 1024x1024 pixels (use the template size for best results).
- **File size:** images must be no larger than 1 MB.
- **File name:** alphanumeric characters, underscores, dashes, and spaces only (max 30 characters).
- **File format:** PNG.
- **File count:** up to 10 from the mobile app and up to 10 from a USB drive.

## USB drive setup

1. Format the USB drive as one of the following:
   - exFAT
   - FAT32 (for Windows)
   - MS-DOS FAT (for Mac)
   - ext3
   - ext4
   - NTFS is not currently supported.
2. Create a folder called `Wraps` at the root level of the drive.
3. Place the PNG files inside the `Wraps` folder.
4. Make sure the drive does not contain map or firmware updates.

## USB drive troubleshooting

If wraps do not load from a USB drive:

- Make sure the USB drive is formatted correctly and does not contain map update or firmware update files.
- Check that the wrap images meet the requirements listed above.

## UV masking notes

- Templates are RGBA PNGs. The alpha channel defines the UV layout: fully transparent pixels are outside the vehicle panels, and opaque or partly opaque pixels are paintable. The visible template art is light gray or white on the paintable areas.
- Panel islands are separate. A continuous picture on the flat template is split across panels, and some panels are rotated or mirrored when shown on the 3D car. Preview the result and expect seams at panel boundaries.
- Edges of the mask are anti-aliased, so alpha values between 0 and 255 appear along panel borders. Copying the template alpha keeps those edges smooth.
- Recommended output: use the template's alpha channel as the wrap's alpha channel, and set RGB to 0 where alpha is 0. The scripts in this repository do this.
- Most official examples use the template alpha exactly. Some official examples intentionally change alpha inside panels for partial transparency effects, and a few leave areas outside the mask opaque. Matching the template mask is the safest choice.
- Cybertruck: the template is 1024x768. Most official Cybertruck examples are 1024x768; a few are 1024x1024, which is the same layout stretched vertically. This skill outputs Cybertruck wraps at the template's native 1024x768 by default, and the validator accepts both.
- The `models-2025-plaid/example/Alpha_Mask.png` file is a grayscale copy of that template's mask, not a wrap.

## 2026 Holiday Update: decals

The 2026 Holiday Update (car software 2026.44.25, rolling out from December 12, 2026) added a Decals tab to Paint Shop. Tesla's note: "Paint Shop now has a Decals tab, where you can add decals and customize their appearance on your Tesla while in Park."

- **Car software:** 2026.44.25 or newer.
- **Tesla app:** 4.63.5 or newer. Upload under Creations > Decals.
- **In the car, in Park:** App Launcher > Toybox > Paint Shop > Decals.
- **Listed vehicles:** Model 3, Model Y and Cybertruck with the AMD infotainment computer, according to published release-note coverage.
- **File rules:** Tesla has not published decal size, format or count limits. This project writes a 512x512 PNG with a transparent background as a practical default.

## Custom license plate backgrounds

Custom plate backgrounds are shown on the car's on-screen visualization.

- **Format:** PNG.
- **Size:** commonly 420x200 or 400x200 pixels for North American plates; 420x100 pixels for longer European plates.
- **File size:** under 500 KB.
- **USB folder:** `LicensePlate` at the root of the drive, case-sensitive, no spaces.
- **Count:** up to 10 custom plate backgrounds.
- **In the car:** Toybox > Paint Shop > Customize > License Plate > Background.

These details come from published guides, not from the custom-wraps repository.
