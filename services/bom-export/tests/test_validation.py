import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest
from models import BomItem, make_bom_item
from validation import validate_and_repair_bom_item
from exporter import export_bom


# ---------------------------------------------------------------------------
# validate_and_repair_bom_item
# ---------------------------------------------------------------------------

def test_total_length_corrected():
    item = make_bom_item(length_m=5.0, multiplier=4, total_length_m=15.0)
    repaired, warnings = validate_and_repair_bom_item(item, 0)
    assert repaired.total_length_m == pytest.approx(20.0)
    assert any("total_length_m" in w for w in warnings)


def test_total_mass_corrected():
    item = make_bom_item(total_length_m=20.0, mass_per_m=25.1, total_mass_kg=400.0)
    repaired, warnings = validate_and_repair_bom_item(item, 0)
    assert repaired.total_mass_kg == pytest.approx(502.0, rel=0.01)


def test_zero_length_flagged():
    _, warnings = validate_and_repair_bom_item(make_bom_item(length_m=0.0), 0)
    assert any("length_m" in w for w in warnings)


def test_zero_multiplier_set_to_one():
    repaired, _ = validate_and_repair_bom_item(make_bom_item(multiplier=0), 0)
    assert repaired.multiplier == 1


def test_missing_designation_flagged():
    _, warnings = validate_and_repair_bom_item(make_bom_item(designation="unknown"), 0)
    assert any("Designation" in w for w in warnings)


def test_valid_item_produces_no_warnings():
    item = make_bom_item(length_m=5.0, multiplier=4, total_length_m=20.0,
        mass_per_m=25.1, total_mass_kg=502.0, designation="UB 203x133x25")
    # Recompute: 20.0 * 25.1 = 502.0 — exact
    _, warnings = validate_and_repair_bom_item(item, 0)
    assert warnings == []


def test_warnings_written_to_notes_column():
    repaired, _ = validate_and_repair_bom_item(make_bom_item(length_m=0.0, notes=""), 0)
    assert "[BOM VALIDATION]" in repaired.notes


def test_unknown_mass_blanks_total_mass():
    item = make_bom_item(designation="CUSTOM-SECTION", mass_per_m=None, total_mass_kg=999.0)
    repaired, _ = validate_and_repair_bom_item(item, 0)
    assert repaired.total_mass_kg is None


# ---------------------------------------------------------------------------
# export_bom (openpyxl workbook)
# ---------------------------------------------------------------------------

def test_excel_has_correct_column_headers():
    wb = export_bom([make_bom_item(designation="UB 203x133x25")])
    ws = wb["BOM"]
    headers = [ws.cell(1, c).value for c in range(1, 9)]
    assert headers == ["Mark", "Profile", "Length (m)", "Qty",
                       "Total Length (m)", "Mass/m (kg)", "Total Mass (kg)", "Notes"]


def test_trusses_sorted_last():
    items = [
        make_bom_item(mark="TRUSS-1A", designation="TRUSS"),
        make_bom_item(mark="SB1",      designation="UB 203x133x25"),
    ]
    wb = export_bom(items)
    ws = wb["BOM"]
    assert ws.cell(2, 1).value == "SB1"
    assert ws.cell(3, 1).value == "TRUSS-1A"


def test_unknown_mass_leaves_total_mass_blank():
    item = make_bom_item(designation="CUSTOM-SECTION", mass_per_m=None, total_mass_kg=None)
    wb = export_bom([item])
    ws = wb["BOM"]
    assert ws.cell(2, 7).value is None   # column G — Total Mass (kg)


def test_data_written_to_row_2():
    item = make_bom_item(mark="SB1", designation="UB 203x133x25",
                         length_m=5.0, multiplier=1, total_length_m=5.0,
                         mass_per_m=25.1, total_mass_kg=125.5)
    wb = export_bom([item])
    ws = wb["BOM"]
    assert ws.cell(2, 1).value == "SB1"
    assert ws.cell(2, 2).value == "UB 203x133x25"
    assert ws.cell(2, 3).value == pytest.approx(5.0)
    assert ws.cell(2, 4).value == 1


def test_beams_sorted_before_columns():
    items = [
        make_bom_item(mark="SC1",  designation="UC 152x152x23"),
        make_bom_item(mark="SB1",  designation="UB 203x133x25"),
    ]
    wb = export_bom(items)
    ws = wb["BOM"]
    assert ws.cell(2, 1).value == "SB1"
    assert ws.cell(3, 1).value == "SC1"


def test_notes_column_contains_validation_warning():
    # total_length_m deliberately wrong → validation corrects and writes to Notes
    item = make_bom_item(length_m=5.0, multiplier=1, total_length_m=99.0,
                         mass_per_m=None, total_mass_kg=None)
    wb = export_bom([item])
    ws = wb["BOM"]
    notes = ws.cell(2, 8).value or ""
    assert "[BOM VALIDATION]" in notes
