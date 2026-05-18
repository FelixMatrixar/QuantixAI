import math
from collections import defaultdict
import fitz
from doc_store import get_doc

MIN_LEN_PT  = 12.0   # ignore decorative strokes shorter than this
MIN_SW_PT   = 0.4    # ignore hairline strokes (hatch patterns, dimension lines)
CHAIN_TOL   = 2.5    # pt gap tolerance for joining segments into a chain
MAX_LINES   = 500    # cap response size


def _seg_len(p0, p1):
    return math.hypot(p1[0] - p0[0], p1[1] - p0[1])


def _buckets(pt, tol):
    """Yield the 3×3 neighbourhood of grid cells around pt."""
    bx = int(pt[0] // tol)
    by = int(pt[1] // tol)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            yield (bx + dx, by + dy)


def _is_closed_rect(items) -> bool:
    """Return True when a path forms a closed rectangle (title block, border, etc.)."""
    lines = [it for it in items if it[0] == "l"]
    if len(lines) != 4:
        return False
    pts = [it[1] for it in lines] + [lines[-1][2]]
    xs  = {round(p.x) for p in pts}
    ys  = {round(p.y) for p in pts}
    return len(xs) == 2 and len(ys) == 2


def _build_chains(raw_segs):
    tol = CHAIN_TOL

    # --- O(n) spatial index: bucket → [(seg_idx, which_end: 'p0'|'p1')] ---
    adj = defaultdict(list)
    for i, (p0, p1, _sw, _d) in enumerate(raw_segs):
        for b in _buckets(p0, tol):
            adj[b].append((i, 'p0'))
        for b in _buckets(p1, tol):
            adj[b].append((i, 'p1'))

    used   = [False] * len(raw_segs)
    chains = []

    def pop_connected(ref_pt):
        """Return (seg_idx, next_pt) for the first unused segment touching ref_pt."""
        for b in _buckets(ref_pt, tol):
            for seg_idx, _ in adj[b]:
                if used[seg_idx]:
                    continue
                p0, p1, _, _ = raw_segs[seg_idx]
                near_p0 = _seg_len(ref_pt, p0) <= tol
                near_p1 = _seg_len(ref_pt, p1) <= tol
                if near_p0 or near_p1:
                    used[seg_idx] = True
                    return seg_idx, (p1 if near_p0 else p0)
        return None, None

    for i, (p0, p1, sw, dashes) in enumerate(raw_segs):
        if used[i]:
            continue
        used[i] = True
        pts = [p0, p1]

        # Extend from TAIL only — HEAD extension would merge perpendicular
        # members that share a joint endpoint, causing wrong annotation coords.
        while True:
            _, nxt = pop_connected(pts[-1])
            if nxt is None:
                break
            pts.append(nxt)

        total = sum(_seg_len(pts[k], pts[k + 1]) for k in range(len(pts) - 1))
        if total < MIN_LEN_PT:
            continue

        x0, y0 = pts[0]
        x1, y1 = pts[-1]
        dx, dy  = x1 - x0, y1 - y0
        angle   = abs(math.degrees(math.atan2(abs(dy), abs(dx))))   # 0–90
        orient  = "H" if angle <= 20 else ("V" if angle >= 70 else "D")

        # True geometric midpoint along the polyline
        half   = total / 2
        acc    = 0.0
        mx, my = pts[0]
        for k in range(len(pts) - 1):
            seg = _seg_len(pts[k], pts[k + 1])
            if acc + seg >= half:
                t      = (half - acc) / seg
                mx     = pts[k][0] + t * (pts[k + 1][0] - pts[k][0])
                my     = pts[k][1] + t * (pts[k + 1][1] - pts[k][1])
                break
            acc += seg

        chains.append({
            "id":     len(chains),
            "x0":     round(x0, 1),
            "y0":     round(y0, 1),
            "x1":     round(x1, 1),
            "y1":     round(y1, 1),
            "mx":     round(mx, 1),
            "my":     round(my, 1),
            "len":    round(total, 1),
            "sw":     round(sw, 1),
            "style":  "D" if dashes else "S",
            "orient": orient,
        })

    return chains


def get_all_lines(pdf_path: str, page_num: int) -> dict:
    doc  = get_doc(pdf_path)
    page = doc[page_num]

    raw_segs = []
    for path in page.get_drawings():
        sw = path.get("width", 0) or 0
        if sw < MIN_SW_PT:
            continue
        items  = path.get("items", [])
        dashes = path.get("dashes", "") or ""

        # Skip closed rectangles (title blocks, dimension boxes, borders)
        if _is_closed_rect(items):
            continue

        for item in items:
            if item[0] != "l":
                continue
            p0 = (item[1].x, item[1].y)
            p1 = (item[2].x, item[2].y)
            if _seg_len(p0, p1) < 2.0:
                continue
            raw_segs.append((p0, p1, sw, dashes))

    chains = _build_chains(raw_segs)

    # Sort longest-first — structural members are typically the longest lines
    chains.sort(key=lambda c: c["len"], reverse=True)
    chains = [c for c in chains if c["orient"] != "D"]
    chains = chains[:MAX_LINES]

    # Re-index after sort
    for i, c in enumerate(chains):
        c["id"] = i

    return {"lines": chains, "count": len(chains)}
