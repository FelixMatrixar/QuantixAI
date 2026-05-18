"""
Generate synthetic PDF fixtures for the pdf-engine test suite.

Run this script once before running tests:
    python tests/generate_fixtures.py

All fixtures are written to tests/fixtures/.
"""

import os
import sys

# Ensure service root is on path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import fitz

FIXTURES_DIR = os.path.join(os.path.dirname(__file__), "fixtures")


def ensure_fixtures_dir():
    os.makedirs(FIXTURES_DIR, exist_ok=True)


def path(name: str) -> str:
    return os.path.join(FIXTURES_DIR, name)


# ---------------------------------------------------------------------------
# clean_cad.pdf
# ---------------------------------------------------------------------------
def make_clean_cad():
    """
    3-page A1 (2384×1684 pt) PDF.
    Page 0:
      - Horizontal line from (100, 330) to (460, 330) — 360 pt span
      - Scale text "1:100" in bottom-right quadrant
      - Text "SB1" near beam midpoint
    """
    doc = fitz.open()
    A1 = fitz.paper_rect("a1")  # ~(0,0,2384,1684)

    for i in range(3):
        page = doc.new_page(width=A1.width, height=A1.height)

    page = doc[0]
    pw, ph = page.rect.width, page.rect.height

    # Draw beam line
    shape = page.new_shape()
    shape.draw_line(fitz.Point(100, 330), fitz.Point(460, 330))
    shape.finish(color=(0, 0, 0), width=1.0)
    shape.commit()

    # Scale text in bottom-right quadrant
    scale_x = pw * 0.75
    scale_y = ph * 0.80
    page.insert_text(fitz.Point(scale_x, scale_y), "Scale 1:100", fontsize=10)

    # Label near beam midpoint
    mid_x = (100 + 460) / 2
    page.insert_text(fitz.Point(mid_x - 5, 320), "SB1", fontsize=8)

    doc.save(path("clean_cad.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# schedule_page.pdf
# ---------------------------------------------------------------------------
def make_schedule_page():
    """1-page A3 with a simple steel schedule table."""
    doc = fitz.open()
    A3 = fitz.paper_rect("a3")
    page = doc.new_page(width=A3.width, height=A3.height)

    headers = ["Mark", "Profile", "Length", "Qty"]
    row = ["SB1", "UB 203x133x25", "5000mm", "4"]

    col_x = [50, 150, 320, 450]
    header_y = 100
    row_y = 120

    for i, h in enumerate(headers):
        page.insert_text(fitz.Point(col_x[i], header_y), h, fontsize=10)
    for i, v in enumerate(row):
        page.insert_text(fitz.Point(col_x[i], row_y), v, fontsize=10)

    doc.save(path("schedule_page.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# raster_scan.pdf
# ---------------------------------------------------------------------------
def make_raster_scan():
    """1 page with an embedded JPEG raster image, NO vector drawings."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)

    # Create a tiny white JPEG in memory using raw bytes
    # Minimal valid JPEG (1x1 white pixel)
    jpeg_bytes = bytes([
        0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01,
        0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xDB, 0x00, 0x43,
        0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09,
        0x09, 0x08, 0x0A, 0x0C, 0x14, 0x0D, 0x0C, 0x0B, 0x0B, 0x0C, 0x19, 0x12,
        0x13, 0x0F, 0x14, 0x1D, 0x1A, 0x1F, 0x1E, 0x1D, 0x1A, 0x1C, 0x1C, 0x20,
        0x24, 0x2E, 0x27, 0x20, 0x22, 0x2C, 0x23, 0x1C, 0x1C, 0x28, 0x37, 0x29,
        0x2C, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1F, 0x27, 0x39, 0x3D, 0x38, 0x32,
        0x3C, 0x2E, 0x33, 0x34, 0x32, 0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x01,
        0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xFF, 0xC4, 0x00, 0x1F, 0x00, 0x00,
        0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
        0x09, 0x0A, 0x0B, 0xFF, 0xC4, 0x00, 0xB5, 0x10, 0x00, 0x02, 0x01, 0x03,
        0x03, 0x02, 0x04, 0x03, 0x05, 0x05, 0x04, 0x04, 0x00, 0x00, 0x01, 0x7D,
        0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06,
        0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xA1, 0x08,
        0x23, 0x42, 0xB1, 0xC1, 0x15, 0x52, 0xD1, 0xF0, 0x24, 0x33, 0x62, 0x72,
        0x82, 0x09, 0x0A, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x25, 0x26, 0x27, 0x28,
        0x29, 0x2A, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3A, 0x43, 0x44, 0x45,
        0x46, 0x47, 0x48, 0x49, 0x4A, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
        0x5A, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6A, 0x73, 0x74, 0x75,
        0x76, 0x77, 0x78, 0x79, 0x7A, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
        0x8A, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9A, 0xA2, 0xA3,
        0xA4, 0xA5, 0xA6, 0xA7, 0xA8, 0xA9, 0xAA, 0xB2, 0xB3, 0xB4, 0xB5, 0xB6,
        0xB7, 0xB8, 0xB9, 0xBA, 0xC2, 0xC3, 0xC4, 0xC5, 0xC6, 0xC7, 0xC8, 0xC9,
        0xCA, 0xD2, 0xD3, 0xD4, 0xD5, 0xD6, 0xD7, 0xD8, 0xD9, 0xDA, 0xE1, 0xE2,
        0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0xEA, 0xF1, 0xF2, 0xF3, 0xF4,
        0xF5, 0xF6, 0xF7, 0xF8, 0xF9, 0xFA, 0xFF, 0xDA, 0x00, 0x08, 0x01, 0x01,
        0x00, 0x00, 0x3F, 0x00, 0xFB, 0xD2, 0x8A, 0x28, 0x03, 0xFF, 0xD9,
    ])

    # Insert the JPEG as an image
    rect = fitz.Rect(50, 50, 545, 792)
    page.insert_image(rect, stream=jpeg_bytes)

    doc.save(path("raster_scan.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# polyline_beam.pdf
# ---------------------------------------------------------------------------
def make_polyline_beam():
    """Beam from x=50 to x=550 at y=80, drawn as 6 connected segments of ~83pt each."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)

    # 6 segments: 50→133.3→216.6→300→383.3→466.6→550
    xs = [50 + i * (500 / 6) for i in range(7)]
    y = 80

    shape = page.new_shape()
    for i in range(len(xs) - 1):
        shape.draw_line(fitz.Point(xs[i], y), fitz.Point(xs[i + 1], y))
    shape.finish(color=(0, 0, 0), width=1.0)
    shape.commit()

    doc.save(path("polyline_beam.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# column_with_border.pdf
# ---------------------------------------------------------------------------
def make_column_with_border():
    """A thick border rectangle + a long thin centreline inside it."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)

    shape = page.new_shape()
    # Thick border rectangle
    shape.draw_rect(fitz.Rect(50, 50, 150, 500))
    shape.finish(color=(0, 0, 0), width=4.0)
    shape.commit()

    shape = page.new_shape()
    # Thin centreline: vertical line from top to bottom centre
    shape.draw_line(fitz.Point(100, 55), fitz.Point(100, 495))
    shape.finish(color=(0, 0, 0), width=0.5)
    shape.commit()

    doc.save(path("column_with_border.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# hidden_member.pdf
# ---------------------------------------------------------------------------
def make_hidden_member():
    """A dashed line from x=100 to x=400 at y=200."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)

    shape = page.new_shape()
    shape.draw_line(fitz.Point(100, 200), fitz.Point(400, 200))
    shape.finish(color=(0, 0, 0), width=1.0, dashes="[6 4] 0")
    shape.commit()

    doc.save(path("hidden_member.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# no_scale_text.pdf
# ---------------------------------------------------------------------------
def make_no_scale_text():
    """1 page with no scale text anywhere."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text(fitz.Point(50, 100), "This drawing has no scale information.", fontsize=10)
    doc.save(path("no_scale_text.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# job_ref_in_text.pdf
# ---------------------------------------------------------------------------
def make_job_ref_in_text():
    """1 page with text "01:2024" in title block but no valid scale."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    pw, ph = page.rect.width, page.rect.height

    # Put "01:2024" in the bottom-right quadrant (title block area)
    page.insert_text(
        fitz.Point(pw * 0.75, ph * 0.80),
        "Job Ref: 01:2024",
        fontsize=10,
    )

    doc.save(path("job_ref_in_text.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# imperial.pdf
# ---------------------------------------------------------------------------
def make_imperial():
    """1 page with imperial scale text '1/4\" = 1'-0\"' in bottom-right quadrant."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    pw, ph = page.rect.width, page.rect.height

    # Use straight quotes to match the IMPERIAL_PATTERN regex
    page.insert_text(
        fitz.Point(pw * 0.75, ph * 0.80),
        '1/4" = 1\'-0"',
        fontsize=10,
    )

    doc.save(path("imperial.pdf"))
    doc.close()


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    ensure_fixtures_dir()
    make_clean_cad()
    print("  created clean_cad.pdf")
    make_schedule_page()
    print("  created schedule_page.pdf")
    make_raster_scan()
    print("  created raster_scan.pdf")
    make_polyline_beam()
    print("  created polyline_beam.pdf")
    make_column_with_border()
    print("  created column_with_border.pdf")
    make_hidden_member()
    print("  created hidden_member.pdf")
    make_no_scale_text()
    print("  created no_scale_text.pdf")
    make_job_ref_in_text()
    print("  created job_ref_in_text.pdf")
    make_imperial()
    print("  created imperial.pdf")
    print("All fixtures generated in", FIXTURES_DIR)
