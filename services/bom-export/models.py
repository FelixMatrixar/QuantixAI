from dataclasses import dataclass, field
from typing import Optional


@dataclass
class BomItem:
    mark:           Optional[str]   = None   # member mark code, e.g. "SB1"
    label_text:     str             = ""     # raw label as annotated, e.g. "SB1 - 4.381m"
    designation:    Optional[str]   = None   # section profile if known; None = not recorded
    length_m:       Optional[float] = None   # unit length in metres; None = mark-only annotation
    multiplier:     int             = 1      # quantity — always 1 on agent export; QS edits in Excel
    total_length_m: Optional[float] = None   # length_m × multiplier; recomputed by validation
    mass_per_m:     Optional[float] = None   # kg/m from steel DB; None if unknown
    total_mass_kg:  Optional[float] = None   # total_length_m × mass_per_m; None if mass unknown
    notes:          str             = ""
    page_num:       Optional[int]   = None   # 0-indexed page the member was found on


def make_bom_item(**kwargs) -> "BomItem":
    """Test factory — creates a BomItem with sensible defaults, any field can be overridden."""
    defaults = dict(
        mark="SB1",
        label_text="SB1 - 5.000m",
        designation=None,
        length_m=5.0,
        multiplier=1,
        total_length_m=5.0,
        mass_per_m=None,
        total_mass_kg=None,
        notes="",
        page_num=0,
    )
    defaults.update(kwargs)
    return BomItem(**defaults)
