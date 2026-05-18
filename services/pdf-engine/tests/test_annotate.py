"""
Tests for the /annotate endpoint.

Helper functions read back the annotated PDF to verify label placement.
"""
import os
import sys
import math
import shutil
import tempfile
import pytest
import fitz

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")


def fix(name: str) -> str:
    return os.path.join(FIXTURES, name)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_writable_copy(src: str, tmp_dir: str) -> str:
    """Copy a fixture PDF to a writable temp location."""
    dest = os.path.join(tmp_dir, os.path.basename(src))
    shutil.copy2(src, dest)
    return dest


def annotate(client, pdf_path, page_num, x0, y0, x1, y1, label, is_hidden=False) -> dict:
    resp = client.post(
        "/annotate",
        json={
            "pdf_path": pdf_path,
            "page_num": page_num,
            "x0": x0, "y0": y0,
            "x1": x1, "y1": y1,
            "label_text": label,
            "is_hidden": is_hidden,
        },
    )
    assert resp.status_code == 200
    return resp.json()


def get_page_text(pdf_path: str, page_num: int) -> str:
    doc = fitz.open(pdf_path)
    text = doc[page_num].get_text()
    doc.close()
    return text


def get_last_text_pos(pdf_path: str, page_num: int) -> tuple[float, float]:
    """Return (x, y) of the last inserted text block."""
    doc = fitz.open(pdf_path)
    blocks = doc[page_num].get_text("blocks")
    doc.close()
    if not blocks:
        return (0.0, 0.0)
    # Last block (most recently added)
    b = blocks[-1]
    return (b[0], b[1])  # x0, y0 of block


def get_page_width(pdf_path: str, page_num: int) -> float:
    doc = fitz.open(pdf_path)
    w = doc[page_num].rect.width
    doc.close()
    return w


def get_last_drawing(pdf_path: str, page_num: int) -> dict | None:
    """Return info about the last drawing path on the page."""
    doc = fitz.open(pdf_path)
    drawings = doc[page_num].get_drawings()
    doc.close()
    if not drawings:
        return None
    return drawings[-1]


# ---------------------------------------------------------------------------
# test_label_appears_in_text
# ---------------------------------------------------------------------------

def test_label_appears_in_text(client):
    """After annotating, the label text is present when reading back the PDF."""
    with tempfile.TemporaryDirectory() as tmp:
        pdf = _make_writable_copy(fix("clean_cad.pdf"), tmp)
        result = annotate(client, pdf, 0, 100, 330, 460, 330, "SB1-TEST")
        assert result["label_text"] == "SB1-TEST"

        text = get_page_text(pdf, 0)
        assert "SB1-TEST" in text


# ---------------------------------------------------------------------------
# test_horizontal_label_above_line
# ---------------------------------------------------------------------------

def test_horizontal_label_above_line(client):
    """
    Horizontal member (same y): label should be above the line.
    In PDF coords y increases downward, so label y < line y.
    """
    with tempfile.TemporaryDirectory() as tmp:
        pdf = _make_writable_copy(fix("clean_cad.pdf"), tmp)
        line_y = 330.0
        annotate(client, pdf, 0, 100, line_y, 460, line_y, "HORIZ")

        # Read back the PDF and check label position
        doc = fitz.open(pdf)
        blocks = doc[0].get_text("blocks")
        doc.close()

        label_blocks = [b for b in blocks if "HORIZ" in b[4]]
        assert label_blocks, "Label 'HORIZ' not found in text blocks"
        label_y1 = label_blocks[-1][3]  # bottom edge of label block
        # Label bottom edge should be above (less than) line_y
        assert label_y1 <= line_y + 2  # +2 tolerance


# ---------------------------------------------------------------------------
# test_vertical_label_right_of_line
# ---------------------------------------------------------------------------

def test_vertical_label_right_of_line(client):
    """
    Vertical member: label placed to the right of the line.
    x of label > max(x0, x1) of the line.
    """
    with tempfile.TemporaryDirectory() as tmp:
        pdf = _make_writable_copy(fix("clean_cad.pdf"), tmp)
        line_x = 300.0
        # Draw a vertical line first
        doc = fitz.open(pdf)
        shape = doc[0].new_shape()
        shape.draw_line(fitz.Point(line_x, 100), fitz.Point(line_x, 500))
        shape.finish(color=(0, 0, 0), width=1)
        shape.commit()
        doc.saveIncr()
        doc.close()

        annotate(client, pdf, 0, line_x, 100, line_x, 500, "COL1")

        doc = fitz.open(pdf)
        blocks = doc[0].get_text("blocks")
        doc.close()

        label_blocks = [b for b in blocks if "COL1" in b[4]]
        assert label_blocks, "Label 'COL1' not found in text blocks"
        label_x0 = label_blocks[-1][0]
        assert label_x0 >= line_x + 2  # label to the right


# ---------------------------------------------------------------------------
# test_label_clamped_to_page_width
# ---------------------------------------------------------------------------

def test_label_clamped_to_page_width(client):
    """Label x must not overflow beyond page width."""
    with tempfile.TemporaryDirectory() as tmp:
        pdf = _make_writable_copy(fix("clean_cad.pdf"), tmp)
        pw = get_page_width(pdf, 0)

        # Beam near right edge
        annotate(client, pdf, 0, pw - 50, 400, pw - 10, 400, "EDGE_LABEL")

        doc = fitz.open(pdf)
        blocks = doc[0].get_text("blocks")
        doc.close()
        label_blocks = [b for b in blocks if "EDGE_LABEL" in b[4]]
        assert label_blocks
        label_x1 = label_blocks[-1][2]  # right edge of label block
        assert label_x1 <= pw + 5  # allow 5pt tolerance


# ---------------------------------------------------------------------------
# test_hidden_member_draws_dashed_line
# ---------------------------------------------------------------------------

def test_hidden_member_draws_dashed_line(client):
    """is_hidden=True should add a dashed drawing path over the member."""
    with tempfile.TemporaryDirectory() as tmp:
        pdf = _make_writable_copy(fix("clean_cad.pdf"), tmp)

        # Count drawings before
        doc = fitz.open(pdf)
        before_count = len(doc[0].get_drawings())
        doc.close()

        annotate(client, pdf, 0, 100, 330, 460, 330, "HIDDEN", is_hidden=True)

        # Count drawings after — should have increased
        doc = fitz.open(pdf)
        after_count = len(doc[0].get_drawings())
        doc.close()

        assert after_count > before_count


# ---------------------------------------------------------------------------
# test_output_path_returned
# ---------------------------------------------------------------------------

def test_output_path_returned(client):
    """The response must include output_path matching the input pdf_path."""
    with tempfile.TemporaryDirectory() as tmp:
        pdf = _make_writable_copy(fix("clean_cad.pdf"), tmp)
        result = annotate(client, pdf, 0, 100, 330, 460, 330, "PATH_CHECK")
        assert result["output_path"] == pdf
