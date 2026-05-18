import fitz
from doc_store import get_doc


def extract_table(pdf_path: str, page_num: int, bbox_pts: list) -> dict:
    doc = get_doc(pdf_path)
    page = doc[page_num]
    clip = fitz.Rect(bbox_pts[0], bbox_pts[1], bbox_pts[2], bbox_pts[3])

    text_dict = page.get_text("dict", clip=clip)

    # Collect every typeset line within the clip region
    all_lines: list[dict] = []
    for block in text_dict.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            cells = [s["text"].strip() for s in spans if s["text"].strip()]
            if not cells:
                continue
            bbox = line["bbox"]
            all_lines.append({
                "cells": cells,
                "y_center": (bbox[1] + bbox[3]) / 2,
            })

    if not all_lines:
        raise ValueError("no_table_found")

    # Sort by vertical position then group lines within 5 pt into the same row
    all_lines.sort(key=lambda l: l["y_center"])

    rows: list[list[str]] = []
    current_row = all_lines[0]["cells"][:]
    current_y = all_lines[0]["y_center"]

    for line in all_lines[1:]:
        if abs(line["y_center"] - current_y) < 5:
            current_row.extend(line["cells"])
        else:
            rows.append(current_row)
            current_row = line["cells"][:]
            current_y = line["y_center"]
    rows.append(current_row)

    if not rows:
        raise ValueError("no_table_found")

    return {
        "headers": rows[0],
        "rows":    rows[1:],
    }
