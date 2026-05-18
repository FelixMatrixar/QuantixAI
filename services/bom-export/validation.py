from typing import Tuple, List
from models import BomItem

_TOLERANCE = 1e-3


def validate_and_repair_bom_item(item: BomItem, row_index: int) -> Tuple[BomItem, List[str]]:
    warnings: List[str] = []

    if item.multiplier < 1:
        warnings.append(f"Row {row_index}: multiplier was {item.multiplier} — reset to 1")
        item.multiplier = 1

    if item.length_m is not None and item.length_m <= 0:
        warnings.append(f"Row {row_index}: length_m is {item.length_m} — zero or negative")

    # Recompute total_length_m
    if item.length_m is not None:
        expected = round(item.length_m * item.multiplier, 3)
        if item.total_length_m is None or abs(item.total_length_m - expected) > _TOLERANCE:
            item.total_length_m = expected
    else:
        item.total_length_m = None

    # Recompute total_mass_kg
    if item.mass_per_m is not None and item.total_length_m is not None:
        expected_mass = round(item.total_length_m * item.mass_per_m, 1)
        current = item.total_mass_kg
        if current is None or abs(current - expected_mass) > _TOLERANCE:
            if current is not None:
                warnings.append(
                    f"Row {row_index}: total_mass_kg corrected "
                    f"({item.total_length_m}m × {item.mass_per_m} kg/m)"
                )
            item.total_mass_kg = expected_mass
    else:
        item.total_mass_kg = None

    if warnings:
        prefix = "[BOM] " + "; ".join(warnings)
        item.notes = (prefix + " | " + item.notes).strip(" |") if item.notes else prefix

    return item, warnings
