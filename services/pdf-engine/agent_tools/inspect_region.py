import base64
import math
import fitz
from doc_store import get_doc


def inspect_region(pdf_path: str, page_num: int, bbox_pts: list[float]) -> dict:
    doc   = get_doc(pdf_path)
    page  = doc[page_num]
    clip  = fitz.Rect(*bbox_pts).intersect(page.rect)

    if clip.is_empty:
        return {"cropped_png_b64": None, "text_blocks": [], "line_segments": []}

    # Rasterize at 300 DPI
    scale = 300 / 72
    mat   = fitz.Matrix(scale, scale)
    pix   = page.get_pixmap(matrix=mat, clip=clip, alpha=False, colorspace=fitz.csRGB)
    png_b64 = base64.b64encode(pix.tobytes("png")).decode()

    # Text blocks within bbox (with 10pt tolerance)
    tol = 10
    expanded = fitz.Rect(clip.x0 - tol, clip.y0 - tol, clip.x1 + tol, clip.y1 + tol)
    raw_blocks = page.get_text("rawdict", clip=expanded)["blocks"]
    text_blocks = []
    for b in raw_blocks:
        if b.get("type") != 0:
            continue
        for line in b.get("lines", []):
            for span in line.get("spans", []):
                r = fitz.Rect(span["bbox"])
                if clip.intersects(r):
                    text_blocks.append({
                        "text":      span["text"],
                        "x0":        r.x0, "y0": r.y0,
                        "x1":        r.x1, "y1": r.y1,
                        "font_size": span.get("size", 0),
                    })

    # Line segments within bbox
    MIN_SEG = 5.0
    line_segments = []
    for path in page.get_drawings():
        sw = path.get("width", 0) or 0
        for item in path.get("items", []):
            if item[0] != "l":
                continue
            p0, p1 = item[1], item[2]
            # Extract coordinates from Point objects
            p0_coords = (p0.x, p0.y)
            p1_coords = (p1.x, p1.y)
            if clip.contains(fitz.Point(p0_coords)) or clip.contains(fitz.Point(p1_coords)):
                length = math.hypot(p1_coords[0] - p0_coords[0], p1_coords[1] - p0_coords[1])
                if length >= MIN_SEG:
                    line_segments.append({
                        "x0": p0_coords[0], "y0": p0_coords[1],
                        "x1": p1_coords[0], "y1": p1_coords[1],
                        "stroke_width": sw,
                    })

    return {
        "cropped_png_b64": png_b64,
        "text_blocks":     text_blocks,
        "line_segments":   line_segments,
    }
