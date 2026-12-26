"""Stage the browser's offline inference dependencies, including the original licenses."""

from __future__ import annotations

import hashlib
import time
import urllib.request
from http.client import IncompleteRead
from pathlib import Path

# The npm bundles and WASM glue must come from exactly the same release.
ORT_VERSION = "1.31.1"
ORT = f"https://cdn.jsdelivr.net/npm/onnxruntime-web@{ORT_VERSION}/dist"
ORT_COMMIT = "6af1a932e2286d5c58166085d24c68783033edee"
MODEL = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx"

# Relative destination, source URL, exact size and SHA-256 of the unmodified file.
ASSETS = (
    (
        "ort/ort.wasm.min.mjs",
        f"{ORT}/ort.wasm.min.mjs",
        53_725,
        "c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234",
    ),
    (
        "ort/ort-wasm-simd-threaded.mjs",
        f"{ORT}/ort-wasm-simd-threaded.mjs",
        24_738,
        "30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3",
    ),
    (
        "ort/ort-wasm-simd-threaded.wasm",
        f"{ORT}/ort-wasm-simd-threaded.wasm",
        14_848_852,
        "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d",
    ),
    (
        "ort/LICENSE.txt",
        f"https://raw.githubusercontent.com/microsoft/onnxruntime/{ORT_COMMIT}/LICENSE",
        1_073,
        "2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c",
    ),
    (
        "ort/ThirdPartyNotices.txt",
        f"https://cdn.jsdelivr.net/gh/microsoft/onnxruntime@{ORT_COMMIT}/ThirdPartyNotices.txt",
        338_088,
        "143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3",
    ),
    (
        "u2netp.onnx",
        MODEL,
        4_574_861,
        "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8",
    ),
    (
        "U2Net-LICENSE.txt",
        "https://cdn.jsdelivr.net/gh/xuebinqin/U-2-Net@ac7e1c817ecab7c7dff5ce6b1abba61cd213ff29/LICENSE",
        11_357,
        "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4",
    ),
    (
        "rembg-LICENSE.txt",
        "https://raw.githubusercontent.com/danielgatis/rembg/18c4a9055bb4de3b13cf233a1cc11970ebefe2c5/LICENSE.txt",
        1_069,
        "90a3215072968fd304669c5389f04f1274a587abdd0507d99dead0f5511f8999",
    ),
)

NOTICES = f"""Wrap Studio background removal

U²-Net (u2netp) by Xuebin Qin, Zichen Zhang, Chenyang Huang, Masood Dehghan,
Osmar R. Zaiane and Martin Jagersand. Pattern Recognition 106 (2020), 107404.
https://github.com/xuebinqin/U-2-Net
Apache License 2.0 (U2Net-LICENSE.txt).

Unmodified ONNX export distributed by Daniel Gatis and the rembg project.
{MODEL}
The rembg project uses the MIT license (rembg-LICENSE.txt).

ONNX Runtime Web {ORT_VERSION}, Microsoft Corporation.
https://github.com/microsoft/onnxruntime/releases/tag/v{ORT_VERSION}
MIT license (ort/LICENSE.txt). See also ort/ThirdPartyNotices.txt.
"""


def fetch_verified(url: str, size: int, sha256: str) -> bytes:
    """Read at most one byte beyond the declared length and fail closed on drift."""
    # Raw may return a 503 at peak load. The mirror uses the same immutable
    # commit and still has to pass the exact size and SHA-256 checks below.
    mirror = url
    if url.startswith("https://raw.githubusercontent.com/"):
        owner, repo, commit, path = url.split("/", 6)[3:]
        mirror = f"https://cdn.jsdelivr.net/gh/{owner}/{repo}@{commit}/{path}"
    for attempt, source in enumerate((url, mirror, url)):
        try:
            with urllib.request.urlopen(source, timeout=45) as response:
                data = response.read(size + 1)
            break
        except (OSError, IncompleteRead) as exc:
            if attempt == 2:
                raise SystemExit(f"Could not download {url}: {exc}") from exc
            time.sleep(2**attempt)
    if len(data) != size or hashlib.sha256(data).hexdigest() != sha256:
        raise SystemExit(f"Integrity check failed for {url}")
    return data


def vendor_cutout(stage: Path) -> None:
    vendor = stage / "vendor"
    (vendor / "ort").mkdir(parents=True, exist_ok=True)
    for name, url, size, digest in ASSETS:
        (vendor / name).write_bytes(fetch_verified(url, size, digest))
    (vendor / "CUTOUT-NOTICES.txt").write_text(NOTICES, encoding="utf-8")
