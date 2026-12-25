"""Stage SDXS tokenizer files, model terms and ONNX Runtime WebGPU without the model weights."""

from pathlib import Path

if __package__:
    from .cutout_build import ORT, ORT_VERSION, fetch_verified
else:
    from cutout_build import ORT, ORT_VERSION, fetch_verified

MODEL = "https://huggingface.co/skillsafeai/sdxs-512-dreamshaper-onnx-webgpu"
REVISION = "b23bf8f4f809a0beb6d095bf52b5854e0b66caef"
TOKENIZER = f"{MODEL}/resolve/{REVISION}/tokenizer"

# The pinned 1.31.1 WebGPU ESM bundle imports the Asyncify loader. Check the
# literal loader name in the new bundle before updating the shared ORT pin.
FILES = {
    "ort/ort.webgpu.min.mjs": (
        f"{ORT}/ort.webgpu.min.mjs",
        70_742,
        "329cd956772397a1aedd668e911195d39afefb182f6fc14aafa4f08ac8d8f379",
    ),
    "ort/ort-wasm-simd-threaded.asyncify.mjs": (
        f"{ORT}/ort-wasm-simd-threaded.asyncify.mjs",
        53_457,
        "59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302",
    ),
    "ort/ort-wasm-simd-threaded.asyncify.wasm": (
        f"{ORT}/ort-wasm-simd-threaded.asyncify.wasm",
        28_747_738,
        "ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec",
    ),
    "sdxs/vocab.json": (
        f"{TOKENIZER}/vocab.json",
        1_059_962,
        "e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349",
    ),
    "sdxs/merges.txt": (
        f"{TOKENIZER}/merges.txt",
        524_619,
        "9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a",
    ),
    "sdxs/SDXS-LICENSE.txt": (
        "https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/resolve/"
        "462165984030d82259a11f4367a4eed129e94a7b/LICENSE.md",
        14_109,
        "19b6998b569b53ac1fc2158a8a3202c8699a9a4605b47075715d9c96be7fb6d0",
    ),
    "sdxs/DreamShaper-LICENSE.txt": (
        "https://huggingface.co/spaces/CompVis/stable-diffusion-license/resolve/"
        "14d42d09bffd871b1666a084fc954a50cff72ac0/license.txt",
        14_385,
        "be351ebe7ac01bcdbb018639aadcfd38f136b7dc3f2a3d4d3a24db51d1b210ef",
    ),
    "sdxs/TAESD-LICENSE.txt": (
        "https://raw.githubusercontent.com/madebyollin/taesd/fdbae2df989db95761f482efb8977e1182fb68d2/LICENSE",
        1_073,
        "261497cf8e9ed613ed1fa5ddf48af32cdf50545b2ccd9edd7eacc91fb9255d6e",
    ),
    "sdxs/CLIP-LICENSE.txt": (
        "https://cdn.jsdelivr.net/gh/openai/CLIP@d05afc436d78f1c48dc0dbf8e5980a9d471f35f6/LICENSE",
        1_064,
        "987e63b32f6c89ff5160e429458a872ff048e6860b590a3912e938f9da8f14db",
    ),
}

NOTICE = f"""Wrap Studio local image generation

The use restrictions in paragraph 5 and Attachment A of both model licenses
apply to this feature. Read SDXS-LICENSE.txt and DreamShaper-LICENSE.txt
before using the model or its outputs.

SDXS-512-DreamShaper by Yuda Song, Zehao Sun and Xuanwu Yin.
CreativeML Open RAIL++-M. See SDXS-LICENSE.txt.
https://huggingface.co/IDKiro/sdxs-512-dreamshaper/tree/76f720262bb051da75666b22c902a78c8e16c763

DreamShaper 8 by Lykon. CreativeML Open RAIL-M. See DreamShaper-LICENSE.txt.
https://huggingface.co/Lykon/dreamshaper-8

FP16 ONNX conversion by skillsafeai. Wrap Studio serves the unmodified
tokenizer files and loads the ONNX weights directly from Hugging Face.
{MODEL}/tree/{REVISION}

CLIP by OpenAI. MIT license. See CLIP-LICENSE.txt.
https://github.com/openai/CLIP

TAESD decoder by Ollin Boer Bohan. MIT license. See TAESD-LICENSE.txt.
https://github.com/madebyollin/taesd

ONNX Runtime Web {ORT_VERSION} by Microsoft Corporation. MIT license.
See ../ort/LICENSE.txt and ../ort/ThirdPartyNotices.txt.
https://github.com/microsoft/onnxruntime/releases/tag/v{ORT_VERSION}
"""


def vendor_freeform(stage: Path) -> None:
    """Add WebGPU files alongside the existing WASM runtime and its notices."""
    vendor = stage / "vendor"
    for name, args in FILES.items():
        target = vendor / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(fetch_verified(*args))
    (vendor / "sdxs" / "NOTICE.txt").write_text(NOTICE, encoding="utf-8")
