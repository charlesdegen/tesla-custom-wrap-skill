"""Pair known Tesla masks with independently hosted Wrap Factory preview meshes."""

from __future__ import annotations

import hashlib
import urllib.request
from pathlib import Path

import numpy as np

from tesla_wrap.common import MODELS

# SHA-256 of decoded alpha (row major) from teslamotors/custom-wraps @ 86c7d31.
# A renamed PNG still identifies its vehicle. A different mask must be requalified.
MASK_SHA256 = {
    "cybertruck": "5a1397fc5e8d62b8c3b4cddd435349b6ad28ee0db868ccdbbf30821df5002013",
    "model3": "8c6e80f06ed581beb0e808bf895053252d50cd56a90e0ed024ba46fc17fcbb23",
    "model3-2024-base": "a98771950a56ad6f5228f29aa2107d14b51c7016a7e799bcb4e432d7850d96d0",
    "model3-2024-performance": "edb552b251a1fe43e3e0d853cd14aa4ac3665bbdd09404e11cad58a5c2257d3a",
    "modely": "2ea429d071b2f56bb4438d68cce5b78e4000be96aee9020433f7cf18a9b91a53",
    "modely-2025-base": "97ac1333bb0e5bfadd43f260e08f3144a81585d97bae485d3d3e0a5277c72afd",
    "modely-2025-premium": "c883aa5eb6337897f41c7ee8f2a4112a2e3dbd03093383a6b9bfa176346018bb",
    "modely-2025-performance": "268e8163e1b2696b8bcd5dd56f248b4a0cd53b34e9392c96a137a3df2acfd00c",
    "modely-l": "1652d0388828832f20e1b83b4d7664150249c015411f41c90b8ad56ba5ee650e",
    "models-2021": "ffe90ca0d0339b45cdcbf31e7c7f8275b79926208a34f255af7aa279725861b6",
    "models-2025-plaid": "c0e371279b6c4b017066edbc0d52c9641296aeab217a9094fa3fd3a2c0ea66e0",
    "modelx-2021": "09e25517901229aa68a88b31d2cb5c18f0c48a717258b906170703a6d215bfbb",
}

MESH_REV = "c625ae67988e70226bfdc07feab5882939c95f01"
MESH_SHA256 = {
    "cybertruck": "78dc16cf0ebd3eb16d21cdec0ad2f670d7aca12ecfd6f8bea4a0a6982ec866aa",
    "model3": "96b2b73eb6caf4935f229dad61f866c22227d4a3bb38a71ceae399f70255c625",
    "model3-2024-base": "98a1b9979068b041e37d7317b5e14a213c6d6e4ec310c7dbb56315bd5ac24932",
    "model3-2024-performance": "12afb5bc956d36270bc128fa85b8b09a74c6aa191cc80573a9502377309e1e48",
    "modely": "e917e1dea1204e657d2d8562b242cf66d811781e50498723b8532162566b6deb",
    "modely-2025-base": "5ee5940c0682b758f056d33cacae6bee4cff7e86567e880ccbed5bf5257140f9",
    "modely-2025-premium": "2942cfed82f6ddf6e2540494bffa0b090ed743f08973a990f3a0a889986ea178",
    "modely-2025-performance": "8301a1521a65fb58558f8d5c6bf2236b13b69aaee36bf658d08c83d681552fa2",
    "modely-l": "1ec3935c67f0a9f0ea7016f5111cd9fa71b96e557b90b4b42df5edc412342f26",
    "models-2021": "e5132d85fd9e91aa6f5f72b6b81fd12c940492c4b83bd73765dd2b4f1a816844",
    "models-2025-plaid": "044a10398ecde52b6cb9b6d1d6bea9ca327f05fda2b4993809e81f21f7ef87ab",
    "modelx-2021": "c5c2ef98094194520a41b4bccaf4403d4c437d4cb799382f4c49b4c31c070415",
}


def identify_template(alpha: np.ndarray, path: Path, model: str | None) -> str | None:
    digest = hashlib.sha256(alpha.tobytes()).hexdigest()
    matched = next((slug for slug, known in MASK_SHA256.items() if digest == known), None)
    hints = [model, path.parent.name, path.stem]
    for name in hints:
        hint = (name or "").lower().replace("_", "-")
        if matched and hint in MODELS and hint != matched:
            raise SystemExit(
                f"template mask matches {matched}, not {hint}. Check the trim and template path."
            )
    return matched


def mesh_urls(slug: str) -> tuple[str, ...]:
    if slug not in MESH_SHA256:
        raise ValueError("unknown preview vehicle")
    repo = "bowiehole/wrap-factory"
    file = f"docs/models/{slug}.glb"
    primary = f"https://raw.githubusercontent.com/{repo}/{MESH_REV}/{file}"
    cdn = f"https://cdn.jsdelivr.net/gh/{repo}@{MESH_REV}/{file}"
    contents = f"https://api.github.com/repos/{repo}/contents/{file}?ref={MESH_REV}"
    # The 24.1 MB Performance GLB exceeds the CDN's per-file allowance.
    if slug == "modely-2025-performance":
        return primary, contents
    return primary, cdn, contents


def verify_mesh(slug: str, data: bytes) -> bytes:
    if hashlib.sha256(data).hexdigest() != MESH_SHA256[slug]:
        raise SystemExit(f"integrity check failed for {slug}.glb. Check the model and revision.")
    return data


def download_mesh(slug: str) -> bytes:
    """Only request the selected public GLB. No image data leaves this device."""
    failures = []
    for url in mesh_urls(slug):
        try:
            request = urllib.request.Request(url)
            if request.host == "api.github.com":
                request.add_header("Accept", "application/vnd.github.raw+json")
            with urllib.request.urlopen(request, timeout=45) as response:
                return verify_mesh(slug, response.read(25_000_000))
        except OSError as exc:
            failures.append(str(exc))
    raise SystemExit(f"could not load {slug}.glb ({', '.join(failures)}). Retry or supply --mesh.")
