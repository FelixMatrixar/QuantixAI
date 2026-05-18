import io
from typing import List
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from models import BomItem
from validation import validate_and_repair_bom_item

# Sort priority — lower = earlier. Unknown prefixes go into bucket 50.
_SORT_ORDER = {
    "SB": 1, "MB": 2, "LB": 3,
    "SC": 4, "KC": 5, "C": 6,
    "BR": 7,
    "TRUSS": 99,
}

_HEADER_FILL = PatternFill("solid", fgColor="1F3864")
_HEADER_FONT = Font(bold=True, color="FFFFFF", size=10)
_ALT_FILL    = PatternFill("solid", fgColor="EEF2FF")


def _sort_key(item: BomItem) -> tuple:
    mark = (item.mark or "").upper()
    for prefix, priority in _SORT_ORDER.items():
        if mark.startswith(prefix):
            return (priority, mark)
    return (50, mark)


def _col_width(header: str) -> int:
    widths = {
        "Mark": 12, "Label": 28, "Profile": 26,
        "Length (m)": 14, "Qty": 6,
        "Total Length (m)": 18, "Mass/m (kg)": 14, "Total Mass (kg)": 16,
        "Page": 7, "Notes": 40,
    }
    return widths.get(header, 14)


def export_bom(items: List[BomItem]) -> Workbook:
    """
    Validate, sort, and write items to an openpyxl Workbook.
    Columns are dynamic — only columns that have at least one non-empty value appear.
    Always-present: Mark, Label, Length (m), Qty.
    Optional: Profile, Total Length (m), Mass/m (kg), Total Mass (kg), Page, Notes.
    """
    repaired = []
    for i, item in enumerate(items):
        r, _ = validate_and_repair_bom_item(item, i)
        repaired.append(r)

    repaired.sort(key=_sort_key)

    # --- Determine which optional columns have data ----------------------------
    has_profile      = any(i.designation for i in repaired)
    has_total_length = any(i.total_length_m is not None for i in repaired)
    has_mass_per_m   = any(i.mass_per_m is not None for i in repaired)
    has_total_mass   = any(i.total_mass_kg is not None for i in repaired)
    has_page         = any(i.page_num is not None for i in repaired)
    has_notes        = any(i.notes for i in repaired)

    # Build ordered column spec: (header, extractor_fn)
    cols = [("Mark", lambda i: i.mark or "")]
    cols.append(("Label", lambda i: i.label_text or ""))
    if has_profile:
        cols.append(("Profile", lambda i: i.designation or ""))
    cols.append(("Length (m)", lambda i: round(i.length_m, 3) if i.length_m is not None else ""))
    cols.append(("Qty", lambda i: i.multiplier))
    if has_total_length:
        cols.append(("Total Length (m)", lambda i: round(i.total_length_m, 3) if i.total_length_m is not None else ""))
    if has_mass_per_m:
        cols.append(("Mass/m (kg)", lambda i: round(i.mass_per_m, 2) if i.mass_per_m is not None else ""))
    if has_total_mass:
        cols.append(("Total Mass (kg)", lambda i: round(i.total_mass_kg, 1) if i.total_mass_kg is not None else ""))
    if has_page:
        cols.append(("Page", lambda i: (i.page_num + 1) if i.page_num is not None else ""))
    if has_notes:
        cols.append(("Notes", lambda i: i.notes or ""))

    headers    = [c[0] for c in cols]
    extractors = [c[1] for c in cols]

    wb = Workbook()
    ws = wb.active
    ws.title = "BOM"

    # Header row
    ws.append(headers)
    for col in range(1, len(headers) + 1):
        cell = ws.cell(1, col)
        cell.font      = _HEADER_FONT
        cell.fill      = _HEADER_FILL
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 18

    # Data rows
    for row_num, item in enumerate(repaired, start=2):
        ws.append([fn(item) for fn in extractors])
        if row_num % 2 == 0:
            for col in range(1, len(headers) + 1):
                ws.cell(row_num, col).fill = _ALT_FILL

    # Column widths
    for col, header in enumerate(headers, start=1):
        ws.column_dimensions[ws.cell(1, col).column_letter].width = _col_width(header)

    return wb


def export_bom_bytes(items: List[BomItem]) -> bytes:
    wb = export_bom(items)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
