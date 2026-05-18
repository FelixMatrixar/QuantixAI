import fitz
from doc_store import get_doc


def read_page_text(pdf_path: str, page_num: int) -> dict:
    doc = get_doc(pdf_path)
    page = doc[page_num]
    text_dict = page.get_text("dict")

    structured_lines = []
    for block in text_dict.get("blocks", []):
        if block.get("type") != 0:  # skip image blocks
            continue
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            line_text = " ".join(s["text"] for s in spans if s["text"].strip())
            if not line_text.strip():
                continue
            bbox = line["bbox"]
            font_size = spans[0]["size"] if spans else 0.0
            structured_lines.append({
                "text": line_text.strip(),
                "bbox": [round(bbox[0], 1), round(bbox[1], 1), round(bbox[2], 1), round(bbox[3], 1)],
                "font_size": round(font_size, 1),
            })

    return {
        "structured_lines": structured_lines,
        "line_count": len(structured_lines),
    }


def find_text(pdf_path: str, query: str, page_num: int | None = None) -> dict:
    doc = get_doc(pdf_path)
    pages = range(doc.page_count) if page_num is None else [page_num]
    results = []

    for pn in pages:
        page = doc[pn]
        for inst in page.search_for(query):
            # Find the typeset line containing this hit to return full row context
            context = ""
            line_bbox = [round(inst.x0, 1), round(inst.y0, 1), round(inst.x1, 1), round(inst.y1, 1)]
            text_dict = page.get_text("dict")
            for block in text_dict.get("blocks", []):
                if block.get("type") != 0:
                    continue
                for line in block.get("lines", []):
                    lb = line["bbox"]
                    if lb[1] <= inst.y1 and lb[3] >= inst.y0:
                        spans = line.get("spans", [])
                        row_text = " ".join(s["text"] for s in spans if s["text"].strip())
                        if query in row_text:
                            context = row_text.strip()
                            line_bbox = [round(lb[0], 1), round(lb[1], 1), round(lb[2], 1), round(lb[3], 1)]
                            break
                if context:
                    break

            results.append({
                "page_num": pn,
                "bbox": [round(inst.x0, 1), round(inst.y0, 1), round(inst.x1, 1), round(inst.y1, 1)],
                "context": context,
                "line_bbox": line_bbox,
            })

    return {"total": len(results), "results": results}
