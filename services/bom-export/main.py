from fastapi import FastAPI
from fastapi.responses import Response
from pydantic import BaseModel
from typing import List, Optional

from models import BomItem
from exporter import export_bom_bytes

app = FastAPI(title="Quantix AI - BOM Export", version="1.0.0")


@app.get("/health")
def health():
    return {"status": "ok"}


class BomItemInput(BaseModel):
    mark:           Optional[str]   = None
    label_text:     str             = ""
    designation:    Optional[str]   = None   # optional — many drawings have no profile data
    length_m:       Optional[float] = None
    multiplier:     int             = 1
    total_length_m: Optional[float] = None
    mass_per_m:     Optional[float] = None
    total_mass_kg:  Optional[float] = None
    notes:          str             = ""
    page_num:       Optional[int]   = None


class ExportBomRequest(BaseModel):
    items: List[BomItemInput]


@app.post("/export-bom")
def route_export_bom(req: ExportBomRequest):
    items = [
        BomItem(
            mark           = i.mark,
            label_text     = i.label_text,
            designation    = i.designation,
            length_m       = i.length_m,
            multiplier     = i.multiplier,
            total_length_m = i.total_length_m,
            mass_per_m     = i.mass_per_m,
            total_mass_kg  = i.total_mass_kg,
            notes          = i.notes,
            page_num       = i.page_num,
        )
        for i in req.items
    ]
    xlsx_bytes = export_bom_bytes(items)
    return Response(
        content     = xlsx_bytes,
        media_type  = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers     = {"Content-Disposition": 'attachment; filename="bom.xlsx"'},
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8003, reload=False)
