"""
Tests for /pts-to-realworld endpoint.

Formula:  length_m = length_pts * (1/72) * 0.0254 * (1/scale_ratio)

At scale 1:100 (scale_ratio=0.01):
  1 PDF pt = (1/72) inch = (1/72)*0.0254 m = 0.000352778 m paper
  real = paper / scale_ratio = 0.000352778 / 0.01 = 0.03528 m per pt

At 72 pts/inch:
  72 pts at 1:100 → 1 inch paper → 100 inches real = 2.54 m
"""
import os
import sys
import math
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


# ---------------------------------------------------------------------------
# test_unknown_scale_returns_null_lengths
# ---------------------------------------------------------------------------

def test_unknown_scale_returns_null_lengths(client):
    """scale_ratio=None → scale_unknown=True, lengths are None."""
    resp = client.post(
        "/pts-to-realworld",
        json={"length_pts": 360.0, "scale_ratio": None},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["scale_unknown"] is True
    assert data["length_m"] is None
    assert data["length_mm"] is None


# ---------------------------------------------------------------------------
# test_metric_scale_1_100
# ---------------------------------------------------------------------------

def test_metric_scale_1_100(client):
    """
    360 pts at 1:100.
    360 pts * (1/72 in/pt) * 0.0254 m/in / 0.01 = 1.27 m exactly.
    """
    resp = client.post(
        "/pts-to-realworld",
        json={"length_pts": 360.0, "scale_ratio": 0.01},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["scale_unknown"] is False
    assert math.isclose(data["length_m"], 1.27, rel_tol=1e-3)
    assert data["length_mm"] == 1270


# ---------------------------------------------------------------------------
# test_metric_scale_1_50
# ---------------------------------------------------------------------------

def test_metric_scale_1_50(client):
    """
    360 pts at 1:50 → half the real-world length of 1:100.
    360 * (1/72) * 0.0254 / 0.02 = 0.635 m
    """
    resp = client.post(
        "/pts-to-realworld",
        json={"length_pts": 360.0, "scale_ratio": 0.02},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert math.isclose(data["length_m"], 0.635, rel_tol=1e-3)
    assert data["length_mm"] == 635


# ---------------------------------------------------------------------------
# test_imperial_scale
# ---------------------------------------------------------------------------

def test_imperial_scale(client):
    """
    1/4" = 1'-0" → scale_ratio ≈ 0.020833.
    72 pts at 1/4"=1'-0":
      72 pts = 1 inch paper = (1 / 0.25) feet real = 4 feet = 1.2192 m
    """
    scale_ratio = 0.25 / 12  # ≈ 0.020833
    length_pts = 72.0
    expected_m = length_pts * (1 / 72) * 0.0254 * (1 / scale_ratio)

    resp = client.post(
        "/pts-to-realworld",
        json={"length_pts": length_pts, "scale_ratio": scale_ratio},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert math.isclose(data["length_m"], expected_m, rel_tol=1e-3)


# ---------------------------------------------------------------------------
# test_zero_length
# ---------------------------------------------------------------------------

def test_zero_length(client):
    """Zero length → 0 m and 0 mm regardless of scale."""
    resp = client.post(
        "/pts-to-realworld",
        json={"length_pts": 0.0, "scale_ratio": 0.01},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["length_m"] == 0.0
    assert data["length_mm"] == 0


# ---------------------------------------------------------------------------
# test_large_scale_1_1000
# ---------------------------------------------------------------------------

def test_large_scale_1_1000(client):
    """
    720 pts at 1:1000.
    720 * (1/72) * 0.0254 / 0.001 = 0.0254 * 10 / 0.001 = 254 m
    Sanity check: 720 pts = 10 inches paper, at 1:1000 = 10000 inches real = 254 m.
    """
    resp = client.post(
        "/pts-to-realworld",
        json={"length_pts": 720.0, "scale_ratio": 0.001},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert math.isclose(data["length_m"], 254.0, rel_tol=1e-3)
    assert data["length_mm"] == 254000
