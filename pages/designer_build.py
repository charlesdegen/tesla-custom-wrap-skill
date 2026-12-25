"""Stage the prompt encoder with its vocabulary, license and immutable source links."""

import shutil
from pathlib import Path

if __package__:
    from .cutout_build import fetch_verified
else:
    from cutout_build import fetch_verified

MODEL = "https://huggingface.co/Xenova/all-MiniLM-L6-v2"
REVISION = "751bff37182d3f1213fa05d7196b954e230abad9"
SOURCE = f"{MODEL}/resolve/{REVISION}"
FILES = {
    "model.onnx": (
        f"{SOURCE}/onnx/model_quantized.onnx",
        22_972_370,
        "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
    ),
    "vocab.txt": (
        f"{SOURCE}/vocab.txt",
        231_508,
        "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
    ),
    "LICENSE.txt": (
        "https://www.apache.org/licenses/LICENSE-2.0.txt",
        11_358,
        "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
    ),
}


def vendor_designer(stage: Path) -> None:
    """Bundle original MiniLM assets for same-origin inference in the browser."""
    shutil.copyfile(Path(__file__).with_name("designer.js"), stage / "designer.js")
    target = stage / "vendor" / "designer"
    target.mkdir(parents=True, exist_ok=True)
    for name, args in FILES.items():
        (target / name).write_bytes(fetch_verified(*args))
    (target / "NOTICE.txt").write_text(
        "all-MiniLM-L6-v2 by the Sentence Transformers team\n"
        "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2\n"
        f"Quantized ONNX conversion and tokenizer vocabulary by Xenova\n{MODEL}/tree/{REVISION}\n"
        "Licensed under Apache License 2.0. See LICENSE.txt.\n"
        "Weights and vocabulary distributed unchanged. model_quantized.onnx is served as model.onnx.\n",
        encoding="utf-8",
    )
