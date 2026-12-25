"""Generate coordinate-coded HTML fixtures for the offline browser test."""

import os
import sys
from functools import cache
from pathlib import Path

import numpy as np
from PIL import Image
from tesla_wrap import preview3d
from tesla_wrap.common import MODELS, load_template

if __name__ == "__main__":
    directory = Path(sys.argv[1])
    mesh_dir = Path(os.environ["TESLA_MESH_DIR"])
    # Download each checked Three.js module once for the full test run.
    preview3d.import_map = cache(preview3d.import_map)
    for slug in MODELS:
        template = Path("templates") / slug / "template.png"
        _, alpha = load_template(template)
        y, x = np.indices(alpha.shape)
        # Every 4x4 block has a unique red/green pair. Blue distinguishes it from trim.
        pixels = np.dstack((x // 4, y // 4, np.full_like(x, 185), alpha))
        source = directory / f"{slug}.png"
        Image.fromarray(pixels.astype(np.uint8)).save(source)
        preview3d.main(
            [
                "--template",
                str(template),
                "--wrap",
                str(source),
                "--mesh",
                str(mesh_dir / f"{slug}.glb"),
                "--vendor-three",
                "-o",
                str(directory / f"{slug}.html"),
            ]
        )
