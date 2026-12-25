from __future__ import annotations

import numpy as np
import pytest
from tesla_wrap.effects import FINISHES, apply_finish, carbon, iridescent, metallic, satin


def _img():
    rng = np.random.default_rng(2)
    return rng.integers(20, 200, size=(32, 48, 3)).astype(np.float32)


def test_finish_shape_range_determinism():
    base = _img()
    for fn in (metallic, iridescent, carbon, satin):
        a = fn(base, 0.6)
        b = fn(base, 0.6)
        assert a.shape == base.shape
        assert a.min() >= 0 and a.max() <= 255
        assert np.allclose(a, b)


def test_strength_zero_and_none():
    base = _img()
    assert np.allclose(apply_finish(base, "none"), base)
    assert np.allclose(metallic(base, 0.0), base)
    assert "chameleon" in FINISHES


def test_invalid_args():
    base = _img()
    with pytest.raises(ValueError):
        metallic(base, 1.5)
    with pytest.raises(ValueError):
        apply_finish(base, "chrome")
