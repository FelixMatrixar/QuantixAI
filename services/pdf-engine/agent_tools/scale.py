import re
import fitz
from doc_store import get_doc

METRIC_DENOMINATORS = {
    1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500,
    1000, 1250, 2000, 2500, 5000, 10000,
}

# "1/4" = 1'-0"  |  1/4" = 1'  |  3/16" = 1'-0"  |  1" = 10'  |  1" = 20 ft
_IMPERIAL_PAPER_REAL = re.compile(
    r"""(\d+(?:/\d+)?)\s*["“”″]\s*=\s*(\d+)\s*['‘’′`]""",
    re.IGNORECASE,
)

# "SCALE: 1/4" = 1'-0"" — alternate phrasing
_SCALE_PREFIX = re.compile(r'scale\s*[:=]?\s*', re.IGNORECASE)


def _parse_blocks(blocks) -> dict | None:
    for block in blocks:
        raw = block[4] if isinstance(block, (list, tuple)) else block

        # --- Metric 1:N ---
        for m in re.finditer(r'\b1\s*:\s*(\d+)\b', raw):
            denom = int(m.group(1))
            if denom in METRIC_DENOMINATORS:
                return {
                    "scale_ratio":  round(1 / denom, 10),
                    "scale_text":   f"1:{denom}",
                    "needs_vision": False,
                }

        # --- Imperial: paper_inches" = real_feet' ---
        for m in _IMPERIAL_PAPER_REAL.finditer(raw):
            frac_str  = m.group(1)
            real_feet = float(m.group(2))
            if '/' in frac_str:
                num, den = frac_str.split('/')
                paper_inches = float(num) / float(den)
            else:
                paper_inches = float(frac_str)
            if paper_inches <= 0 or real_feet <= 0:
                continue
            # scale_ratio = paper_ft / real_ft  (for pts_to_realworld formula)
            ratio = round(paper_inches / (real_feet * 12), 10)
            label = raw.strip().replace('\n', ' ')[:50]
            return {
                "scale_ratio":  ratio,
                "scale_text":   label,
                "needs_vision": False,
            }

    return None


def get_drawing_scale(pdf_path: str, page_num: int) -> dict:
    doc  = get_doc(pdf_path)
    page = doc[page_num]
    pw, ph = page.rect.width, page.rect.height

    # 1. Try title block (bottom-right quadrant) first — most reliable
    clip   = fitz.Rect(pw / 2, ph / 2, pw, ph)
    result = _parse_blocks(page.get_text("blocks", clip=clip))
    if result:
        return result

    # 2. Try full page — US drawings often put scale in a notes block
    result = _parse_blocks(page.get_text("blocks"))
    if result:
        return result

    return {"scale_ratio": None, "scale_text": None, "needs_vision": True}
