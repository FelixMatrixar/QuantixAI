import math
import os
import re
import urllib.request
import json
import fitz
from doc_store import get_doc, evict_doc


def _query_steel_db_mass(designation: str) -> float | None:
    """Query the steel-db microservice for mass_per_m. Returns None if unknown or service unreachable."""
    base_url = os.environ.get("PYTHON_STEEL_DB_URL", "").rstrip("/")
    if not base_url:
        return None
    try:
        payload = json.dumps({"designation": designation}).encode()
        req = urllib.request.Request(
            f"{base_url}/lookup",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=3) as resp:
            data = json.loads(resp.read())
            if data.get("found"):
                return data.get("mass_per_m")
    except Exception:
        pass
    return None


def _parse_bom_item(label_text: str) -> dict:
    """
    Parse label_text into structured bom_item fields.

    Expected formats (pipe-separated):
      "SB1 | UB 203x133x25 | L: 5.00m"   → mark=SB1, designation=UB 203x133x25, length_m=5.0
      "UB 203x133x25 | L: 5.00m"          → mark=None, designation=UB 203x133x25, length_m=5.0
      "SB1 | UB 203x133x25"               → mark=SB1, designation=UB 203x133x25, length_m=0.0
    """
    parts = [p.strip() for p in label_text.split("|")]

    mark        = None
    designation = ""
    length_m    = 0.0

    # Detect length part: starts with "L:" or "L :"
    length_part = None
    non_length  = []
    for p in parts:
        m = re.match(r"[Ll]\s*:\s*([\d.]+)\s*m", p)
        if m:
            length_m    = float(m.group(1))
            length_part = p
        else:
            non_length.append(p)

    # Remaining parts: first that looks like a mark code (all caps + digits, short)
    # A mark code is typically like SB1, KB12, TRUSS-1A — short, alphanumeric + dash
    if len(non_length) == 2:
        # Assume [mark, designation] order
        candidate = non_length[0]
        if re.match(r"^[A-Z][A-Z0-9\-]{0,9}$", candidate):
            mark        = candidate
            designation = non_length[1]
        else:
            designation = non_length[0]
    elif len(non_length) == 1:
        designation = non_length[0]
    elif len(non_length) >= 3:
        # Best effort: first short caps = mark, rest joined = designation
        candidate = non_length[0]
        if re.match(r"^[A-Z][A-Z0-9\-]{0,9}$", candidate):
            mark        = candidate
            designation = " | ".join(non_length[1:])
        else:
            designation = " | ".join(non_length)

    return {"mark": mark or None, "designation": designation, "length_m": length_m}

FONT_SIZE   = 7
FONT_NAME   = "helv"
LABEL_COLOR = (0.0, 0.0, 0.8)    # dark blue text
HIGHLIGHT_COLOR = (0.0, 0.65, 0.0)  # green highlight line


def _already_highlighted(page, x0: float, y0: float, x1: float, y1: float) -> bool:
    """Return True if a green highlight line already passes through this member's midpoint."""
    mid = fitz.Point((x0 + x1) / 2, (y0 + y1) / 2)
    check = fitz.Rect(mid.x - 20, mid.y - 20, mid.x + 20, mid.y + 20)
    for path in page.get_drawings():
        color = path.get("color") or path.get("fill")
        if not color or len(color) < 3:
            continue
        r, g, b = color[0], color[1], color[2]
        if g > 0.5 and r < 0.2 and b < 0.2:  # distinctly green
            for item in path.get("items", []):
                if item[0] != "l":
                    continue
                p0, p1 = item[1], item[2]
                if check.contains(p0) or check.contains(p1):
                    return True
    return False


def annotate_member(
    pdf_path: str,
    page_num: int,
    x0: float, y0: float,
    x1: float, y1: float,
    label_text: str,
    is_hidden: bool = False,
) -> dict:
    doc  = get_doc(pdf_path)
    page = doc[page_num]
    pw   = page.rect.width

    # Skip if this exact member was already annotated (prevents duplicate labels)
    if _already_highlighted(page, x0, y0, x1, y1):
        bom = _parse_bom_item(label_text)
        bom["mass_per_m"] = _query_steel_db_mass(bom["designation"]) if bom["designation"] else None
        return {"annotated": False, "label_text": label_text, "page_num": page_num, "skipped": True, "bom_item": bom}

    angle_deg = abs(math.degrees(math.atan2(y1 - y0, x1 - x0)))
    horizontal = angle_deg <= 45

    # Draw green highlight line over the measured member
    shape = page.new_shape()
    shape.draw_line(fitz.Point(x0, y0), fitz.Point(x1, y1))
    if is_hidden:
        shape.finish(color=HIGHLIGHT_COLOR, dashes="[6 4] 0", width=1.5)
    else:
        shape.finish(color=HIGHLIGHT_COLOR, width=1.5)
    shape.commit()

    # Measure label
    tw = fitz.get_text_length(label_text, fontname=FONT_NAME, fontsize=FONT_SIZE)
    pad = 1

    if horizontal:
        cx     = (x0 + x1) / 2
        lx     = cx - tw / 2
        ly     = min(y0, y1) - FONT_SIZE - 2
        lx     = max(2, min(lx, pw - tw - 2))
        # White background rect
        bg = fitz.Rect(lx - pad, ly - FONT_SIZE - pad, lx + tw + pad, ly + pad)
        sh = page.new_shape(); sh.draw_rect(bg); sh.finish(fill=(1,1,1), color=None, width=0); sh.commit()
        page.insert_text(
            fitz.Point(lx, ly),
            label_text,
            fontname=FONT_NAME,
            fontsize=FONT_SIZE,
            color=LABEL_COLOR,
        )
    else:
        cy = (y0 + y1) / 2
        lx = max(x0, x1) + 3
        lx = min(lx, pw - FONT_SIZE - 2)
        # White background rect (text runs downward from cy when rotate=-90)
        bg = fitz.Rect(lx - pad, cy - pad, lx + FONT_SIZE + pad + 2, cy + tw + pad)
        sh = page.new_shape(); sh.draw_rect(bg); sh.finish(fill=(1,1,1), color=None, width=0); sh.commit()
        page.insert_text(
            fitz.Point(lx, cy),
            label_text,
            fontname=FONT_NAME,
            fontsize=FONT_SIZE,
            color=LABEL_COLOR,
            rotate=-90,
        )

    doc.saveIncr()
    # Evict so next get_doc re-reads from disk with annotations
    evict_doc(pdf_path)

    bom = _parse_bom_item(label_text)
    bom["mass_per_m"] = _query_steel_db_mass(bom["designation"]) if bom["designation"] else None

    return {
        "annotated":  True,
        "label_text": label_text,
        "page_num":   page_num,
        "bom_item":   bom,
    }
