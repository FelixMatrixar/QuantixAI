import re
from doc_store import get_doc


def find_members_by_pattern(pdf_path: str, page_num: int, patterns: list) -> dict:
    compiled: list[re.Pattern] = []
    for p in patterns:
        try:
            compiled.append(re.compile(p))
        except re.error as exc:
            raise ValueError(f"Invalid regex '{p}': {exc}") from exc

    doc = get_doc(pdf_path)
    page = doc[page_num]

    # Use dict mode so we get line["dir"] — the actual text direction vector
    # from the PDF text matrix, not inferred from bbox dimensions.
    # dir = (dx, dy): horizontal text = (1, 0), 90°-rotated text = (0, ±1).
    text_dict = page.get_text("dict")

    marks = []
    seen: set[str] = set()

    for block in text_dict.get("blocks", []):
        if block.get("type") != 0:   # 0 = text, 1 = image
            continue
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            if not spans:
                continue

            dx, dy = line.get("dir", (1.0, 0.0))
            # "V" when the text runs mostly in the y-direction (rotated column label)
            orient = "H" if abs(dy) > abs(dx) else "V"

            # Concatenate all spans on this line to get the full mark text
            line_text = "".join(span["text"] for span in spans)
            x0, y0, x1, y1 = line["bbox"]

            for chunk in line_text.split("\n"):
                clean = chunk.strip()
                if not clean:
                    continue
                if any(pat.fullmatch(clean) for pat in compiled):
                    key = f"{clean}:{round(x0)}:{round(y0)}"
                    if key in seen:
                        continue
                    seen.add(key)
                    marks.append({
                        "mark":   clean,
                        "x0":     round(x0, 1),
                        "y0":     round(y0, 1),
                        "x1":     round(x1, 1),
                        "y1":     round(y1, 1),
                        "cx":     round((x0 + x1) / 2, 1),
                        "cy":     round((y0 + y1) / 2, 1),
                        "orient": orient,
                    })

    return {"marks": marks}
