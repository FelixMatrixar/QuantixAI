import sys
import os

# Ensure the service root is on sys.path so tool imports work
sys.path.insert(0, os.path.dirname(__file__))

import fitz  # noqa: F401 - ensure pymupdf is importable
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import Optional

from doc_store import init_working_copy, evict_doc, get_doc
from agent_tools.get_all_lines import get_all_lines
from agent_tools.page_count import get_page_count
from agent_tools.rasterize import rasterize_page
from agent_tools.scale import get_drawing_scale
from agent_tools.snap_vector import snap_vector_in_bbox
from agent_tools.annotate import annotate_member
from agent_tools.checkpoint import save_page_checkpoint
from agent_tools.page_text import read_page_text, find_text
from agent_tools.inspect_region import inspect_region
from agent_tools.pts_to_realworld import pts_to_realworld
from agent_tools.extract_table import extract_table
from agent_tools.find_members_by_pattern import find_members_by_pattern
from agent_tools.annotate_raster_page import annotate_raster_page

app = FastAPI(title="Quantix AI - PDF Engine", version="1.0.0")


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------

@app.get("/health")
def health():
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------

class PageCountRequest(BaseModel):
    pdf_path: str


class RasterizeRequest(BaseModel):
    pdf_path: str
    page_num: int
    dpi: int = 150


class ScaleRequest(BaseModel):
    pdf_path: str
    page_num: int


class SnapVectorRequest(BaseModel):
    pdf_path: str
    page_num: int
    bbox_pts: list[float]


class AnnotateRequest(BaseModel):
    pdf_path: str
    page_num: int
    x0: float
    y0: float
    x1: float
    y1: float
    label_text: str
    is_hidden: bool = False


class CheckpointRequest(BaseModel):
    pdf_path: str
    page_num: int
    upload_dir: str = "uploads"


class ReadTextRequest(BaseModel):
    pdf_path: str
    page_num: int


class FindTextRequest(BaseModel):
    pdf_path: str
    query: str
    page_num: Optional[int] = None


class InspectRegionRequest(BaseModel):
    pdf_path: str
    page_num: int
    bbox_pts: list[float]


class PtsToRealworldRequest(BaseModel):
    length_pts: float
    scale_ratio: Optional[float] = None


class DetectScalesRequest(BaseModel):
    pdf_path: str
    page_num: int


class ClearPageRequest(BaseModel):
    pdf_path: str
    page_num: int
    upload_dir: str = "uploads"


class InitWorkingCopyRequest(BaseModel):
    src_path: str
    conv_id: str
    upload_dir: str = "uploads"


class GetAllLinesRequest(BaseModel):
    pdf_path: str
    page_num: int


class ExtractTableRequest(BaseModel):
    pdf_path: str
    page_num: int
    bbox_pts: list[float]


class FindMembersByPatternRequest(BaseModel):
    pdf_path: str
    page_num: int
    patterns: list[str]


class AnnotateRasterPageRequest(BaseModel):
    pdf_path: str
    page_num: int
    marks: list[str]           # mark names from vision_scan_marks
    scale_ratio: Optional[float] = None
    y_min_pt: Optional[float] = None
    y_max_pt: Optional[float] = None
    x_min_pt: Optional[float] = None
    x_max_pt: Optional[float] = None


class RasterOcrRequest(BaseModel):
    pdf_path: str
    page_num: int


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.post("/page-count")
def route_page_count(req: PageCountRequest):
    return get_page_count(req.pdf_path)


@app.post("/rasterize")
def route_rasterize(req: RasterizeRequest):
    return rasterize_page(req.pdf_path, req.page_num, req.dpi)


@app.post("/scale")
def route_scale(req: ScaleRequest):
    return get_drawing_scale(req.pdf_path, req.page_num)


@app.post("/snap-vector")
def route_snap_vector(req: SnapVectorRequest):
    result = snap_vector_in_bbox(req.pdf_path, req.page_num, req.bbox_pts)
    if result is None:
        return JSONResponse(content=None, status_code=200)
    return result


@app.post("/annotate")
def route_annotate(req: AnnotateRequest):
    return annotate_member(
        req.pdf_path,
        req.page_num,
        req.x0, req.y0,
        req.x1, req.y1,
        req.label_text,
        req.is_hidden,
    )


@app.post("/checkpoint")
def route_checkpoint(req: CheckpointRequest):
    return save_page_checkpoint(req.pdf_path, req.page_num, req.upload_dir)


@app.post("/read-page-text")
def route_read_text(req: ReadTextRequest):
    return read_page_text(req.pdf_path, req.page_num)


@app.post("/find-text")
def route_find_text(req: FindTextRequest):
    return find_text(req.pdf_path, req.query, req.page_num)


@app.post("/inspect-region")
def route_inspect_region(req: InspectRegionRequest):
    return inspect_region(req.pdf_path, req.page_num, req.bbox_pts)


@app.post("/pts-to-realworld")
def route_pts_to_realworld(req: PtsToRealworldRequest):
    return pts_to_realworld(req.length_pts, req.scale_ratio)


@app.post("/detect-scales")
def route_detect_scales(req: DetectScalesRequest):
    return JSONResponse({"error": "not implemented"}, status_code=501)


@app.post("/clear-page")
def route_clear_page(req: ClearPageRequest):
    """
    Remove all annotations on a page by restoring from the original backup.
    Copies uploads/orig_{conv_id}.pdf -> uploads/work_{conv_id}.pdf.
    """
    import shutil
    from pathlib import Path

    pdf_path  = req.pdf_path
    conv_id   = Path(pdf_path).stem.replace("work_", "")
    parent    = Path(pdf_path).parent
    orig_path = str(parent / f"orig_{conv_id}.pdf")
    work_path = str(parent / f"work_{conv_id}.pdf")

    if not os.path.exists(orig_path):
        return JSONResponse(
            {"error": f"Original backup not found: {orig_path}"},
            status_code=404,
        )

    # Evict cached doc before overwriting the file on disk
    evict_doc(work_path)
    shutil.copy2(orig_path, work_path)

    return {"cleared": True, "pdf_path": work_path}


@app.post("/init-working-copy")
def route_init_working_copy(req: InitWorkingCopyRequest):
    dest = init_working_copy(req.src_path, req.conv_id, req.upload_dir)
    return {"working_copy_path": dest}


@app.post("/get-all-lines")
def route_get_all_lines(req: GetAllLinesRequest):
    return get_all_lines(req.pdf_path, req.page_num)


@app.post("/extract-table")
def route_extract_table(req: ExtractTableRequest):
    try:
        return extract_table(req.pdf_path, req.page_num, req.bbox_pts)
    except ValueError as e:
        code = "no_table_found" if "no_table_found" in str(e) else str(e)
        return JSONResponse({"error": code}, status_code=422)


@app.post("/find-members-by-pattern")
def route_find_members_by_pattern(req: FindMembersByPatternRequest):
    try:
        return find_members_by_pattern(req.pdf_path, req.page_num, req.patterns)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=422)


@app.post("/raster-ocr")
def route_raster_ocr(req: RasterOcrRequest):
    """Return raw PaddleOCR text detections for a page — for debugging mark detection."""
    try:
        import numpy as np
        from agent_tools.annotate_raster_page import _get_ocr
        from doc_store import get_doc
        import fitz as _fitz

        doc    = get_doc(req.pdf_path)
        page   = doc[req.page_num]
        factor = 300 / 72.0
        mat    = _fitz.Matrix(factor, factor)
        pix    = page.get_pixmap(matrix=mat, alpha=False, colorspace=_fitz.csRGB)
        img    = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)

        ocr    = _get_ocr()
        result = ocr.ocr(img) or [[]]
        first  = result[0] if result else None

        from agent_tools.annotate_raster_page import _quad_angle_deg, _direction

        detections = []
        if isinstance(first, dict):
            texts      = first.get("rec_texts") or []
            scores     = first.get("rec_scores") or []
            polys      = first.get("dt_polys") or []
            cls_labels = first.get("cls_labels") or []
            for i, (text, score, quad) in enumerate(zip(texts, scores, polys)):
                xs = [p[0] for p in quad]; ys = [p[1] for p in quad]
                ang = _quad_angle_deg(quad)
                cls = cls_labels[i] if i < len(cls_labels) else 0
                detections.append({
                    "text": text.strip(),
                    "cx": round(sum(xs)/4/factor, 1),
                    "cy": round(sum(ys)/4/factor, 1),
                    "confidence": round(float(score), 3),
                    "angle_deg": round(ang, 1),
                    "direction": _direction(ang),
                    "cls_label": cls,
                })
        else:
            for line in first or []:
                quad, (text, conf) = line
                xs = [p[0] for p in quad]; ys = [p[1] for p in quad]
                ang = _quad_angle_deg(quad)
                detections.append({
                    "text": text.strip(),
                    "cx": round(sum(xs)/4/factor, 1),
                    "cy": round(sum(ys)/4/factor, 1),
                    "confidence": round(float(conf), 3),
                    "angle_deg": round(ang, 1),
                    "direction": _direction(ang),
                    "cls_label": 0,
                })

        return {"detections": detections, "count": len(detections)}
    except RuntimeError as e:
        return JSONResponse({"error": str(e)}, status_code=503)
    except Exception as e:
        import traceback
        return JSONResponse({"error": str(e), "detail": traceback.format_exc()}, status_code=500)


@app.post("/annotate-raster-page")
def route_annotate_raster_page(req: AnnotateRasterPageRequest):
    try:
        return annotate_raster_page(
            req.pdf_path, req.page_num, req.marks, req.scale_ratio,
            y_min_pt=req.y_min_pt, y_max_pt=req.y_max_pt,
            x_min_pt=req.x_min_pt, x_max_pt=req.x_max_pt,
        )
    except RuntimeError as e:
        return JSONResponse({"error": str(e)}, status_code=503)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=422)
    except Exception as e:
        import traceback
        return JSONResponse({"error": str(e), "detail": traceback.format_exc()}, status_code=500)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8001, reload=False)
