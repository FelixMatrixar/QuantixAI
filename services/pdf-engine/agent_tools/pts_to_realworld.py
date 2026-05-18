import math


def pts_to_realworld(length_pts: float, scale_ratio: float | None) -> dict:
    if scale_ratio is None:
        return {"scale_unknown": True, "length_m": None}

    # Core conversion: PDF points → inches → metres → scale
    length_m  = round(length_pts * (1 / 72) * 0.0254 * (1 / scale_ratio), 3)
    length_mm = round(length_m * 1000)

    # Imperial representation (always included — agent picks the right unit)
    total_inches = length_m / 0.0254
    ft           = int(total_inches // 12)
    inches_rem   = total_inches - ft * 12
    # Round to nearest 1/8"
    eighths      = round(inches_rem * 8)
    inches_whole = eighths // 8
    frac         = eighths % 8
    ft          += inches_whole
    frac_str     = {0: "", 1: "⅛", 2: "¼", 3: "⅜", 4: "½", 5: "⅝", 6: "¾", 7: "⅞"}.get(frac, "")
    length_ft_in = f"{ft}'-{int(inches_whole)}{frac_str}\""

    return {
        "scale_unknown": False,
        "length_m":      length_m,
        "length_mm":     length_mm,
        "length_ft":     round(total_inches / 12, 3),
        "length_ft_in":  length_ft_in,
    }
