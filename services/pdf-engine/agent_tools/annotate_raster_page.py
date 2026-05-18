import math
import numpy as np
import fitz
from doc_store import get_doc, evict_doc


def _quad_angle_deg(quad) -> float:
    """Return the angle (degrees) of text orientation from a 4-point quad (TL,TR,BR,BL)."""
    dx = quad[1][0] - quad[0][0]
    dy = quad[1][1] - quad[0][1]
    return math.degrees(math.atan2(dy, dx))


def _direction(angle_deg: float) -> str:
    """'V' if text runs roughly vertically (rotated ~90°), else 'H'."""
    a = abs(angle_deg) % 180
    return "V" if 45 <= a <= 135 else "H"

def _require(name):
    import importlib
    try:
        return importlib.import_module(name)
    except ImportError:
        raise RuntimeError(
            f"Missing dependency '{name}'. "
            "Install with: pip install paddleocr paddlepaddle opencv-python-headless scikit-image"
        )

_ANNOTATION_COLOR  = (0.0, 0.6, 0.2)
_LINE_WIDTH        = 2.0
_LABEL_FONT_SIZE   = 7
_PROXIMITY_PT      = 250   # text label can sit some distance from the actual beam
_MIN_MATCH_LEN_PT  = 100   # ignore short fragments (hatching, brackets) when matching

_PT_TO_M = (1 / 72) * 0.0254

_ocr_instance = None

def _get_ocr():
    global _ocr_instance
    if _ocr_instance is None:
        PaddleOCR = _require("paddleocr").PaddleOCR
        import logging
        logging.getLogger("ppocr").setLevel(logging.ERROR)
        _ocr_instance = PaddleOCR(use_angle_cls=True, lang="en")
    return _ocr_instance


def annotate_raster_page(
    pdf_path: str,
    page_num: int,
    marks: list[str],        # mark names from vision_scan_marks (e.g. ["MB-1", "MB-2"])
    scale_ratio: float | None,
    y_min_pt: float | None = None,   # exclude OCR hits above this y (pt from top)
    y_max_pt: float | None = None,   # exclude OCR hits below this y (pt from top) — use to cut legend rows
    x_min_pt: float | None = None,
    x_max_pt: float | None = None,
) -> dict:
    """
    Raster annotation pipeline:
      1. Rasterize page at 300 DPI
      2. PaddleOCR  → find precise pixel positions of the supplied mark names
      3. HoughLinesP → detect all lines in the image
      4. Match each mark position to its nearest line
      5. Annotate the PDF
    """
    if not marks:
        return {"annotated_count": 0, "total_length_m": 0.0, "marks": []}

    mark_set = {m.strip().upper() for m in marks}

    doc  = get_doc(pdf_path)
    page = doc[page_num]

    # ── 1. Rasterize at 300 DPI ──────────────────────────────────────────────
    dpi    = 300
    factor = dpi / 72.0
    mat    = fitz.Matrix(factor, factor)
    pix    = page.get_pixmap(matrix=mat, alpha=False, colorspace=fitz.csRGB)
    img_w, img_h = pix.width, pix.height

    def px_to_pt(px, py):
        return px / factor, py / factor

    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(img_h, img_w, 3)

    # ── 2. PaddleOCR — locate each mark precisely ────────────────────────────
    cv2 = _require("cv2")
    ocr    = _get_ocr()
    result = ocr.ocr(img) or [[]]

    mark_candidates = []
    first = result[0] if result else None

    if isinstance(first, dict):
        # PaddleOCR v3: list of dicts with rec_texts / dt_polys
        texts      = first.get("rec_texts") or []
        polys      = first.get("dt_polys") or []
        cls_labels = first.get("cls_labels") or []
        for i, (text, quad) in enumerate(zip(texts, polys)):
            clean = text.strip()
            if clean.upper() in mark_set:
                xs = [p[0] for p in quad]
                ys = [p[1] for p in quad]
                cx_pt, cy_pt = px_to_pt(sum(xs) / 4, sum(ys) / 4)
                ang = _quad_angle_deg(quad)
                cls = cls_labels[i] if i < len(cls_labels) else 0
                mark_candidates.append({
                    "mark": clean, "cx": cx_pt, "cy": cy_pt,
                    "angle_deg": round(ang, 1), "direction": _direction(ang),
                    "cls_label": cls,
                })
    else:
        # PaddleOCR v2: [[[quad, (text, conf)], ...]]
        for line in first or []:
            quad, (text, _conf) = line
            clean = text.strip()
            if clean.upper() in mark_set:
                xs = [p[0] for p in quad]
                ys = [p[1] for p in quad]
                cx_pt, cy_pt = px_to_pt(sum(xs) / 4, sum(ys) / 4)
                ang = _quad_angle_deg(quad)
                mark_candidates.append({
                    "mark": clean, "cx": cx_pt, "cy": cy_pt,
                    "angle_deg": round(ang, 1), "direction": _direction(ang),
                    "cls_label": 0,
                })

    if not mark_candidates:
        return {"annotated_count": 0, "total_length_m": 0.0, "marks": []}

    # ── 2b. Filter candidates to the drawing region (exclude legend/schedule rows) ──
    if y_min_pt is not None:
        mark_candidates = [m for m in mark_candidates if m["cy"] >= y_min_pt]
    if y_max_pt is not None:
        mark_candidates = [m for m in mark_candidates if m["cy"] <= y_max_pt]
    if x_min_pt is not None:
        mark_candidates = [m for m in mark_candidates if m["cx"] >= x_min_pt]
    if x_max_pt is not None:
        mark_candidates = [m for m in mark_candidates if m["cx"] <= x_max_pt]

    if not mark_candidates:
        return {"annotated_count": 0, "total_length_m": 0.0, "marks": []}

    # ── 3. HoughLinesP — detect drawn lines ──────────────────────────────────
    skeletonize = _require("skimage.morphology").skeletonize

    gray      = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    _, thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    skel      = skeletonize(thresh > 0).astype(np.uint8) * 255

    raw_lines = cv2.HoughLinesP(
        skel,
        rho=1, theta=np.pi / 180,
        threshold=50,
        minLineLength=int(30 * factor),
        maxLineGap=int(10 * factor),
    )

    pdf_lines = []
    if raw_lines is not None:
        for seg in raw_lines:
            x1, y1, x2, y2 = seg[0]
            ptx0, pty0 = px_to_pt(x1, y1)
            ptx1, pty1 = px_to_pt(x2, y2)
            length_pts = math.hypot(ptx1 - ptx0, pty1 - pty0)
            pdf_lines.append({
                "x0": ptx0, "y0": pty0,
                "x1": ptx1, "y1": pty1,
                "mx": (ptx0 + ptx1) / 2,
                "my": (pty0 + pty1) / 2,
                "len": length_pts,
            })

    # ── 4. Match each mark to nearest long line ──────────────────────────────
    # Sort longest-first so proximity ties resolve in favour of structural members
    pdf_lines.sort(key=lambda l: l["len"], reverse=True)

    annotated_marks = []
    used_line_idx   = set()

    for mc in mark_candidates:
        cx, cy    = mc["cx"], mc["cy"]
        best_idx  = None
        best_dist = float("inf")

        for i, ln in enumerate(pdf_lines):
            if i in used_line_idx:
                continue
            if ln["len"] < _MIN_MATCH_LEN_PT:
                continue          # skip short fragments (hatching, brackets)
            dist = math.hypot(ln["mx"] - cx, ln["my"] - cy)
            if dist < best_dist and dist <= _PROXIMITY_PT:
                best_dist = dist
                best_idx  = i

        if best_idx is None:
            continue

        ln = pdf_lines[best_idx]
        used_line_idx.add(best_idx)
        length_m = round(ln["len"] * _PT_TO_M / scale_ratio, 3) if scale_ratio else None

        annotated_marks.append({
            "mark":         mc["mark"],
            "length_m":     length_m,
            "x0":           round(ln["x0"], 1),
            "y0":           round(ln["y0"], 1),
            "x1":           round(ln["x1"], 1),
            "y1":           round(ln["y1"], 1),
            "proximity_pt": round(best_dist, 1),
            "line_len_pt":  round(ln["len"], 1),
        })

    # ── 5. Draw annotations onto PDF ────────────────────────────────────────
    for m in annotated_marks:
        _draw_annotation(page, m, scale_ratio)

    doc.saveIncr()
    evict_doc(pdf_path)

    total_length_m = sum(
        m["length_m"] for m in annotated_marks if m["length_m"] is not None
    )
    return {
        "annotated_count": len(annotated_marks),
        "total_length_m":  round(total_length_m, 3),
        "marks":           annotated_marks,
    }


def _draw_annotation(page: fitz.Page, m: dict, scale_ratio):
    x0, y0, x1, y1 = m["x0"], m["y0"], m["x1"], m["y1"]

    shape = page.new_shape()
    shape.draw_line(fitz.Point(x0, y0), fitz.Point(x1, y1))
    shape.finish(color=_ANNOTATION_COLOR, width=_LINE_WIDTH)
    shape.commit()

    length_m = m.get("length_m")
    label = f"{m['mark']} - {length_m:.3f}m" if length_m is not None else m["mark"]

    mx = (x0 + x1) / 2
    my = (y0 + y1) / 2 - 8
    page.insert_text(
        fitz.Point(mx, my),
        label,
        fontsize=_LABEL_FONT_SIZE,
        color=_ANNOTATION_COLOR,
    )
